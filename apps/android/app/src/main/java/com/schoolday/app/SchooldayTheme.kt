package com.schoolday.app

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext

// The app icon and wordmark stay monochrome. Material You supplies interaction
// colors on Android 12+, while older devices use the Schoolday neutral palette.
internal fun schooldayFallbackColors(dark: Boolean) = if (dark) darkColorScheme(
    primary = Color(0xFFE5E5E5), onPrimary = Color(0xFF202020),
    primaryContainer = Color(0xFF404040), onPrimaryContainer = Color(0xFFF5F5F5),
    secondary = Color(0xFFD0D0D0), onSecondary = Color(0xFF303030),
    secondaryContainer = Color(0xFF454545), onSecondaryContainer = Color(0xFFF5F5F5),
    tertiary = Color(0xFFB8D9BD), onTertiary = Color(0xFF183C22),
    tertiaryContainer = Color(0xFF2E5036), onTertiaryContainer = Color(0xFFDDF5DF),
    background = Color(0xFF121212), onBackground = Color(0xFFF5F5F5),
    surface = Color(0xFF121212), onSurface = Color(0xFFF5F5F5),
    surfaceVariant = Color(0xFF414141), onSurfaceVariant = Color(0xFFD5D5D5),
    surfaceDim = Color(0xFF121212), surfaceBright = Color(0xFF383838),
    surfaceContainerLowest = Color(0xFF0D0D0D), surfaceContainerLow = Color(0xFF1A1A1A),
    surfaceContainer = Color(0xFF202020), surfaceContainerHigh = Color(0xFF2B2B2B),
    surfaceContainerHighest = Color(0xFF363636), outline = Color(0xFFA0A0A0),
    outlineVariant = Color(0xFF555555), inverseSurface = Color(0xFFE5E5E5),
    inverseOnSurface = Color(0xFF242424), inversePrimary = Color(0xFF333333),
    surfaceTint = Color(0xFFE5E5E5)
) else lightColorScheme(
    primary = Color(0xFF171717), onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E4E4), onPrimaryContainer = Color(0xFF171717),
    secondary = Color(0xFF505050), onSecondary = Color.White,
    secondaryContainer = Color(0xFFEAEAEA), onSecondaryContainer = Color(0xFF202020),
    tertiary = Color(0xFF386343), onTertiary = Color.White,
    tertiaryContainer = Color(0xFFDCEFE0), onTertiaryContainer = Color(0xFF16381E),
    background = Color.White, onBackground = Color(0xFF171717),
    surface = Color.White, onSurface = Color(0xFF171717),
    surfaceVariant = Color(0xFFF1F1F1), onSurfaceVariant = Color(0xFF484848),
    surfaceDim = Color(0xFFDEDEDE), surfaceBright = Color.White,
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFFAFAFA),
    surfaceContainer = Color(0xFFF7F7F7), surfaceContainerHigh = Color(0xFFF3F3F3),
    surfaceContainerHighest = Color(0xFFECECEC), outline = Color(0xFF777777),
    outlineVariant = Color(0xFFCCCCCC), inverseSurface = Color(0xFF303030),
    inverseOnSurface = Color(0xFFF5F5F5), inversePrimary = Color(0xFFE5E5E5),
    surfaceTint = Color(0xFF171717)
)

@Composable
internal fun SchooldayTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val context = LocalContext.current
    // Read configuration so wallpaper/theme configuration changes invalidate the palette.
    LocalConfiguration.current
    val colors = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    } else schooldayFallbackColors(dark)
    MaterialTheme(colorScheme = colors, content = content)
}
