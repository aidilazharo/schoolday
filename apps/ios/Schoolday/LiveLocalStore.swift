import Foundation
import SQLite3
import CryptoKit
import Security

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
    private enum Failure: Error { case keyUnavailable, keychain(OSStatus), revoked, oversized, invalidQueue }
    // Dependencies are scoped to an individual cache operation. Only tests
    // supply a fixture; the app always uses the device Keychain and fails closed.
    struct Keys {
        let read: (String, Bool) throws -> SymmetricKey
        let delete: (String) -> Void
        static let device=Keys(read: LiveRoomCache.deviceKey, delete: { scope in
            _ = SecItemDelete(LiveRoomCache.keyQuery(scope) as CFDictionary)
        })
    }
    private static let service="schoolday.room-cache.v1"
    private static let accessLock=NSRecursiveLock()
    fileprivate static let pendingJoinsKey="pending-group-joins"
    private static var retiredScopes=Set<String>()
    private static let maxSnapshotBytes=8*1024*1024

    private static func hash(_ value:String)->String {
        SHA256.hash(data:Data(value.utf8)).map{String(format:"%02x",$0)}.joined()
    }
    private static func locked<T>(_ work:() throws->T) rethrows -> T {
        accessLock.lock();defer{accessLock.unlock()}
        return try work()
    }
    fileprivate static func folder(token:String,base:URL?) throws -> URL {
        let root = try base ?? FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        return root.appendingPathComponent("schoolday-room-cache",isDirectory:true).appendingPathComponent(hash(token),isDirectory:true)
    }
    private static func file(token:String,key:String,base:URL?,legacy:Bool=false) throws -> URL {
        try folder(token:token,base:base).appendingPathComponent(hash(key)+(legacy ? ".json" : ".sealed"))
    }
    private static func removeLegacy(token:String,key:String,base:URL?) {
        if let old=try? file(token:token,key:key,base:base,legacy:true){try? FileManager.default.removeItem(at:old)}
    }
    private static func scope(token:String,base:URL?)->String {
        hash((base?.standardizedFileURL.path ?? "application-support")+"|"+token)
    }
    private static func keyQuery(_ scope:String)->[String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:scope]
    }
    private static func deviceKey(_ scope:String,_ create:Bool) throws -> SymmetricKey {
        let base=keyQuery(scope)
        let query=base.merging([kSecReturnData as String:true,kSecMatchLimit as String:kSecMatchLimitOne]){_,new in new}
        var found:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&found)
        if status==errSecSuccess,let data=found as? Data,data.count==32{return SymmetricKey(data:data)}
        guard status==errSecItemNotFound else{
            if status==errSecSuccess{throw Failure.keyUnavailable}
            throw Failure.keychain(status)
        }
        guard create else{throw Failure.keyUnavailable}
        let key=SymmetricKey(size:.bits256)
        let attributes=base.merging([kSecValueData as String:key.withUnsafeBytes{Data($0)},kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]){_,new in new}
        let added=SecItemAdd(attributes as CFDictionary,nil)
        if added==errSecDuplicateItem{return try deviceKey(scope,false)}
        guard added==errSecSuccess else{throw Failure.keychain(added)}
        return key
    }
    private static func encryptionKey(scope:String,create:Bool,keys:Keys) throws -> SymmetricKey {
        guard !retiredScopes.contains(scope) else{throw Failure.revoked}
        return try keys.read(scope,create)
    }
    private static func context(scope:String,record:String)->Data {
        Data(("schoolday.room-cache.v1|"+scope+"|"+hash(record)).utf8)
    }
    static func save<Value:Codable>(_ value:Value,token:String,key:String,base:URL?=nil,keys:Keys = .device,now:Date=Date()) throws {
        try locked {
            let scope=Self.scope(token:token,base:base)
            let state=try JSONEncoder().encode(Snapshot(savedAt:now,value:value))
            guard state.count<=maxSnapshotBytes else{throw Failure.oversized}
            let secret=try encryptionKey(scope:scope,create:true,keys:keys)
            let box=try AES.GCM.seal(state,using:secret,authenticating:context(scope:scope,record:key))
            guard let sealed=box.combined else{throw Failure.keyUnavailable}
            var directory=try folder(token:token,base:base)
            // Create missing parents first. Applying protection during recursive
            // creation can fail while creating an intermediate URL on Simulator.
            let manager=FileManager.default
            try manager.createDirectory(at:directory,withIntermediateDirectories:true)
            try manager.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:directory.path)
            var options=URLResourceValues();options.isExcludedFromBackup=true
            try directory.setResourceValues(options)
            try sealed.write(to:file(token:token,key:key,base:base),options:[.atomic,.completeFileProtection])
            removeLegacy(token:token,key:key,base:base)
        }
    }
    static func load<Value:Codable>(_ type:Value.Type,token:String,key:String,base:URL?=nil,keys:Keys = .device,now:Date=Date(),maxAge:TimeInterval=24*60*60) -> Value? {
        locked {
            let scope=Self.scope(token:token,base:base)
            // Cleartext cache entries were never authoritative. Fetch fresh data after upgrade.
            if key != pendingJoinsKey{removeLegacy(token:token,key:key,base:base)}
            guard let url=try? file(token:token,key:key,base:base),
                  let size=(try? url.resourceValues(forKeys:[.fileSizeKey]))?.fileSize,
                  size<=maxSnapshotBytes+28,
                  let data=try? Data(contentsOf:url),data.count<=maxSnapshotBytes+28 else{return nil}
            guard let secret=try? encryptionKey(scope:scope,create:false,keys:keys),
                  let box=try? AES.GCM.SealedBox(combined:data),
                  let clear=try? AES.GCM.open(box,using:secret,authenticating:context(scope:scope,record:key)),
                  let snapshot=try? JSONDecoder().decode(Snapshot<Value>.self,from:clear),
                  now.timeIntervalSince(snapshot.savedAt)>=0,
                  now.timeIntervalSince(snapshot.savedAt)<=maxAge else{return nil}
            return snapshot.value
        }
    }
    private static func validPendingJoins(_ ids:[String])->Bool {
        ids.count<=100 && Set(ids).count==ids.count && ids.allSatisfy {
            (1...128).contains($0.utf8.count) && $0.utf8.allSatisfy {
                (48...57).contains($0)||(65...90).contains($0)||(97...122).contains($0)||$0==45||$0==95
            }
        }
    }
    static func loadPendingJoins(token:String,base:URL?=nil,keys:Keys = .device,now:Date=Date()) throws -> [String] {
        try locked {
            let key=pendingJoinsKey
            let scope=Self.scope(token:token,base:base)
            guard !retiredScopes.contains(scope) else{throw Failure.revoked}
            let sealed=try file(token:token,key:key,base:base)
            let old=try file(token:token,key:key,base:base,legacy:true)
            let manager=FileManager.default
            if let items=load([String].self,token:token,key:key,base:base,keys:keys,now:now,maxAge:.infinity) {
                guard validPendingJoins(items) else{throw Failure.invalidQueue}
                removeLegacy(token:token,key:key,base:base)
                return items
            }
            // If an encrypted queue already exists, never fall back to cleartext.
            guard !manager.fileExists(atPath:sealed.path) else{throw Failure.keyUnavailable}
            guard manager.fileExists(atPath:old.path) else{return []}
            guard let size=(try old.resourceValues(forKeys:[.fileSizeKey])).fileSize,size<=16*1024 else{throw Failure.invalidQueue}
            let bytes=try Data(contentsOf:old)
            guard bytes.count<=16*1024,
                  let snapshot=try? JSONDecoder().decode(Snapshot<[String]>.self,from:bytes),
                  snapshot.savedAt<=now,validPendingJoins(snapshot.value) else{throw Failure.invalidQueue}
            // This import does not grant membership; replay still uses the existing
            // authenticated API. Leave the old file intact until sealed write commits.
            try save(snapshot.value,token:token,key:key,base:base,keys:keys,now:snapshot.savedAt)
            return snapshot.value
        }
    }
    static func remove(token:String,key:String,base:URL?=nil) {
        locked {
            removeLegacy(token:token,key:key,base:base)
            guard let url=try? file(token:token,key:key,base:base) else{return}
            try? FileManager.default.removeItem(at:url)
        }
    }
    static func clear(token:String,base:URL?=nil,keys:Keys = .device,revoke:Bool=false) {
        locked {
            let scope=Self.scope(token:token,base:base)
            // A delayed network task may not re-create storage for a signed-out session.
            if revoke{retiredScopes.insert(scope)}
            keys.delete(scope)
            guard let url=try? folder(token:token,base:base) else{return}
            try? FileManager.default.removeItem(at:url)
        }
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
    static func pending(_ token:String)->[String]{(try? LiveRoomCache.loadPendingJoins(token:token)) ?? []}
    static func add(_ id:String,token:String)throws{
        var items=try LiveRoomCache.loadPendingJoins(token:token)
        if !items.contains(id){
            guard items.count<100 else{throw CocoaError(.fileWriteOutOfSpace)}
            items.append(id)
            try LiveRoomCache.save(items,token:token,key:LiveRoomCache.pendingJoinsKey)
        }
    }
    static func remove(_ id:String,token:String)throws{
        let remaining=try LiveRoomCache.loadPendingJoins(token:token).filter{$0 != id}
        try LiveRoomCache.save(remaining,token:token,key:LiveRoomCache.pendingJoinsKey)
    }
}
