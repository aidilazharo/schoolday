package com.schoolday.app

// A prompt result is single-use, foreground-only and bound to its original session.
internal class BiometricAccessState {
    data class Attempt(val session: String, val generation: Long)
    private var generation = 0L
    private var active = true
    private var pending: Attempt? = null
    private var unlocked: String? = null

    fun locked(session: String, enabled: Boolean): Boolean = enabled && (!active || unlocked != session)

    fun begin(session: String): Attempt? {
        if (!active || pending != null) return null
        return Attempt(session, ++generation).also { pending = it }
    }

    fun finish(attempt: Attempt, current: String?, verified: Boolean): Boolean {
        if (pending != attempt) return false
        pending = null
        if (!active || !verified || attempt.session != current) return false
        unlocked = current
        return true
    }

    fun enterForeground() { active = true }
    fun enterBackground() { active = false; invalidate() }
    fun invalidate() { ++generation; pending = null; unlocked = null }
}
