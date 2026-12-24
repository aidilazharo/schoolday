package com.schoolday.app

import android.os.Bundle
import androidx.compose.runtime.*
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.material3.Text

/** Exercise the real Games launcher without contacts, credentials or live matches. */
class GamesFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val staged = intent.getBooleanExtra("staged", false)
        setContent {
            val session = remember { LiveSession("offline", "fixture", "Local", "local@example.invalid") }
            var category by remember { mutableStateOf<String?>(null) }
            var page by remember { mutableStateOf("Chats") }
            Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                SignedInShell(session, page, "Connect", category, false, false,
                    onCategory = { category = it },
                    onDestination = { _, destination -> page = destination; category = null },
                    staged = staged,
                    legacy = { Text("Legacy games", Modifier.weight(1f)) }
                ) { Text("Chats", Modifier.weight(1f)) }
            }
        }
    }
}
