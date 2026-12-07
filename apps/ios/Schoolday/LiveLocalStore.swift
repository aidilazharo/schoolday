import Foundation
import SQLite3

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
