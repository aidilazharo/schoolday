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
    @Volatile private var rendered = ""
    fun renderedActor(): String = rendered
    private var actor by mutableStateOf("student")
    private val endpoint = SyntheticWorldEndpoint()
    fun switchTo(value: String) { actor = value }
    fun lastAction(): String = endpoint.lastAction
    fun launches(): Int = endpoint.launches
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val staged = intent.getBooleanExtra("staged", false)
        setContent {
            val session = remember(actor) { LiveSession(actor, actor, "Local", "local@example.invalid") }
            SideEffect { rendered = session.token }
            var category by remember { mutableStateOf<String?>(null) }
            var page by remember { mutableStateOf("Chats") }
            Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                CompositionLocalProvider(LocalWorldEndpoint provides endpoint) {
                SignedInShell(session, page, "Connect", category, false, false,
                    onCategory = { category = it },
                    onDestination = { _, destination -> page = destination; category = null },
                    isCurrent = { actor == session.token },
                    staged = staged,
                    legacy = { Text("Legacy games", Modifier.weight(1f)) }
                ) { Text("Chats", Modifier.weight(1f)) }
                }
            }
        }
    }
}
