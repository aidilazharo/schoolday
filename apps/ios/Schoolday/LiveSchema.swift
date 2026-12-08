// Generated from database/contracts/local-store.json. Do not edit.
enum LiveSchema {
    static let version: Int32 = 3
    static let migrations: [[String]] = [
        ["CREATE TABLE IF NOT EXISTS local_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)"],
        ["CREATE TABLE IF NOT EXISTS public_content_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL)"],
        ["CREATE TABLE IF NOT EXISTS encrypted_outbox (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, conversation_id TEXT NOT NULL, ciphertext TEXT NOT NULL, created_at INTEGER NOT NULL)", "CREATE INDEX IF NOT EXISTS encrypted_outbox_account ON encrypted_outbox(account_id, conversation_id, created_at)"],
    ]
}
