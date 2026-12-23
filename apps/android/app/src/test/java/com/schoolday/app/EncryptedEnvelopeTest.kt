package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class EncryptedEnvelopeTest {
    @Test fun onlyCanonicalLowercaseHexEnvelopes() {
        for (value in listOf("ab".repeat(29), "ab".repeat(4124), "0123456789abcdef".repeat(4))) assertTrue(isEncryptedEnvelope(value))
        for (value in listOf("ab".repeat(28), "a".repeat(59), "ab".repeat(4125), "AB".repeat(29), "private".repeat(10), "a".repeat(59)+"\n", "a".repeat(58)+"\r\n", "é".repeat(30), "０".repeat(58))) assertFalse(isEncryptedEnvelope(value))
    }
}
