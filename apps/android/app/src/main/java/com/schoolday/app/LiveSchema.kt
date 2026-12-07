// Generated from database/contracts/local-store.json. Do not edit.
package com.schoolday.app
internal object LiveSchema {
    const val version = 2
    val migrations = listOf(
        listOf("CREATE TABLE IF NOT EXISTS local_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)"),
        listOf("CREATE TABLE IF NOT EXISTS public_content_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL)"),
    )
}
