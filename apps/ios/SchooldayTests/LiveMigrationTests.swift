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
    func testRoomCachePersistsIsolatesAndExpires() throws {
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        defer{try? FileManager.default.removeItem(at:root)}
        let now=Date(timeIntervalSince1970:1_800_000_000)
        try LiveRoomCache.save(["message one","message two"],token:"session-a",key:"messages/room-a",base:root,now:now)
        XCTAssertEqual(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,now:now),["message one","message two"])
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-b",key:"messages/room-a",base:root,now:now))
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-b",base:root,now:now))
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,now:now.addingTimeInterval(86401)))
        LiveRoomCache.remove(token:"session-a",key:"messages/room-a",base:root)
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"messages/room-a",base:root,now:now))
        try LiveRoomCache.save(["room"],token:"session-a",key:"rooms",base:root,now:now)
        LiveRoomCache.clear(token:"session-a",base:root)
        XCTAssertNil(LiveRoomCache.load([String].self,token:"session-a",key:"rooms",base:root,now:now))
    }
    func testRoomCacheEncryptsBindsAndRetiresSessionKey() throws {
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        let token="cache-session-a"
        defer{
            LiveRoomCache.clear(token:token,base:root)
            LiveRoomCache.clear(token:"cache-session-b",base:root)
            try? FileManager.default.removeItem(at:root)
        }
        let text="private lesson fixture"
        try LiveRoomCache.save(text,token:token,key:"first",base:root)
        let cache=root.appendingPathComponent("schoolday-room-cache")
        let scope=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:cache,includingPropertiesForKeys:nil).first)
        let first=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:scope,includingPropertiesForKeys:nil).first)
        let bytes=try Data(contentsOf:first)
        XCTAssertNil(bytes.range(of:Data(text.utf8)))
        try LiveRoomCache.save("second",token:token,key:"second",base:root)
        let second=try XCTUnwrap(FileManager.default.contentsOfDirectory(at:scope,includingPropertiesForKeys:nil).first{$0 != first})
        try bytes.write(to:second)
        XCTAssertNil(LiveRoomCache.load(String.self,token:token,key:"second",base:root))
        XCTAssertEqual(LiveRoomCache.load(String.self,token:token,key:"first",base:root),text)

        LiveRoomCache.clear(token:token,base:root,revoke:true)
        XCTAssertThrowsError(try LiveRoomCache.save("late write",token:token,key:"first",base:root))
        try FileManager.default.createDirectory(at:scope,withIntermediateDirectories:true)
        try bytes.write(to:first)
        XCTAssertNil(LiveRoomCache.load(String.self,token:token,key:"first",base:root))
        try LiveRoomCache.save("next session",token:"cache-session-b",key:"first",base:root)
        XCTAssertEqual(LiveRoomCache.load(String.self,token:"cache-session-b",key:"first",base:root),"next session")
    }

    func testPendingJoinMigrationPreservesIntentAndDoesNotFallBackAfterRevocation() throws {
        struct LegacyQueue: Encodable {let savedAt:Date;let value:[String]}
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        let token="legacy-queue-session"
        let now=Date(timeIntervalSince1970:1_800_000_001)
        defer{
            LiveRoomCache.clear(token:token,base:root)
            try? FileManager.default.removeItem(at:root)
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
        XCTAssertEqual(try LiveRoomCache.loadPendingJoins(token:token,base:root,now:now),ids)
        XCTAssertFalse(FileManager.default.fileExists(atPath:clear.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath:sealed.path))
        XCTAssertEqual(try LiveRoomCache.loadPendingJoins(token:token,base:root,now:now),ids)
        LiveRoomCache.clear(token:token,base:root,revoke:true)
        try FileManager.default.createDirectory(at:scope,withIntermediateDirectories:true)
        try old.write(to:clear)
        XCTAssertThrowsError(try LiveRoomCache.loadPendingJoins(token:token,base:root,now:now))
        XCTAssertFalse(FileManager.default.fileExists(atPath:sealed.path))
    }

}
