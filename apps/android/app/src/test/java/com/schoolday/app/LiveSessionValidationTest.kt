package com.schoolday.app

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveSessionValidationTest {
    @Test fun restoresOnlyAfterSuccessfulServerValidation() = runBlocking {
        val events = mutableListOf<String>()
        val result = validateLiveSession({true}, {"synthetic-session"}, {events += it}, {events += "retire"})
        assertEquals(LiveSessionCheck.Authorized, result)
        assertEquals(listOf("synthetic-session"), events)
    }

    @Test fun onlyUnauthorizedResponseRetiresTheCurrentSession() = runBlocking {
        val events = mutableListOf<String>()
        for (failure in listOf(IOException("offline"), LiveHttpError(503, "unavailable"), LiveHttpError(403, "not confirmed revoked"))) {
            assertEquals(LiveSessionCheck.Retry,
                validateLiveSession<String>({true},{throw failure},{events += it},{events += "retire"}))
        }
        assertTrue(events.isEmpty())
        assertEquals(LiveSessionCheck.Retired,
            validateLiveSession<String>({true},{throw LiveHttpError(401,"revoked")},{events += it},{events += "retire"}))
        assertEquals(listOf("retire"), events)
    }

    @Test fun lateSuccessAndRevocationCannotAffectAReplacementSession() = runBlocking {
        var current = true
        val events = mutableListOf<String>()
        assertEquals(LiveSessionCheck.Obsolete,
            validateLiveSession({current},{current = false; "old session"},{events += it},{events += "retire"}))
        current = true
        assertEquals(LiveSessionCheck.Obsolete,
            validateLiveSession<String>({current},{current = false; throw LiveHttpError(401,"old session revoked")},{events += it},{events += "retire"}))
        assertEquals(LiveSessionCheck.Obsolete,
            validateLiveSession({false},{events += "request"; "unexpected"},{events += it},{events += "retire"}))
        assertTrue(events.isEmpty())
    }

    @Test fun cancellationIsNotRetriedOrApplied() = runBlocking {
        val events = mutableListOf<String>()
        val cancellation = CancellationException("fixture")
        try {
            validateLiveSession<String>({true},{throw cancellation},{events += it},{events += "retire"})
            throw AssertionError("cancellation swallowed")
        } catch (e: CancellationException) {
            assertTrue(e === cancellation)
        }
        assertTrue(events.isEmpty())
    }

    @Test fun startupRetryIsBoundedAndSuccessfulChecksResetIt() {
        assertEquals(listOf(60000L, 2000L, 4000L, 8000L, 16000L, 24000L, 24000L),
            listOf(0,1,2,3,4,5,50).map { startupRetryDelay(it,0.0) })
        assertEquals(2250L,startupRetryDelay(1,0.5))
        assertEquals(10000L,startupRetryDelay(3,1.0))
        for (failures in listOf(5,50)) {
            assertEquals(24000L,startupRetryDelay(failures,0.0))
            assertEquals(27000L,startupRetryDelay(failures,0.5))
            assertEquals(30000L,startupRetryDelay(failures,1.0))
        }
    }

    @Test fun unexpectedSuccessfulResponseDoesNotInstallOrRetireSavedSession() = runBlocking {
        val events=mutableListOf<String>()
        for ((token,account,expiry) in listOf(Triple("wrong","account",100L),Triple("saved","other",100L),Triple("saved","account",10L))) {
            assertEquals(LiveSessionCheck.Retry,validateLiveSession(
                {true},{requireMatchingSession("saved","account",token,account,expiry,10);token},
                {events+=it},{events+="retire"}))
        }
        assertTrue(events.isEmpty())
        requireMatchingSession("saved",null,"saved","account",100,10)
        requireMatchingSession("saved","account","saved","account",100,10)
    }

    @Test fun temporaryStorageFailureIsNotMissingOrRetirement() {
        val token="a".repeat(64)
        assertEquals(SavedSessionRead.Saved(token),readSavedSession{token})
        assertEquals(SavedSessionRead.Missing,readSavedSession{null})
        assertEquals(SavedSessionRead.Unavailable,readSavedSession{throw IOException("temporarily locked")})
        assertEquals(SavedSessionRead.Unavailable,readSavedSession{"malformed"})
    }
}
