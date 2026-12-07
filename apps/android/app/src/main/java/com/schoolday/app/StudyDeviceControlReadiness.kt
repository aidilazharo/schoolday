package com.schoolday.app
import android.app.admin.DevicePolicyManager
import android.content.Context

// Capability probe only; the Play build does not provision device ownership
// or suspend apps. A dedicated managed-device enrollment is required.
internal object StudyDeviceControlReadiness {
    const val enforcementEnabled = false
    fun isManagedDevice(context:Context):Boolean {
        val manager=context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        return manager?.isDeviceOwnerApp(context.packageName)==true
    }
}
