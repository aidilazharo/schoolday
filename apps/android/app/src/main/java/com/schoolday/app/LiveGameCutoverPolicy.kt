package com.schoolday.app

internal object LiveGameCutoverPolicy {
    // null represents a missing capability from the pre-cutover API.
    fun allowsNewLegacyGame(cutover: Boolean, capability: Boolean?): Boolean =
        !cutover && capability != false
}
