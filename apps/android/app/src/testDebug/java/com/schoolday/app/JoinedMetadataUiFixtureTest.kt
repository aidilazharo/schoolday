package com.schoolday.app

import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.junit.Assert.*
import org.junit.Test

class JoinedMetadataUiFixtureTest {
    private class Memory : JoinStorage {
        var bytes: ByteArray? = null
        var secret: SecretKey? = null
        override fun read(name: String) = bytes?.clone()
        override fun write(name: String, bytes: ByteArray) { this.bytes = bytes.clone() }
        override fun delete(name: String): Boolean { bytes = null; return true }
        override fun key(alias: String, create: Boolean): SecretKey? {
            if (secret == null && create) secret = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
            return secret
        }
        override fun retire(alias: String) { secret = null }
    }

    @Test fun syntheticScreenControllerRetiresExpiredSwitchedAndSignedOutGrants() {
        val storage = Memory()
        val fixture = JoinedMetadataUiFixture(storage, "fictional-ui-test")
        assertEquals("Synthetic fixture alpha", fixture.seed().single().name)
        assertNotNull(storage.secret)
        assertFalse(String(requireNotNull(storage.bytes), Charsets.UTF_8).contains("Synthetic fixture alpha"))
        assertTrue(fixture.expire().isEmpty())
        assertNull(storage.bytes); assertNull(storage.secret)
        assertEquals("Synthetic fixture alpha", fixture.seed().single().name)
        assertTrue(fixture.switchAccount().isEmpty())
        assertNull(storage.bytes); assertNull(storage.secret)
        repeat(3) {
            assertEquals("Synthetic fixture beta", fixture.seed().single().name)
            assertTrue(fixture.revoke().isEmpty())
            assertNull(storage.bytes); assertNull(storage.secret)
        }
    }
}
