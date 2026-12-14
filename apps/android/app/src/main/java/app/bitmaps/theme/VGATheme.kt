package app.bitmaps.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

data class VGAColors(
    val accent: Color,
    val onAccent: Color,
    val surface: Color,
    val inset: Color,
    val bevelLight: Color,
    val bevelDark: Color,
    val text: Color,
)

@Composable
fun vgaColors(dark: Boolean = isSystemInDarkTheme()): VGAColors =
    if (dark) {
        VGAColors(
            accent = Color(0xFF74C69D),
            onAccent = Color(0xFF0C1F17),
            surface = Color(0xFF0D1410),
            inset = Color(0xFF080D0A),
            bevelLight = Color(0xFF355042),
            bevelDark = Color(0xFF020503),
            text = Color(0xFFD8F3DC),
        )
    } else {
        VGAColors(
            accent = Color(0xFF2D6A4F),
            onAccent = Color(0xFFFFFFFF),
            surface = Color(0xFFD4D0C8),
            inset = Color(0xFFFFFFFF),
            bevelLight = Color(0xFFFFFFFF),
            bevelDark = Color(0xFF404040),
            text = Color(0xFF000000),
        )
    }

fun Modifier.vgaBevel(colors: VGAColors, inset: Boolean = false): Modifier {
    val bg = if (inset) colors.inset else colors.surface
    val topLeft = if (inset) colors.bevelDark else colors.bevelLight
    val bottomRight = if (inset) colors.bevelLight else colors.bevelDark

    return this
        .background(bg)
        .drawBehind {
            val stroke = 2.dp.toPx()
            drawLine(topLeft, Offset(0f, 0f), Offset(size.width, 0f), stroke)
            drawLine(topLeft, Offset(0f, 0f), Offset(0f, size.height), stroke)
            drawLine(bottomRight, Offset(0f, size.height), Offset(size.width, size.height), stroke)
            drawLine(bottomRight, Offset(size.width, 0f), Offset(size.width, size.height), stroke)
        }
}
