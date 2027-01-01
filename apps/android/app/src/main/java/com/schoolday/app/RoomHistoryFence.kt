package com.schoolday.app

import java.util.UUID

/** Main-thread-only scope for a room's outstanding history reads. */
internal class RoomHistoryFence {
    private var generation = UUID.randomUUID()
    fun begin(): UUID {
        generation = UUID.randomUUID()
        return generation
    }
    fun invalidate() { begin() }
    fun accepts(read: UUID): Boolean = generation == read
}
