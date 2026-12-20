package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class NotificationPermissionPolicyTest {
    @Test fun requestsOnlyTheFirstEligibleRuntimePermission() {
        val manage=NotificationPermissionPolicy::management
        val settings=NotificationPermissionPolicy.Management.OpenSettings
        assertEquals(NotificationPermissionPolicy.Management.RequestOnce,manage(true,false,false))
        assertEquals(settings,manage(true,false,true))
        assertEquals(settings,manage(true,true,false))
        assertEquals(settings,manage(false,false,false))
    }

    @Test fun registrationRequiresDeviceConsentAndBothProviderChecks() {
        for (allowed in listOf(false,true)) for (local in listOf(false,true)) for (server in listOf(false,true)) {
            assertEquals(allowed && local && server,NotificationPermissionPolicy.canRegister(allowed,local,server))
        }
    }
}
