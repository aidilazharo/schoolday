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
}
