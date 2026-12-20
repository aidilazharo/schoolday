package com.schoolday.app

/** UI routing only. Provider availability is deliberately not a permission signal. */
internal object NotificationPermissionPolicy {
    enum class Management { RequestOnce, OpenSettings }

    fun management(runtimePermission: Boolean, alreadyGranted: Boolean, requestedBefore: Boolean): Management =
        if (runtimePermission && !alreadyGranted && !requestedBefore) Management.RequestOnce
        else Management.OpenSettings

    fun canRegister(deviceAllows: Boolean, appConfigured: Boolean, serverConfigured: Boolean): Boolean =
        deviceAllows && appConfigured && serverConfigured
}
