package com.schoolday.app

import android.os.Bundle
import androidx.compose.runtime.*
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text

/** Exercise the real Games launcher without contacts, credentials or live matches. */
class GamesFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val staged = intent.getBooleanExtra("staged", false)
        setContent {
            val session = remember { LiveSession("offline", "fixture", "Local", "local@example.invalid") }
            var category by remember { mutableStateOf<String?>("Connect") }
            var page by remember { mutableStateOf("Chats") }
            SignedInSubmenu(session, category, false, { category = it }) { _, destination ->
                page = destination
                category = null
            }
            if (page == "Games") Column {
                GamesMenu(staged) { Text("Legacy games") }
            }
        }
    }
}
