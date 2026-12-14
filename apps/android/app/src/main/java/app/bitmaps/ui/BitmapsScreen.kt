package app.bitmaps.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import app.bitmaps.theme.VGAColors
import app.bitmaps.theme.vgaBevel
import app.bitmaps.theme.vgaColors
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapView

@Composable
fun BitmapsScreen() {
    val colors = vgaColors()
    val isTablet = LocalConfiguration.current.screenWidthDp >= 720
    var query by remember { mutableStateOf("") }

    if (isTablet) {
        Row(modifier = Modifier.fillMaxSize()) {
            WorkstationSidebar(
                colors = colors,
                query = query,
                onQueryChange = { query = it },
                modifier = Modifier
                    .width(340.dp)
                    .fillMaxHeight()
                    .vgaBevel(colors),
            )
            MapStage(colors = colors, modifier = Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Box(modifier = Modifier.fillMaxSize()) {
            MapStage(colors = colors, modifier = Modifier.fillMaxSize())
            SearchBarOverlay(
                colors = colors,
                query = query,
                onQueryChange = { query = it },
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(10.dp)
                    .fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun MapStage(colors: VGAColors, modifier: Modifier = Modifier) {
    Box(modifier = modifier) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { context ->
                MapLibre.getInstance(context)
                MapView(context).apply {
                    getMapAsync { map ->
                        map.setStyle("https://tiles.openfreemap.org/styles/liberty")
                        map.cameraPosition = CameraPosition.Builder()
                            .target(LatLng(40.7128, -74.0060))
                            .zoom(12.0)
                            .build()
                    }
                }
            },
        )
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(26.dp)
                .vgaBevel(colors)
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "BITMAPS.APP // VGA-VEC",
                color = colors.text,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
            )
            Text(
                text = "© OpenStreetMap contributors",
                color = colors.text,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
            )
        }
    }
}

@Composable
private fun WorkstationSidebar(
    colors: VGAColors,
    query: String,
    onQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.accent)
                .padding(8.dp),
        ) {
            Text(
                text = "BITMAPS.APP // VGA-VEC",
                color = colors.onAccent,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
            )
        }
        SearchBarOverlay(colors = colors, query = query, onQueryChange = onQueryChange)
    }
}

@Composable
private fun SearchBarOverlay(
    colors: VGAColors,
    query: String,
    onQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .vgaBevel(colors)
            .padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BasicTextField(
            value = query,
            onValueChange = onQueryChange,
            singleLine = true,
            textStyle = TextStyle(
                color = colors.text,
                fontFamily = FontFamily.Monospace,
                fontSize = 13.sp,
            ),
            modifier = Modifier
                .weight(1f)
                .height(36.dp)
                .vgaBevel(colors, inset = true)
                .padding(horizontal = 8.dp, vertical = 8.dp),
            decorationBox = { inner ->
                if (query.isEmpty()) {
                    Text(
                        text = "SEARCH PLACES...",
                        color = colors.text.copy(alpha = 0.5f),
                        fontFamily = FontFamily.Monospace,
                        fontSize = 13.sp,
                    )
                }
                inner()
            },
        )
    }
}
