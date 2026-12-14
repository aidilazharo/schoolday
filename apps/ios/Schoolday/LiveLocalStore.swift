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
    private static func folder(token:String,base:URL?) throws -> URL {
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
    static func load<Value:Codable>(_ type:Value.Type,token:String,key:String,base:URL?=nil,now:Date=Date()) -> Value? {
        guard let url=try? file(token:token,key:key,base:base),
              let data=try? Data(contentsOf:url),data.count<=8*1024*1024,
              let snapshot=try? JSONDecoder().decode(Snapshot<Value>.self,from:data),
              now.timeIntervalSince(snapshot.savedAt)>=0,
              now.timeIntervalSince(snapshot.savedAt)<=24*60*60 else{return nil}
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
