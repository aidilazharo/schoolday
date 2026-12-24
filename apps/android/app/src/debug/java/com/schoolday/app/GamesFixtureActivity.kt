package com.schoolday.app

import android.os.Bundle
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
            Column {
                GamesMenu(staged) { Text("Legacy games") }
            }
        }
    }
}
