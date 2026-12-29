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
    private static let assessmentName="assessment-scores"
    private static func legacyRoot(_ base:URL?) throws ->URL {
        try folder(token:"",base:base).deletingLastPathComponent()
    }
    // These pre-encryption snapshots carry no authenticated ownership evidence.
    // Keep them out of the session tree so logout cannot erase the only copy.
    static func protectOldScores(base:URL?=nil,keys:Keys = .device) throws {
        try locked {
            let fm=FileManager.default
            let root=try legacyRoot(base)
            guard fm.fileExists(atPath:root.path) else{return}
            let vault=root.appendingPathComponent("unassigned",isDirectory:true)
            var failed=false
            for dir in try fm.contentsOfDirectory(at:root,includingPropertiesForKeys:nil) {
                let id=dir.lastPathComponent
                guard id.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil else{continue}
                let source=dir.appendingPathComponent(hash(assessmentName)+".json")
                guard fm.fileExists(atPath:source.path) else{continue}
                do{
                    let info=try source.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey])
                    guard info.isRegularFile==true,info.isSymbolicLink != true,
                          try dir.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink != true,
                          let size=info.fileSize,size<=maxSnapshotBytes else{throw Failure.oversized}
                    let bytes=try Data(contentsOf:source)
                    let target=vault.appendingPathComponent(id+".sealed")
                    let exists=fm.fileExists(atPath:target.path)
                    let name=hash("unassigned|"+(base?.standardizedFileURL.path ?? "device")+"|"+id)
                    let key=try keys.read(name,!exists)
                    let aad=Data(name.utf8)
                    if !exists {
                        try fm.createDirectory(at:vault,withIntermediateDirectories:true)
                        var excluded=vault
                        var options=URLResourceValues();options.isExcludedFromBackup=true
                        try excluded.setResourceValues(options)
                        guard let sealed=try AES.GCM.seal(bytes,using:key,authenticating:aad).combined else{throw Failure.keyUnavailable}
                        try sealed.write(to:target,options:[.atomic,.completeFileProtection])
                    }
                    let check=try AES.GCM.SealedBox(combined:Data(contentsOf:target))
                    guard try AES.GCM.open(check,using:key,authenticating:aad)==bytes,
                          try Data(contentsOf:source)==bytes else{throw Failure.keyUnavailable}
                    try fm.removeItem(at:source)
                }catch{failed=true}
            }
            if failed{throw Failure.keyUnavailable}
        }
    }
    static func removeUnassignedScores(base:URL?=nil,keys:Keys = .device) throws {
        try locked {
            try protectOldScores(base:base,keys:keys)
            let fm=FileManager.default
            let root=try legacyRoot(base)
            let vault=root.appendingPathComponent("unassigned",isDirectory:true)
            guard fm.fileExists(atPath:vault.path) else{return}
            for file in try fm.contentsOfDirectory(at:vault,includingPropertiesForKeys:nil) {
                let id=file.deletingPathExtension().lastPathComponent
                guard file.pathExtension=="sealed",id.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil else{continue}
                try fm.removeItem(at:file)
                keys.delete(hash("unassigned|"+(base?.standardizedFileURL.path ?? "device")+"|"+id))
            }
        }
    }
    private static func removeLegacy(token:String,key:String,base:URL?) {
        guard key != assessmentName else{return}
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
    private static func marker(_ scope:String,base:URL?) throws -> URL {
        try legacyRoot(base).appendingPathComponent("retired-"+scope)
    }
    private static func encryptionKey(scope:String,create:Bool,keys:Keys,token:String,base:URL?) throws -> SymmetricKey {
        let fm=FileManager.default
        guard !retiredScopes.contains(scope),!fm.fileExists(atPath:try marker(scope,base:base).path) else{throw Failure.revoked}
        if !create{return try keys.read(scope,false)}
        if let existing=try? keys.read(scope,false){return existing}
        // Never mint a replacement over a still-sealed queue or snapshot.
        // A temporarily unavailable original may become readable after unlock.
        let dir=try folder(token:token,base:base)
        if fm.fileExists(atPath:dir.path){
            var failed=false
            guard let files=fm.enumerator(at:dir,includingPropertiesForKeys:nil,options:[],errorHandler:{_,_ in failed=true;return false}) else{throw Failure.keyUnavailable}
            for case let file as URL in files where file.pathExtension=="sealed"{throw Failure.keyUnavailable}
            if failed{throw Failure.keyUnavailable}
        }
        return try keys.read(scope,true)
    }
    static func saveScore(_ value:Int,label:String,token:String,base:URL?=nil,keys:Keys = .device)throws->[String:Int]{
        try locked {
            guard (0...100).contains(value),!label.isEmpty,label.utf8.count<=512 else{throw Failure.invalidQueue}
            let url=try file(token:token,key:assessmentName,base:base)
            var latest=[String:Int]()
            if FileManager.default.fileExists(atPath:url.path){
                guard let restored=load([String:Int].self,token:token,key:assessmentName,base:base,keys:keys,maxAge:.infinity) else{throw Failure.keyUnavailable}
                latest=restored
            }
            latest[label]=value
            try save(latest,token:token,key:assessmentName,base:base,keys:keys)
            return latest
        }
    }
    private static func context(scope:String,record:String)->Data {
        Data(("schoolday.room-cache.v1|"+scope+"|"+hash(record)).utf8)
    }
    // Media files can exceed the JSON snapshot limit. Authenticate raw bytes
    // under a distinct record context and serialize access with session reset.
    fileprivate static func mediaLocked<T>(_ work:() throws->T) rethrows -> T {try locked(work)}
    static func mediaBytes(_ data:Data,seal:Bool,token:String,room:String,id:String,part:String,base:URL?=nil,keys:Keys = .device)throws->Data {
        try locked {
            let owner=scope(token:token,base:base)
            let secret=try encryptionKey(scope:owner,create:seal,keys:keys,token:token,base:base)
            let aad=context(scope:owner,record:"media-v1|"+hash(room)+"|"+id+"|"+part)
            if seal {
                guard let result=try AES.GCM.seal(data,using:secret,authenticating:aad).combined else{throw Failure.keyUnavailable}
                return result
            }
            return try AES.GCM.open(AES.GCM.SealedBox(combined:data),using:secret,authenticating:aad)
        }
    }
    static func save<Value:Codable>(_ value:Value,token:String,key:String,base:URL?=nil,keys:Keys = .device,now:Date=Date()) throws {
        try locked {
            let scope=Self.scope(token:token,base:base)
            let state=try JSONEncoder().encode(Snapshot(savedAt:now,value:value))
            guard state.count<=maxSnapshotBytes else{throw Failure.oversized}
            let secret=try encryptionKey(scope:scope,create:true,keys:keys,token:token,base:base)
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
            guard let secret=try? encryptionKey(scope:scope,create:false,keys:keys,token:token,base:base),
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
    // A rooms-list denial does not revoke the learner's whole login.
    static func removeRoomAccess(token:String,ids:Set<String>,base:URL?=nil,keys:Keys = .device) {
        locked {
            remove(token:token,key:"rooms",base:base)
            let media=LiveMediaOutbox(base:base,keys:keys)
            for id in ids{
                remove(token:token,key:"messages/"+id,base:base)
                media.clearRoom(token,id)
            }
        }
    }
    static func clear(token:String,base:URL?=nil,keys:Keys = .device,revoke:Bool=false) {
        locked {
            let scope=Self.scope(token:token,base:base)
            // A delayed network task may not re-create storage for a signed-out session.
            if revoke{
                retiredScopes.insert(scope)
                if let url=try? marker(scope,base:base){
                    try? FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
                    try? Data([1]).write(to:url,options:[.atomic,.completeFileProtection])
                }
            }
            keys.delete(scope)
            guard let url=try? folder(token:token,base:base) else{return}
            try? protectOldScores(base:base,keys:keys)
            // A locked Keychain must never turn cleanup into orphan data loss.
            let legacy=hash(assessmentName)+".json"
            let fm=FileManager.default
            if fm.fileExists(atPath:url.appendingPathComponent(legacy).path){
                for child in (try? fm.contentsOfDirectory(at:url,includingPropertiesForKeys:nil)) ?? [] where child.lastPathComponent != legacy{
                    try? fm.removeItem(at:child)
                }
            }else{try? fm.removeItem(at:url)}
        }
    }
}


// Durable, session-scoped media outbox. Private device storage, never backed up.
struct LiveMediaOutbox {
    static let device=LiveMediaOutbox(base:nil,keys:.device)
    let base:URL?
    let keys:LiveRoomCache.Keys
    struct Entry: Codable, Identifiable, Equatable {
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
    private func folder(_ token:String,_ room:String)throws->URL {
        let key=SHA256.hash(data:Data(room.utf8)).map{String(format:"%02x",$0)}.joined()
        return try LiveRoomCache.folder(token:token,base:base).appendingPathComponent("media-outbox",isDirectory:true).appendingPathComponent(key,isDirectory:true)
    }
    private func item(_ token:String,_ room:String,_ id:String)throws->URL {
        guard UUID(uuidString:id) != nil else{throw CocoaError(.fileReadCorruptFile)}
        return try folder(token,room).appendingPathComponent(id,isDirectory:true)
    }
    private func readPart(_ token:String,_ room:String,_ id:String,_ part:String,legacy:URL,limit:Int)throws->Data{
        try LiveRoomCache.mediaLocked {
            let url=try item(token,room,id).appendingPathComponent(part+".sealed")
            let fm=FileManager.default
            let present=fm.fileExists(atPath:url.path)
            let source=present ? url : legacy
            guard let size=try source.resourceValues(forKeys:[.fileSizeKey]).fileSize,
                  size>0,size<=limit+(present ? 28 : 0) else{throw CocoaError(.fileReadCorruptFile)}
            let data=try Data(contentsOf:source)
            if present {
                let clear=try LiveRoomCache.mediaBytes(data,seal:false,token:token,room:room,id:id,part:part,base:base,keys:keys)
                if fm.fileExists(atPath:legacy.path),try Data(contentsOf:legacy)==clear{try fm.removeItem(at:legacy)}
                return clear
            }
            let sealed=try LiveRoomCache.mediaBytes(data,seal:true,token:token,room:room,id:id,part:part,base:base,keys:keys)
            try sealed.write(to:url,options:[.atomic,.completeFileProtection])
            guard try LiveRoomCache.mediaBytes(Data(contentsOf:url),seal:false,token:token,room:room,id:id,part:part,base:base,keys:keys)==data else{throw CocoaError(.fileReadCorruptFile)}
            try fm.removeItem(at:legacy)
            return data
        }
    }
    func load(_ token:String,_ room:String)->[Entry] {
        guard let root=try? folder(token,room),let dirs=try? FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:nil) else{return []}
        return dirs.compactMap{url -> Entry? in
            guard let bytes=try? readPart(token,room,url.lastPathComponent,"entry",legacy:url.appendingPathComponent("entry.json"),limit:65536),
                  let entry=try? JSONDecoder().decode(Entry.self,from:bytes),entry.id==url.lastPathComponent else{return nil}
            if !FileManager.default.fileExists(atPath:url.appendingPathComponent("payload.sealed").path),
               (try? payload(entry,token,room)) == nil{return nil}
            return entry
        }.sorted{$0.created<$1.created}
    }
    func payload(_ entry:Entry,_ token:String,_ room:String)throws->Data {
        try readPart(token,room,entry.id,"payload",legacy:mediaURL(entry,token,room),limit:10*1024*1024)
    }
    func enqueue(_ bytes:Data,type:String,caption:String,token:String,room:String)throws->Entry {
        try LiveRoomCache.mediaLocked {
        guard !bytes.isEmpty,bytes.count<=10*1024*1024,["image/jpeg","video/mp4","video/quicktime","application/pdf"].contains(type),load(token,room).count<5 else{throw CocoaError(.fileWriteOutOfSpace)}
        let entry=Entry(id:UUID().uuidString.lowercased(),type:type,caption:caption,created:Date())
        let root=try item(token,room,entry.id)
        var sessionFolder=try LiveRoomCache.folder(token:token,base:base)
        try FileManager.default.createDirectory(at:sessionFolder,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        var options=URLResourceValues();options.isExcludedFromBackup=true
        try sessionFolder.setResourceValues(options)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        do{
            let sealed=try LiveRoomCache.mediaBytes(bytes,seal:true,token:token,room:room,id:entry.id,part:"payload",base:base,keys:keys)
            try sealed.write(to:root.appendingPathComponent("payload.sealed"),options:[.atomic,.completeFileProtection])
            try write(entry,token,room)
            return entry
        }catch{try? FileManager.default.removeItem(at:root);throw error}
    }
    }
    private func mediaURL(_ entry:Entry,_ token:String,_ room:String)throws->URL {
        try item(token,room,entry.id).appendingPathComponent(entry.type=="video/quicktime" ? "media.mov":entry.isVideo ? "media.mp4":entry.type=="application/pdf" ? "media.pdf":"media.jpg")
    }
    func isCurrent(_ expected:Entry,_ token:String,_ room:String)->Bool {
        LiveRoomCache.mediaLocked {
            guard let root=try? item(token,room,expected.id),
                  FileManager.default.fileExists(atPath:root.appendingPathComponent("payload.sealed").path),
                  let bytes=try? readPart(token,room,expected.id,"entry",legacy:root.appendingPathComponent("entry.json"),limit:65536),
                  let current=try? JSONDecoder().decode(Entry.self,from:bytes) else{return false}
            return current==expected
        }
    }
    func save(_ entry:Entry,_ token:String,_ room:String,replacing expected:Entry)throws {
        try LiveRoomCache.mediaLocked {
            guard entry.id==expected.id,!expected.accepted,expected.failure==nil,
                  isCurrent(expected,token,room) else{throw CancellationError()}
            try write(entry,token,room)
        }
    }
    private func write(_ entry:Entry,_ token:String,_ room:String)throws {
        try LiveRoomCache.mediaLocked {
            let root=try item(token,room,entry.id)
            guard FileManager.default.fileExists(atPath:root.appendingPathComponent("payload.sealed").path) else{throw CocoaError(.fileNoSuchFile)}
            let bytes=try LiveRoomCache.mediaBytes(JSONEncoder().encode(entry),seal:true,token:token,room:room,id:entry.id,part:"entry",base:base,keys:keys)
            try bytes.write(to:root.appendingPathComponent("entry.sealed"),options:[.atomic,.completeFileProtection])
        }
    }
    func remove(_ entry:Entry,_ token:String,_ room:String)throws {
        try LiveRoomCache.mediaLocked{try FileManager.default.removeItem(at:item(token,room,entry.id))}
    }
    func clearRoom(_ token:String,_ room:String){
        LiveRoomCache.mediaLocked{if let url=try? folder(token,room){try? FileManager.default.removeItem(at:url)}}
    }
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
