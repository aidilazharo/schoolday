// Generated from database/contracts/local-store.json. Do not edit.
package com.schoolday.app
internal object LiveSchema {
    const val version = 3
    val migrations = listOf(
        listOf("CREATE TABLE IF NOT EXISTS local_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)"),
        listOf("CREATE TABLE IF NOT EXISTS public_content_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL)"),
        listOf("CREATE TABLE IF NOT EXISTS encrypted_outbox (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, conversation_id TEXT NOT NULL, ciphertext TEXT NOT NULL, created_at INTEGER NOT NULL)", "CREATE INDEX IF NOT EXISTS encrypted_outbox_account ON encrypted_outbox(account_id, conversation_id, created_at)"),
    )
}
