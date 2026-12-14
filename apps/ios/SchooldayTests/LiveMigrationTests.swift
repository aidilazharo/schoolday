import XCTest
import SQLite3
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
}
