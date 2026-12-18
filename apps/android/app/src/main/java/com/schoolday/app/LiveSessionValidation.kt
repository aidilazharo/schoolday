package com.schoolday.app

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

internal class LiveHttpError(val status:Int,message:String):IllegalStateException(message)
internal enum class LiveSessionCheck { Authorized, Retired, Retry, Obsolete }

// A result is actionable only while the same restore or validation is active.
internal suspend fun <T> validateLiveSession(
    isCurrent: () -> Boolean,
    request: suspend () -> T,
    onAuthorized: (T) -> Unit = {},
    onRetired: () -> Unit,
): LiveSessionCheck {
    if (!isCurrent()) return LiveSessionCheck.Obsolete
    val response = try { request() }
    catch (e: CancellationException) { throw e }
    catch (e: Exception) {
        currentCoroutineContext().ensureActive()
        if (!isCurrent()) return LiveSessionCheck.Obsolete
        if (e is LiveHttpError && e.status == 401) {
            onRetired()
            return LiveSessionCheck.Retired
        }
        return LiveSessionCheck.Retry
    }
    currentCoroutineContext().ensureActive()
    if (!isCurrent()) return LiveSessionCheck.Obsolete
    onAuthorized(response)
    return LiveSessionCheck.Authorized
}
