package com.schoolday.app

/** UI routing only. Provider availability is deliberately not a permission signal. */
internal object NotificationPermissionPolicy {
    enum class Management { RequestOnce, OpenSettings }

    fun management(runtimePermission: Boolean, alreadyGranted: Boolean, requestedBefore: Boolean): Management =
        if (runtimePermission && !alreadyGranted && !requestedBefore) Management.RequestOnce
        else Management.OpenSettings

    fun mayRefresh(currentSession:Boolean,deviceAllows:Boolean,disabled:Boolean):Boolean =
        currentSession && deviceAllows && !disabled

    fun mayPresent(sessionKey:String?,disabledKey:String?):Boolean =
        !sessionKey.isNullOrEmpty() && sessionKey!=disabledKey

    fun cameraLabel(hardwareReported:Boolean):String =
        if(hardwareReported) "Camera: system camera opens only when you choose it."
        else "Camera: no built-in camera reported; use the photo picker instead."

    fun canRegister(deviceAllows: Boolean, appConfigured: Boolean, serverConfigured: Boolean): Boolean =
        deviceAllows && appConfigured && serverConfigured
}
