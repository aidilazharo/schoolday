package com.schoolday.app

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.annotation.RequiresApi
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

internal object LiveBiometricLock {
    private const val preference = "schoolday.biometric-lock"
    private const val scopeKey = "session"
    private const val unavailable = "Biometrics are unavailable or have changed. Use your verified Schoolday sign-in to regain access."

    fun scope(token: String) = LiveTransport.hex(MessageDigest.getInstance("SHA-256")
        .digest(("schoolday-biometric-lock-v1:" + token).toByteArray(Charsets.UTF_8)))
    private fun settings(context: Context) = context.getSharedPreferences(preference, Context.MODE_PRIVATE)
    private fun alias(scope: String) = "schoolday-biometric-lock-v1-" + scope
    private fun keys() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    fun enabled(context: Context, scope: String) = settings(context).getString(scopeKey, null) == scope
    fun hasLock(context: Context) = settings(context).contains(scopeKey)
    fun available(context: Context): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Api30.available(context)

    fun enable(context: Context, scope: String): Boolean =
        settings(context).edit().putString(scopeKey, scope).commit()

    fun disable(context: Context, scope: String): Boolean {
        if (!enabled(context, scope)) return true
        if (!settings(context).edit().remove(scopeKey).commit()) return false
        retireKey(scope)
        return true
    }
    fun retireKey(scope: String) { runCatching { keys().deleteEntry(alias(scope)) } }
    fun clearSession(context: Context) {
        val scope = settings(context).getString(scopeKey, null) ?: return
        disable(context, scope)
    }

    fun authenticate(activity: Activity, scope: String, enrolling: Boolean, signal: CancellationSignal, result: (Boolean, String?) -> Unit) {
        // Keep API-30 types out of the call path on supported older devices.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !Api30.available(activity)) {
            result(false, unavailable)
            return
        }
        Api30.authenticate(activity, scope, enrolling, signal, result)
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private object Api30 {
        fun available(context: Context): Boolean =
            context.getSystemService(android.hardware.biometrics.BiometricManager::class.java)
                ?.canAuthenticate(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG) ==
                android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS

        // AndroidKeyStore invalidates this authentication key when the enrolled
        // biometric set changes; a saved opt-in never generates its replacement.
        fun authenticate(activity: Activity, scope: String, enrolling: Boolean, signal: CancellationSignal, result: (Boolean, String?) -> Unit) {
            try {
                if (enrolling && !enabled(activity, scope)) {
                    retireKey(scope)
                    KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
                        init(KeyGenParameterSpec.Builder(alias(scope), KeyProperties.PURPOSE_ENCRYPT)
                            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                            .setUserAuthenticationRequired(true)
                            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                            .setInvalidatedByBiometricEnrollment(true).build())
                    }.generateKey()
                }
                val key = keys().getKey(alias(scope), null) as? SecretKey ?: error("Unavailable")
                val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key) }
                android.hardware.biometrics.BiometricPrompt.Builder(activity)
                    .setTitle(if (enrolling) "Enable Schoolday app lock" else "Verify for Schoolday")
                    .setAllowedAuthenticators(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .setNegativeButton("Cancel", activity.mainExecutor) { _, _ -> result(false, "Biometric verification was cancelled.") }
                    .build().authenticate(android.hardware.biometrics.BiometricPrompt.CryptoObject(cipher), signal, activity.mainExecutor,
                    object : android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(authentication: android.hardware.biometrics.BiometricPrompt.AuthenticationResult) {
                            val verified = runCatching { authentication.cryptoObject?.cipher?.doFinal(byteArrayOf(1)) != null }.getOrDefault(false)
                            result(verified, if (verified) null else unavailable)
                        }
                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { result(false, unavailable) }
                    })
            } catch (_: Exception) { result(false, unavailable) }
        }
    }
}
