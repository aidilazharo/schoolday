// Generated from database/contracts/local-store.json. Do not edit.
enum LiveSchema {
    static let version: Int32 = 2
    static let migrations: [[String]] = [
        ["CREATE TABLE IF NOT EXISTS local_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)"],
        ["CREATE TABLE IF NOT EXISTS public_content_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL)"],
    ]
}
