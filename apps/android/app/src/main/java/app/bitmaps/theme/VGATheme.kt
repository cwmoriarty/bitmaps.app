package app.bitmaps.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

data class VgaPalette(
    val accent: Color,
    val accentHover: Color,
    val onAccent: Color,
    val surface: Color,
    val surfaceMuted: Color,
    val bevelLight: Color,
    val bevelDark: Color,
    val text: Color,
    val textMuted: Color
)

object VGATheme {
    // cwmoriarty ecosystem milkweed.app green palette
    val Light = VgaPalette(
        accent = Color(0xFF2D6A4F),
        accentHover = Color(0xFF23533D),
        onAccent = Color(0xFFFFFFFF),
        surface = Color(0xFFE6E4DC),
        surfaceMuted = Color(0xFFFFFFFF),
        bevelLight = Color(0xFFFFFFFF),
        bevelDark = Color(0xFF404040),
        text = Color(0xFF141A16),
        textMuted = Color(0xFF4A5750)
    )

    val Dark = VgaPalette(
        accent = Color(0xFF74C69D),
        accentHover = Color(0xFF8FD4B2),
        onAccent = Color(0xFF0C1F17),
        surface = Color(0xFF101914),
        surfaceMuted = Color(0xFF070C09),
        bevelLight = Color(0xFF355042),
        bevelDark = Color(0xFF020503),
        text = Color(0xFFEAF5EE),
        textMuted = Color(0xFF95B8A4)
    )

    @Composable
    fun palette(): VgaPalette = if (isSystemInDarkTheme()) Dark else Light
}

/** 0dp corner classic 2dp 3D outset bevel border matching bitmaps.app desktop chrome. */
fun Modifier.vgaWindow(p: VgaPalette): Modifier = this
    .background(p.surface)
    .drawBehind {
        val stroke = 2.dp.toPx()
        // Top & left light highlight
        drawLine(p.bevelLight, Offset(0f, stroke / 2f), Offset(size.width, stroke / 2f), stroke)
        drawLine(p.bevelLight, Offset(stroke / 2f, 0f), Offset(stroke / 2f, size.height), stroke)
        // Bottom & right dark shadow
        drawLine(p.bevelDark, Offset(0f, size.height - stroke / 2f), Offset(size.width, size.height - stroke / 2f), stroke)
        drawLine(p.bevelDark, Offset(size.width - stroke / 2f, 0f), Offset(size.width - stroke / 2f, size.height), stroke)
    }

fun Modifier.vgaInset(p: VgaPalette): Modifier = this
    .background(p.surfaceMuted)
    .drawBehind {
        val stroke = 2.dp.toPx()
        drawLine(p.bevelDark, Offset(0f, stroke / 2f), Offset(size.width, stroke / 2f), stroke)
        drawLine(p.bevelDark, Offset(stroke / 2f, 0f), Offset(stroke / 2f, size.height), stroke)
        drawLine(p.bevelLight, Offset(0f, size.height - stroke / 2f), Offset(size.width, size.height - stroke / 2f), stroke)
        drawLine(p.bevelLight, Offset(size.width - stroke / 2f, 0f), Offset(size.width - stroke / 2f, size.height), stroke)
    }
