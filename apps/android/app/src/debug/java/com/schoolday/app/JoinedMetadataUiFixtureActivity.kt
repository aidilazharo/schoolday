package com.schoolday.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import java.io.File
import java.util.UUID

/**
 * Only the debug emulator fixture may start this non-exported Activity.
 * Render the actual read-only joined-room screen with fictional, authenticated
 * synthetic grants through the real private Keystore/atomic-file cache.
 * No account, network transport, permissions, or normal cache is accessed.
 */
class JoinedMetadataUiFixtureActivity : ComponentActivity() {
    private lateinit var fixture: JoinedMetadataUiFixture
    private lateinit var folder: File
    private var rows by mutableStateOf(emptyList<JoinedRoomMetadata>())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val alias = "schoolday-fixture-metadata-ui-" + UUID.randomUUID()
        folder = File(cacheDir, alias)
        check(folder.mkdirs())
        fixture = JoinedMetadataUiFixture(DeviceJoinStorage(folder), alias)
        rows = fixture.seed()
        setContent {
            MaterialTheme {
                Surface(Modifier.fillMaxSize().safeDrawingPadding()) {
                    OfflineJoinedRooms(rows, Modifier.fillMaxSize())
                }
            }
        }
    }

    // Called on the main thread by the disposable emulator instrumentation.
    fun seedFixtureGrant() { rows = fixture.seed() }
    fun expireFixtureGrant() { rows = fixture.expire() }
    fun switchFixtureAccount() { rows = fixture.switchAccount() }
    fun revokeFixtureMembership() { rows = fixture.revoke() }
    fun signOutFixture() { rows = fixture.revoke() }

    override fun onPause() {
        if (::fixture.isInitialized) rows = fixture.revoke()
        super.onPause()
    }

    override fun onDestroy() {
        if (::fixture.isInitialized) fixture.revoke()
        if (::folder.isInitialized) check(folder.delete())
        super.onDestroy()
    }
}
