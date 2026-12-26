package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class LiveGameCutoverPolicyTest {
    @Test fun onlyPreCutoverMayCreateLegacyGames() {
        assertTrue(LiveGameCutoverPolicy.allowsNewLegacyGame(false, true))
        assertTrue(LiveGameCutoverPolicy.allowsNewLegacyGame(false, null))
        assertFalse(LiveGameCutoverPolicy.allowsNewLegacyGame(false, false))
        for (value in listOf(true, false, null))
            assertFalse(LiveGameCutoverPolicy.allowsNewLegacyGame(true, value))
    }
}
