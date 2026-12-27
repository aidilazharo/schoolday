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


// Read-only startup/session checks share the web's bounded retry policy.
// A successful check resets to normal one-minute revalidation.
internal fun startupRetryDelay(failures:Int, random:Double=kotlin.random.Random.nextDouble()):Long {
    if(failures<=0)return 60_000
    val jitter=random.coerceIn(0.0,1.0)
    // Preserve jitter even at the upper retry tier.
    val base=minOf(24_000.0,2_000.0*(1 shl (failures-1).coerceAtMost(4)))
    return kotlin.math.round(base*(1+0.25*jitter)).toLong()
}

internal fun requireMatchingSession(expectedToken:String,expectedAccount:String?,actualToken:String,actualAccount:String,expiresAt:Long,now:Long) {
    require(actualToken==expectedToken && actualAccount.isNotBlank() &&
        (expectedAccount==null || actualAccount==expectedAccount) && expiresAt>now) { "Invalid session response" }
}


internal sealed interface SavedSessionRead {
    data class Saved(val token:String):SavedSessionRead
    data object Missing:SavedSessionRead
    data object Unavailable:SavedSessionRead
}

// A failed decrypt or temporarily locked keystore is not proof the user
// signed out. Only an explicit reset should retire the key and envelope.
internal fun readSavedSession(read:()->String?):SavedSessionRead = try {
    val token=read()
    if(token==null)SavedSessionRead.Missing
    else if(token.matches(Regex("[0-9a-f]{64}")))SavedSessionRead.Saved(token)
    else SavedSessionRead.Unavailable
} catch(_:Exception){SavedSessionRead.Unavailable}
