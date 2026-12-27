package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class JoinedMetadataTransportTest {
    @Test fun missingCoercedAndUnsafeSessionExpiryDisablesMetadata() {
        listOf(null,"10000",10000.0,true,-1L,0L,Long.MAX_VALUE).forEach {
            assertEquals(0L,JoinedMetadataTransport.sessionExpiry(it))
        }
        assertEquals(10000L,JoinedMetadataTransport.sessionExpiry(10000))
        assertEquals(1798300000000L,JoinedMetadataTransport.sessionExpiry(1798300000000L))
    }
    @Test fun responseCapAndStrictUtf8AreEnforcedBeforeJsonParsing() {
        assertEquals(1,JoinedMetadataTransport.readGrant("{\"schema\":1}".byteInputStream()).getInt("schema"))
        for(bytes in listOf(ByteArray(512*1024+1){32},byteArrayOf(123,34,-1,34,58,49,125), "[]".toByteArray())){
            assertTrue(runCatching{JoinedMetadataTransport.readGrant(bytes.inputStream())}.isFailure)
        }
    }
}
