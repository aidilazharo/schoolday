package com.schoolday.app

import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.junit.Assert.*
import org.junit.Test

class SessionJoinsTest {
    private val files = mutableMapOf<String, ByteArray>()
    private val keys = mutableMapOf<String, SecretKey>()
    private var failWrite = false
    private val store = object : JoinStorage {
        override fun read(name: String) = files[name]
        override fun write(name: String, bytes: ByteArray) {
            check(!failWrite)
            files[name] = bytes
        }
        override fun delete(name: String): Boolean { files.remove(name); return true }
        override fun key(alias: String, create: Boolean) = if (!create) keys[alias] else
            keys.getOrPut(alias) { KeyGenerator.getInstance("AES").apply { init(256) }.generateKey() }
        override fun retire(alias: String) { keys.remove(alias) }
    }
    private val queue = SessionJoins(store)

    @Test fun restartAndScopedLogout() {
        files["unrelated-outbox"] = byteArrayOf(42)
        queue.add("a", "private-school")
        queue.add("a", "second")
        queue.add("b", "elsewhere")
        assertEquals(2, keys.size)
        assertTrue(files.values.none { it.decodeToString().contains("private-school") })
        val restarted = SessionJoins(store)
        assertEquals(listOf("private-school", "second"), restarted.pending("a"))
        restarted.remove("a", "second")
        assertEquals(listOf("private-school"), restarted.pending("a"))
        assertTrue(restarted.clear("a"))
        restarted.remove("a", "private-school")
        assertTrue(runCatching { restarted.add("a", "late") }.isFailure)
        assertEquals(1, keys.size)
        assertEquals(2, files.keys.count { !it.endsWith(".retired") })
        assertArrayEquals(byteArrayOf(1),files.filterKeys{it.endsWith(".retired")}.values.single())
        assertTrue(runCatching { SessionJoins(store).add("a","late-after-restart") }.isFailure)
        assertArrayEquals(byteArrayOf(42), files["unrelated-outbox"])
        assertEquals(listOf("elsewhere"), SessionJoins(store).pending("b"))
        assertTrue(SessionJoins(store).pending("a").isEmpty())
    }

    @Test fun legacyMigrationMustCommitBeforeReplay() {
        val old = "group-joins-ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb.json"
        files[old] = "[123]".toByteArray()
        assertTrue(queue.pending("a").isEmpty())
        assertTrue(keys.isEmpty())
        files[old] = "[\"school\"]".toByteArray()
        failWrite = true
        assertTrue(queue.pending("a").isEmpty())
        assertTrue(old in files)
        failWrite = false
        assertEquals(listOf("school"), queue.pending("a"))
        assertFalse(old in files)
        assertEquals(listOf("school"), SessionJoins(store).pending("a"))
    }

    @Test fun unavailableKeyOrDamagedRecordNeverOverwritten() {
        queue.add("a", "school")
        val bytes = files.values.single()
        val original = bytes.copyOf()
        bytes[15] = bytes[15].inc()
        assertTrue(queue.pending("a").isEmpty())
        assertTrue(runCatching { queue.add("a", "another") }.isFailure)
        assertSame(bytes, files.values.single())
        original.copyInto(bytes)
        keys.clear()
        assertTrue(queue.pending("a").isEmpty())
        assertTrue(runCatching { queue.add("a", "another") }.isFailure)
        assertTrue(keys.isEmpty())
        assertArrayEquals(original, files.values.single())
    }
}
