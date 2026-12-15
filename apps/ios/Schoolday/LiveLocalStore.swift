import Foundation
import SQLite3
import CryptoKit

enum LiveLocalStore {
    enum Failure: Error { case database, unsupportedVersion }
    static func prepare() throws {
        let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        try prepare(at: folder.appendingPathComponent("schoolday-live.sqlite"))
    }
    static func prepare(at url: URL) throws {
        var db: OpaquePointer?
        guard sqlite3_open_v2(url.path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK else { sqlite3_close(db); throw Failure.database }
        defer { sqlite3_close(db) }
        func exec(_ sql: String) throws {
            guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw Failure.database }
        }
        sqlite3_busy_timeout(db, 5000)
        try exec("PRAGMA foreign_keys=ON")
        try exec("BEGIN IMMEDIATE")
        do {
            var statement: OpaquePointer?
            guard sqlite3_prepare_v2(db, "PRAGMA user_version", -1, &statement, nil) == SQLITE_OK else { throw Failure.database }
            let step = sqlite3_step(statement)
            let version = sqlite3_column_int(statement, 0)
            sqlite3_finalize(statement)
            guard step == SQLITE_ROW else { throw Failure.database }
            guard version >= 0 && version <= LiveSchema.version else { throw Failure.unsupportedVersion }
            for index in Int(version)..<Int(LiveSchema.version) {
                for sql in LiveSchema.migrations[index] { try exec(sql) }
                try exec("PRAGMA user_version=\(index+1)")
            }
            try exec("COMMIT")
        } catch {
            try? exec("ROLLBACK")
            throw error
        }
    }
}

// Session-scoped, device-protected cache for server-authorized room data.
// Never share a cache across sign-ins or back it up to iCloud.
enum LiveRoomCache {
    private struct Snapshot<Value:Codable>:Codable {
        let savedAt:Date
        let value:Value
    }
    fileprivate static func folder(token:String,base:URL?) throws -> URL {
        let root = try base ?? FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        let scope=SHA256.hash(data:Data(token.utf8)).map{String(format:"%02x",$0)}.joined()
        return root.appendingPathComponent("schoolday-room-cache",isDirectory:true).appendingPathComponent(scope,isDirectory:true)
    }
    private static func file(token:String,key:String,base:URL?) throws -> URL {
        let name=SHA256.hash(data:Data(key.utf8)).map{String(format:"%02x",$0)}.joined()
        return try folder(token:token,base:base).appendingPathComponent(name+".json")
    }
    static func save<Value:Codable>(_ value:Value,token:String,key:String,base:URL?=nil,now:Date=Date()) throws {
        var directory=try folder(token:token,base:base)
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        var options=URLResourceValues();options.isExcludedFromBackup=true
        try directory.setResourceValues(options)
        let data=try JSONEncoder().encode(Snapshot(savedAt:now,value:value))
        try data.write(to:file(token:token,key:key,base:base),options:[.atomic,.completeFileProtection])
    }
    static func load<Value:Codable>(_ type:Value.Type,token:String,key:String,base:URL?=nil,now:Date=Date(),maxAge:TimeInterval=24*60*60) -> Value? {
        guard let url=try? file(token:token,key:key,base:base),
              let data=try? Data(contentsOf:url),data.count<=8*1024*1024,
              let snapshot=try? JSONDecoder().decode(Snapshot<Value>.self,from:data),
              now.timeIntervalSince(snapshot.savedAt)>=0,
              now.timeIntervalSince(snapshot.savedAt)<=maxAge else{return nil}
        return snapshot.value
    }
    static func remove(token:String,key:String,base:URL?=nil) {
        guard let url=try? file(token:token,key:key,base:base) else{return}
        try? FileManager.default.removeItem(at:url)
    }
    static func clear(token:String,base:URL?=nil) {
        guard let url=try? folder(token:token,base:base) else{return}
        try? FileManager.default.removeItem(at:url)
    }
}


