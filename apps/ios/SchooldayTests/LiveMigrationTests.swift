import XCTest
import SQLite3
import CryptoKit
@testable import Schoolday

final class LiveMigrationTests: XCTestCase {
    func testUpgradePreservesExistingRows() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".sqlite")
        defer { try? FileManager.default.removeItem(at: url) }
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(url.path, &db), SQLITE_OK)
        XCTAssertEqual(sqlite3_exec(db, "CREATE TABLE local_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO local_metadata VALUES('keep','yes'); PRAGMA user_version=1;", nil,nil,nil), SQLITE_OK)
        sqlite3_close(db); db=nil
        try LiveLocalStore.prepare(at:url)
        try LiveLocalStore.prepare(at:url)
        XCTAssertEqual(sqlite3_open(url.path,&db),SQLITE_OK)
        defer { sqlite3_close(db) }
        var s: OpaquePointer?
        XCTAssertEqual(sqlite3_prepare_v2(db,"SELECT value FROM local_metadata WHERE key='keep'",-1,&s,nil),SQLITE_OK)
        defer { sqlite3_finalize(s) }
        XCTAssertEqual(sqlite3_step(s),SQLITE_ROW)
        XCTAssertEqual(String(cString:sqlite3_column_text(s,0)),"yes")
    }
    private enum FixtureError: Error { case missingKey, unavailable }
    private final class FixtureKeys {
        private var stored=[String:SymmetricKey]()
        var unavailable=false
        var provider:LiveRoomCache.Keys {
            LiveRoomCache.Keys(read: { [self] scope, create in
                if unavailable{throw FixtureError.unavailable}
                if let key=stored[scope]{return key}
                guard create else{throw FixtureError.missingKey}
                let key=SymmetricKey(size:.bits256)
                stored[scope]=key
                return key
            }, delete: { [self] scope in
                _ = stored.removeValue(forKey:scope)
            })
        }
    }
    private func cacheRoot() throws -> URL {
        let manager=FileManager.default
        let container=try manager.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        let root=container.appendingPathComponent("SchooldayCacheTests-"+UUID().uuidString,isDirectory:true)
        try manager.createDirectory(at:root,withIntermediateDirectories:false)
        addTeardownBlock {
            try manager.removeItem(at:root)
        }
        return root
    }
    func testRoomDenialRemovesRoomOnlyAndKeepsAssessment() throws {
        let base=try cacheRoot(),keys=FixtureKeys().provider
        let token="room-scope"
        let media=LiveMediaOutbox(base:base,keys:keys)
        let bytes=Data("synthetic bytes".utf8)
        let item=try media.enqueue(bytes,type:"image/jpeg",caption:"queued",token:token,room:"lost")
        _=try LiveRoomCache.saveScore(73,label:"1:Science",token:token,base:base,keys:keys)
        try LiveRoomCache.save("visible",token:token,key:"messages/lost",base:base,keys:keys)
        LiveRoomCache.removeRoomAccess(token:token,ids:["lost"],base:base,keys:keys)
        XCTAssertThrowsError(try media.payload(item,token,"lost"))
        XCTAssertNil(LiveRoomCache.load(String.self,token:token,key:"messages/lost",base:base,keys:keys))
        XCTAssertEqual(LiveRoomCache.load([String:Int].self,token:token,key:"assessment-scores",base:base,keys:keys),["1:Science":73])
    }
    func testLostDeviceKeyCannotSilentlyReplaceCacheAndOriginalCanRecover() throws {
        let base=try cacheRoot()
        let original=FixtureKeys().provider
        let missing=FixtureKeys().provider
        let token="synthetic-recovery"
        let initial=try LiveRoomCache.saveScore(31,label:"1:Reading",token:token,base:base,keys:original)
        XCTAssertEqual(initial,["1:Reading":31])
        let bytes=Data("queue survives unlock".utf8)
        let queue=LiveMediaOutbox(base:base,keys:original)
        let entry=try queue.enqueue(bytes,type:"image/jpeg",caption:"private fixture",token:token,room:"class")
        XCTAssertThrowsError(try LiveRoomCache.saveScore(99,label:"1:Reading",token:token,base:base,keys:missing))
        XCTAssertThrowsError(try LiveRoomCache.save("unrelated",token:token,key:"session",base:base,keys:missing))
        XCTAssertThrowsError(try LiveMediaOutbox(base:base,keys:missing).save(entry,token,"class",replacing:entry))
        XCTAssertEqual(try queue.payload(entry,token,"class"),bytes)
        let next=try LiveRoomCache.saveScore(82,label:"2:Science",token:token,base:base,keys:original)
        XCTAssertEqual(next,["1:Reading":31,"2:Science":82])
        LiveRoomCache.clear(token:token,base:base,keys:original,revoke:true)
        XCTAssertThrowsError(try LiveRoomCache.saveScore(99,label:"2:Science",token:token,base:base,keys:original))
        XCTAssertEqual(try LiveRoomCache.saveScore(5,label:"1:Test",token:"new-owner",base:base,keys:missing),["1:Test":5])
    }
    func testLateUploadCannotOverwriteValidationOrRevocation() throws {
        let base=try cacheRoot(),keys=FixtureKeys().provider
        let first=LiveMediaOutbox(base:base,keys:keys)
        let pending=try first.enqueue(Data([1]),type:"image/jpeg",caption:"test",token:"a",room:"one")
        let restored=LiveMediaOutbox(base:base,keys:keys)
        XCTAssertTrue(restored.isCurrent(pending,"a","one"))
        XCTAssertFalse(restored.isCurrent(pending,"b","one"))
        var validating=pending
        validating.uploadID="fixture"
        try restored.save(validating,"a","one",replacing:pending)
        XCTAssertFalse(first.isCurrent(pending,"a","one"))
        XCTAssertThrowsError(try first.save(pending,"a","one",replacing:pending))
        XCTAssertEqual(restored.load("a","one"),[validating])
        LiveRoomCache.clear(token:"a",base:base,keys:keys,revoke:true)
        XCTAssertFalse(first.isCurrent(validating,"a","one"))
        XCTAssertThrowsError(try first.save(validating,"a","one",replacing:validating))
    }
    func testMediaDiskRestartScopedDeletionAndLateSave() throws {
        let base=try cacheRoot(),keys=FixtureKeys().provider
        let first=LiveMediaOutbox(base:base,keys:keys)
        let data=Data("synthetic image contents".utf8)
        let entry=try first.enqueue(data,type:"image/jpeg",caption:"fictional caption",token:"a",room:"one")
        let other=try first.enqueue(data,type:"video/mp4",caption:"fictional caption",token:"b",room:"one")
        let urls=try XCTUnwrap(FileManager.default.enumerator(at:base,includingPropertiesForKeys:[.isRegularFileKey]))
        var count=0
        for case let url as URL in urls {
            guard try url.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile==true else{continue}
            let bytes=try Data(contentsOf:url)
            XCTAssertEqual(url.pathExtension,"sealed")
            XCTAssertNil(bytes.range(of:data))
            XCTAssertNil(bytes.range(of:Data("fictional caption".utf8)))
            count+=1
        }
        XCTAssertEqual(count,4)
        let restarted=LiveMediaOutbox(base:base,keys:keys)
        XCTAssertEqual(restarted.load("a","one").first?.caption,"fictional caption")
        XCTAssertEqual(try restarted.payload(entry,"a","one"),data)
        XCTAssertThrowsError(try restarted.payload(entry,"b","one"))
        restarted.clearRoom("a","one")
        XCTAssertThrowsError(try first.save(entry,"a","one",replacing:entry))
        XCTAssertEqual(try restarted.payload(other,"b","one"),data)
        LiveRoomCache.clear(token:"b",base:base,keys:keys,revoke:true)
        XCTAssertThrowsError(try restarted.save(other,"b","one",replacing:other))
        XCTAssertThrowsError(try restarted.enqueue(data,type:"image/jpeg",caption:"",token:"b",room:"one"))
    }
    func testMediaPayloadAuthenticatesRoomEntryPartAndRetirement() throws {
        let base=try cacheRoot(),keys=FixtureKeys().provider
        let original=Data("fictional attachment bytes".utf8)
        func crypt(_ data:Data,_ seal:Bool,_ room:String="a",_ id:String="one",_ part:String="payload")throws->Data{
            try LiveRoomCache.mediaBytes(data,seal:seal,token:"fixture",room:room,id:id,part:part,base:base,keys:keys)
        }
        let box=try crypt(original,true)
        XCTAssertNil(box.range(of:original))
        XCTAssertEqual(try crypt(box,false),original)
        XCTAssertThrowsError(try crypt(box,false,"b"))
        XCTAssertThrowsError(try crypt(box,false,"a","two"))
        XCTAssertThrowsError(try crypt(box,false,"a","one","entry"))
        LiveRoomCache.clear(token:"fixture",base:base,keys:keys,revoke:true)
        XCTAssertThrowsError(try crypt(box,false))
        XCTAssertThrowsError(try crypt(original,true))
    }
    func testLegacyScoreQuarantineSurvivesLogoutAndOnlyExplicitRemoval() throws {
        let root=try cacheRoot(),fixture=FixtureKeys()
        let keys=fixture.provider
        func digest(_ name:String)->String {
            SHA256.hash(data:Data(name.utf8)).map{String(format:"%02x",$0)}.joined()
        }
        let cache=root.appendingPathComponent("schoolday-room-cache")
        let dir=cache.appendingPathComponent(digest("old"))
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        let old=dir.appendingPathComponent(digest("assessment-scores")+".json")
        let original=Data("fictional private subject".utf8)
        try original.write(to:old)
        fixture.unavailable=true
        LiveRoomCache.clear(token:"old",base:root,keys:keys,revoke:true)
        XCTAssertEqual(try Data(contentsOf:old),original)
        fixture.unavailable=false
        try LiveRoomCache.protectOldScores(base:root,keys:keys)
        let sealed=cache.appendingPathComponent("unassigned").appendingPathComponent(digest("old")+".sealed")
        let stored=try Data(contentsOf:sealed)
        XCTAssertNil(stored.range(of:original))
        XCTAssertFalse(FileManager.default.fileExists(atPath:old.path))
        XCTAssertNil(LiveRoomCache.load([String:Int].self,token:"new",key:"assessment-scores",base:root,keys:keys))
        try LiveRoomCache.save(["1:Test":30],token:"new",key:"assessment-scores",base:root,keys:keys)
        LiveRoomCache.clear(token:"old",base:root,keys:keys,revoke:true)
        XCTAssertEqual(try Data(contentsOf:sealed),stored)
        try LiveRoomCache.removeUnassignedScores(base:root,keys:keys)
        XCTAssertFalse(FileManager.default.fileExists(atPath:sealed.path))
        XCTAssertEqual(LiveRoomCache.load([String:Int].self,token:"new",key:"assessment-scores",base:root,keys:keys),["1:Test":30])
    }
    func testAssessmentScoresAreSessionScopedAndRetiredOnLogout() throws {
        let root=try cacheRoot()
        let keys=FixtureKeys().provider
        let record="assessment-scores"
        try LiveRoomCache.save(["1:Private subject":80],token:"assessment-a",key:record,base:root,keys:keys)
        try LiveRoomCache.save(["1:Private subject":20],token:"assessment-b",key:record,base:root,keys:keys)
        XCTAssertEqual(LiveRoomCache.load([String:Int].self,token:"assessment-a",key:record,base:root,keys:keys,maxAge:.infinity),["1:Private subject":80])
        LiveRoomCache.clear(token:"assessment-a",base:root,keys:keys,revoke:true)
        XCTAssertNil(LiveRoomCache.load([String:Int].self,token:"assessment-a",key:record,base:root,keys:keys,maxAge:.infinity))
        XCTAssertThrowsError(try LiveRoomCache.save(["1:Private subject":99],token:"assessment-a",key:record,base:root,keys:keys))
        XCTAssertEqual(LiveRoomCache.load([String:Int].self,token:"assessment-b",key:record,base:root,keys:keys,maxAge:.infinity),["1:Private subject":20])
    }
    func testRoomCachePersistsIsolatesAndExpires() throws {
        let root=try cacheRoot()
        let keys=FixtureKeys().provider
        let now=Date(timeIntervalSince1970:1_800_000_000)
        try LiveRoomCache.save(["message one","message two"],token:"session-a",key:"messages/room-a",base:root,keys:keys,now:now)
        XCTAssertEqual(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,keys:keys,now:now),["message one","message two"])
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-b",key:"messages/room-a",base:root,keys:keys,now:now))
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-b",base:root,keys:keys,now:now))
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,keys:keys,now:now.addingTimeInterval(86401)))
        LiveRoomCache.remove(token:"session-a",key:"messages/room-a",base:root)
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,keys:keys,now:now))
        try LiveRoomCache.save(["room"],token:"session-a",key:"rooms",base:root,keys:keys,now:now)
        LiveRoomCache.clear(token:"session-a",base:root,keys:keys)
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"rooms",base:root,keys:keys,now:now))
    }
    func testRoomCacheEncryptsBindsAndRetiresSessionKey() throws {
        let root=try cacheRoot()
        let keys=FixtureKeys().provider
        let token="cache-session-a"
        defer{
            LiveRoomCache.clear(token:token,base:root,keys:keys)
            LiveRoomCache.clear(token:"cache-session-b",base:root,keys:keys)
        }
        let text="private lesson fixture"
        try LiveRoomCache.save(text,token:token,key:"first",base:root,keys:keys)
        let cache=root.appendingPathComponent("schoolday-room-cache")
        let scope=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:cache,includingPropertiesForKeys:nil).first)
        let first=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:scope,includingPropertiesForKeys:nil).first)
        let bytes=try Data(contentsOf:first)
        XCTAssertNil(bytes.range(of:Data(text.utf8)))
        try LiveRoomCache.save("second",token:token,key:"second",base:root,keys:keys)
        let second=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:scope,includingPropertiesForKeys:nil).first{$0 != first})
        try bytes.write(to:second)
        XCTAssertNil(LiveRoomCache.load(String.self,token:token,key:"second",base:root,keys:keys))
        XCTAssertEqual(LiveRoomCache.load(String.self,token:token,key:"first",base:root,keys:keys),text)

        LiveRoomCache.clear(token:token,base:root,keys:keys,revoke:true)
        XCTAssertThrowsError(try LiveRoomCache.save("late write",token:token,key:"first",base:root,keys:keys))
        try FileManager.default.createDirectory(at:scope,withIntermediateDirectories:true)
        try bytes.write(to:first)
        XCTAssertNil(LiveRoomCache.load(String.self,token:token,key:"first",base:root,keys:keys))
        try LiveRoomCache.save("next session",token:"cache-session-b",key:"first",base:root,keys:keys)
        XCTAssertEqual(LiveRoomCache.load(String.self,token:"cache-session-b",key:"first",base:root,keys:keys),"next session")
    }

    func testRevokedLoginSnapshotCannotBeRestoredOrRecreated() throws {
        struct LoginSnapshot: Codable, Equatable {
            let user: String
            let expiresAt: Int64
        }
        let root=try cacheRoot()
        let keys=FixtureKeys().provider
        let tokenA="revoked-login-fixture"
        let tokenB="independent-login-fixture"
        let now=Date(timeIntervalSince1970:1_800_000_001)
        let original=LoginSnapshot(user:"fixture-a",expiresAt:1_800_003_600_000)
        let independent=LoginSnapshot(user:"fixture-b",expiresAt:1_800_003_600_000)

        // Use the same record name and revocation flag as the production
        // session restore/reset path. Never read an actual Keychain item.
        try LiveRoomCache.save(original,token:tokenA,key:"session",base:root,keys:keys,now:now)
        try LiveRoomCache.save(independent,token:tokenB,key:"session",base:root,keys:keys,now:now)
        XCTAssertEqual(LiveRoomCache.load(LoginSnapshot.self,token:tokenA,key:"session",base:root,keys:keys,now:now),original)
        XCTAssertEqual(LiveRoomCache.load(LoginSnapshot.self,token:tokenB,key:"session",base:root,keys:keys,now:now),independent)

        LiveRoomCache.clear(token:tokenA,base:root,keys:keys,revoke:true)
        XCTAssertNil(LiveRoomCache.load(LoginSnapshot.self,token:tokenA,key:"session",base:root,keys:keys,now:now))
        XCTAssertThrowsError(try LiveRoomCache.save(original,token:tokenA,key:"session",base:root,keys:keys,now:now))
        XCTAssertEqual(LiveRoomCache.load(LoginSnapshot.self,token:tokenB,key:"session",base:root,keys:keys,now:now),independent)
    }

    func testPendingJoinMigrationPreservesIntentAndDoesNotFallBackAfterRevocation() throws {
        struct LegacyQueue: Encodable {let savedAt:Date;let value:[String]}
        let root=try cacheRoot()
        let keyFixture=FixtureKeys(),keys=keyFixture.provider
        let token="legacy-queue-session"
        let now=Date(timeIntervalSince1970:1_800_000_001)
        defer{
            LiveRoomCache.clear(token:token,base:root,keys:keys)
        }
        func digest(_ input:String)->String {
            SHA256.hash(data:Data(input.utf8)).map{String(format:"%02x",$0)}.joined()
        }
        let scope=root.appendingPathComponent("schoolday-room-cache").appendingPathComponent(digest(token))
        let name=digest("pending-group-joins")
        let clear=scope.appendingPathComponent(name+".json")
        let sealed=scope.appendingPathComponent(name+".sealed")
        let ids=["my-kpm-jba0001","my-kpm-jba0002"]
        let old=try JSONEncoder().encode(LegacyQueue(savedAt:now.addingTimeInterval(-1),value:ids))
        try FileManager.default.createDirectory(at:scope,withIntermediateDirectories:true)
        try old.write(to:clear)
        keyFixture.unavailable=true
        XCTAssertThrowsError(try LiveRoomCache.loadPendingJoins(token:token,base:root,keys:keys,now:now))
        XCTAssertEqual(try Data(contentsOf:clear),old)
        XCTAssertFalse(FileManager.default.fileExists(atPath:sealed.path))
        keyFixture.unavailable=false
        XCTAssertEqual(try LiveRoomCache.loadPendingJoins(token:token,base:root,keys:keys,now:now),ids)
        XCTAssertFalse(FileManager.default.fileExists(atPath:clear.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath:sealed.path))
        XCTAssertEqual(try LiveRoomCache.loadPendingJoins(token:token,base:root,keys:keys,now:now),ids)
        // A sealed queue that cannot be opened never falls back to a competing legacy queue.
        try old.write(to:clear)
        keyFixture.unavailable=true
        XCTAssertThrowsError(try LiveRoomCache.loadPendingJoins(token:token,base:root,keys:keys,now:now))
        keyFixture.unavailable=false
        LiveRoomCache.clear(token:token,base:root,keys:keys,revoke:true)
        try FileManager.default.createDirectory(at:scope,withIntermediateDirectories:true)
        try old.write(to:clear)
        XCTAssertThrowsError(try LiveRoomCache.loadPendingJoins(token:token,base:root,keys:keys,now:now))
        XCTAssertFalse(FileManager.default.fileExists(atPath:sealed.path))
    }

}
