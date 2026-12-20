package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class BiometricAccessStateTest {
    @Test fun startsLockedAndRejectsFailedOrReusedPrompt() {
        val state = BiometricAccessState()
        assertFalse(state.locked("a", false))
        assertTrue(state.locked("a", true))
        val denied = state.begin("a")!!
        assertNull(state.begin("a"))
        assertFalse(state.finish(denied, "a", false))
        assertFalse(state.finish(denied, "a", true))
        assertTrue(state.locked("a", true))
        val allowed = state.begin("a")!!
        assertTrue(state.finish(allowed, "a", true))
        assertFalse(state.locked("a", true))
        assertTrue(state.locked("b", true))
    }

    @Test fun ignoresSuccessAfterBackgroundAccountSwitchOrSignOut() {
        val state = BiometricAccessState()
        val old = state.begin("a")!!
        state.enterBackground()
        assertNull(state.begin("a"))
        state.enterForeground()
        assertFalse(state.finish(old, "a", true))
        val switched = state.begin("a")!!
        assertFalse(state.finish(switched, "b", true))
        val logout = state.begin("a")!!
        state.invalidate()
        assertFalse(state.finish(logout, null, true))
        assertTrue(state.locked("a", true))
    }
}
