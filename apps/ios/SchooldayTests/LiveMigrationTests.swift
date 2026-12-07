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
}
