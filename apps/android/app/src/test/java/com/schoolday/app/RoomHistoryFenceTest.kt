package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class RoomHistoryFenceTest {
    @Test fun mutationAndNewerReadRetireOlderResultAndError() {
        val scope = RoomHistoryFence()
        val beforeSend = scope.begin()
        scope.invalidate()
        assertFalse(scope.accepts(beforeSend))
        val afterSend = scope.begin()
        assertTrue(scope.accepts(afterSend))
        val reconnect = scope.begin()
        assertFalse(scope.accepts(afterSend))
        assertTrue(scope.accepts(reconnect))
        scope.invalidate()
        assertFalse(scope.accepts(reconnect))
        assertFalse(RoomHistoryFence().accepts(reconnect))
    }
}