// Durable, session-scoped media outbox. Private device storage, never backed up.
enum LiveMediaOutbox {
    struct Entry: Codable, Identifiable {
        let id:String
        let type:String
        let caption:String
        let created:Date
        var uploadID:String? = nil
        var nextAttempt:Date = .distantPast
        var accepted=false
        var failure:String? = nil
        var isVideo:Bool { type.hasPrefix("video/") }
    }
    private static func folder(_ token:String,_ room:String)throws->URL {
        let key=SHA256.hash(data:Data(room.utf8)).map{String(format:"%02x",$0)}.joined()
        return try LiveRoomCache.folder(token:token,base:nil).appendingPathComponent("media-outbox",isDirectory:true).appendingPathComponent(key,isDirectory:true)
    }
    private static func item(_ token:String,_ room:String,_ id:String)throws->URL {
        guard UUID(uuidString:id) != nil else{throw CocoaError(.fileReadCorruptFile)}
        return try folder(token,room).appendingPathComponent(id,isDirectory:true)
    }
    static func load(_ token:String,_ room:String)->[Entry] {
        guard let root=try? folder(token,room),let dirs=try? FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:nil) else{return []}
        return dirs.compactMap{url in
            guard let bytes=try? Data(contentsOf:url.appendingPathComponent("entry.json")),bytes.count<65536,
                  let entry=try? JSONDecoder().decode(Entry.self,from:bytes),entry.id==url.lastPathComponent else{return nil}
            return entry
        }.sorted{$0.created<$1.created}
    }
    static func enqueue(_ bytes:Data,type:String,caption:String,token:String,room:String)throws->Entry {
        guard !bytes.isEmpty,bytes.count<=10*1024*1024,["image/jpeg","video/mp4","video/quicktime","application/pdf"].contains(type),load(token,room).count<5 else{throw CocoaError(.fileWriteOutOfSpace)}
        let entry=Entry(id:UUID().uuidString.lowercased(),type:type,caption:caption,created:Date())
        let root=try item(token,room,entry.id)
        var sessionFolder=try LiveRoomCache.folder(token:token,base:nil)
        try FileManager.default.createDirectory(at:sessionFolder,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        var options=URLResourceValues();options.isExcludedFromBackup=true
        try sessionFolder.setResourceValues(options)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        do{
            try bytes.write(to:mediaURL(entry,token,room),options:[.atomic,.completeFileProtection])
            try save(entry,token,room)
            return entry
        }catch{try? FileManager.default.removeItem(at:root);throw error}
    }
    static func mediaURL(_ entry:Entry,_ token:String,_ room:String)throws->URL {
        try item(token,room,entry.id).appendingPathComponent(entry.type=="video/quicktime" ? "media.mov":entry.isVideo ? "media.mp4":entry.type=="application/pdf" ? "media.pdf":"media.jpg")
    }
    static func save(_ entry:Entry,_ token:String,_ room:String)throws {
        try JSONEncoder().encode(entry).write(to:item(token,room,entry.id).appendingPathComponent("entry.json"),options:[.atomic,.completeFileProtection])
    }
    static func remove(_ entry:Entry,_ token:String,_ room:String)throws {try FileManager.default.removeItem(at:item(token,room,entry.id))}
    static func clearRoom(_ token:String,_ room:String){if let url=try? folder(token,room){try? FileManager.default.removeItem(at:url)}}
}

@MainActor enum LiveJoinQueue {
    private static let key="pending-group-joins"
    static func pending(_ token:String)->[String]{LiveRoomCache.load([String].self,token:token,key:key,maxAge:.infinity) ?? []}
    static func add(_ id:String,token:String)throws{
        var items=pending(token);if !items.contains(id){guard items.count<100 else{throw CocoaError(.fileWriteOutOfSpace)};items.append(id);try LiveRoomCache.save(items,token:token,key:key)}
    }
    static func remove(_ id:String,token:String)throws{try LiveRoomCache.save(pending(token).filter{$0 != id},token:token,key:key)}
}
