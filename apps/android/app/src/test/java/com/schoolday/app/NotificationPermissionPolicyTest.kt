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

    @Test fun refreshCannotPublishAfterAccountChangeDenialOrExplicitDisable() {
        for(current in listOf(false,true)) for(allowed in listOf(false,true)) for(disabled in listOf(false,true))
            assertEquals(current && allowed && !disabled,NotificationPermissionPolicy.mayRefresh(current,allowed,disabled))
    }

    @Test fun cameraIsDescribedAsContextualSystemPickerWithoutBroadPermission() {
        assertTrue(NotificationPermissionPolicy.cameraLabel(true).contains("only when you choose"))
        assertTrue(NotificationPermissionPolicy.cameraLabel(false).contains("photo picker"))
    }

    @Test fun localWithdrawalSuppressesDisplayEvenBeforeServerAcknowledges() {
        assertFalse(NotificationPermissionPolicy.mayPresent(null,null))
        assertFalse(NotificationPermissionPolicy.mayPresent("","previous"))
        assertFalse(NotificationPermissionPolicy.mayPresent("current","current"))
        assertTrue(NotificationPermissionPolicy.mayPresent("current","previous"))
    }
}
