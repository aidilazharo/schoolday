package com.schoolday.app
import org.junit.Test
import org.junit.Assert.*

class LiveSchemaTest {
    @Test fun versionedAdditiveMigrations() {
        assertEquals(LiveSchema.version, LiveSchema.migrations.size)
        assertTrue(LiveSchema.migrations.all { step -> step.all { it.startsWith("CREATE TABLE IF NOT EXISTS") } })
    }
}
