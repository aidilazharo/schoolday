package com.schoolday.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.assertTrue
import org.junit.Test

class SchooldayThemeTest {
    private fun contrast(a: Color, b: Color): Float {
        val x = a.luminance()
        val y = b.luminance()
        return (maxOf(x, y) + .05f) / (minOf(x, y) + .05f)
    }

    @Test fun fallbackPaletteKeepsTextReadableInBothAppearances() {
        for (dark in listOf(false, true)) {
            val c = schooldayFallbackColors(dark)
            val pairs = listOf(
                c.primary to c.onPrimary, c.primaryContainer to c.onPrimaryContainer,
                c.secondary to c.onSecondary, c.secondaryContainer to c.onSecondaryContainer,
                c.tertiary to c.onTertiary, c.tertiaryContainer to c.onTertiaryContainer,
                c.background to c.onBackground, c.surface to c.onSurface,
                c.surfaceVariant to c.onSurfaceVariant, c.surfaceContainer to c.onSurface,
                c.surfaceContainerHigh to c.onSurface, c.surfaceContainerHighest to c.onSurface,
                c.error to c.onError, c.errorContainer to c.onErrorContainer
            )
            for ((background, foreground) in pairs) {
                assertTrue("Insufficient contrast in dark=$dark: $background / $foreground",
                    contrast(background, foreground) >= 4.5f)
            }
        }
    }
}
