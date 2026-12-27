package app.bitmaps.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import app.bitmaps.model.Place
import app.bitmaps.model.RouteResult
import app.bitmaps.model.TravelMode
import app.bitmaps.navigation.NavigationController
import app.bitmaps.network.BitmapsApiClient
import app.bitmaps.theme.VGATheme
import app.bitmaps.theme.vgaInset
import app.bitmaps.theme.vgaWindow
import kotlinx.coroutines.launch
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import java.util.Locale

private const val OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty"

@Composable
fun BitmapsScreen(
    api: BitmapsApiClient,
    navController: NavigationController
) {
    val palette = VGATheme.palette()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val isTablet = LocalConfiguration.current.screenWidthDp >= 720

    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Place>>(emptyList()) }
    var selectedPlace by remember { mutableStateOf<Place?>(null) }
    var activeRoute by remember { mutableStateOf<RouteResult?>(null) }
    var travelMode by remember { mutableStateOf(TravelMode.DRIVING) }
    var userLatLng by remember { mutableStateOf(LatLng(42.3601, -71.0589)) }
    var cameraCenterLatLng by remember { mutableStateOf(LatLng(42.3601, -71.0589)) }
    var mapError by remember { mutableStateOf<String?>(null) }
    var mapInstance by remember { mutableStateOf<MapLibreMap?>(null) }

    val mapView = remember(context) {
        MapLibre.getInstance(context)
        MapView(context).apply { onCreate(null) }
    }

    DisposableEffect(lifecycleOwner, mapView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            mapView.onDestroy()
        }
    }

    LaunchedEffect(Unit) {
        api.fetchIpGeolocation()?.let { (lat, lng) ->
            val pos = LatLng(lat, lng)
            userLatLng = pos
            cameraCenterLatLng = pos
        }
    }

    LaunchedEffect(mapInstance, cameraCenterLatLng) {
        mapInstance?.animateCamera(CameraUpdateFactory.newLatLngZoom(cameraCenterLatLng, 13.0))
    }

    val mono = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp, color = palette.text)

    val mapBox: @Composable (Modifier) -> Unit = { mod ->
        Box(modifier = mod) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = {
                    mapView.apply {
                        getMapAsync { map ->
                            mapInstance = map
                            map.setStyle(OPENFREEMAP_STYLE)
                            map.cameraPosition = CameraPosition.Builder()
                                .target(cameraCenterLatLng)
                                .zoom(12.0)
                                .build()
                        }
                    }
                }
            )
            // Compact VGA status bar
            Row(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .height(26.dp)
                    .vgaWindow(palette)
                    .padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("BITMAPS.APP // VGA-VEC", style = mono.copy(fontSize = 11.sp))
                Text("© OpenStreetMap · OpenMapTiles", style = mono.copy(fontSize = 11.sp))
            }
        }
    }

    val searchAndPanels: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (activeRoute != null) {
                val maneuver = navController.currentManeuver()
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(palette.accent)
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            maneuver?.instruction ?: "FOLLOW ROUTE",
                            style = mono.copy(color = palette.onAccent, fontWeight = FontWeight.Bold)
                        )
                        Text(
                            "${((activeRoute?.distanceMeters ?: 0.0) / 1000.0).let { String.format("%.1f km", it) }}",
                            style = mono.copy(color = palette.onAccent, fontSize = 11.sp)
                        )
                    }
                    Box(
                        modifier = Modifier
                            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                            .vgaWindow(palette)
                            .clickable {
                                navController.stop()
                                activeRoute = null
                            }
                            .padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("END", style = mono.copy(fontWeight = FontWeight.Bold))
                    }
                }
            }

            // 48dp touch-ergonomic beveled search bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .vgaWindow(palette)
                    .padding(4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .vgaInset(palette)
                        .padding(horizontal = 8.dp),
                    contentAlignment = Alignment.CenterStart
                ) {
                    if (query.isEmpty()) {
                        Text("SEARCH PLACES...", style = mono.copy(color = palette.textMuted))
                    }
                    BasicTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        textStyle = mono,
                        cursorBrush = SolidColor(palette.accent),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .background(palette.accent)
                        .clickable {
                            val trimmed = query.trim()
                            if (trimmed.isEmpty()) return@clickable
                            mapError = null
                            scope.launch {
                                runCatching {
                                    api.searchPlaces(trimmed, cameraCenterLatLng.latitude, cameraCenterLatLng.longitude)
                                }.onSuccess { found ->
                                    results = found
                                    if (found.isEmpty()) mapError = "No places found."
                                }.onFailure {
                                    mapError = "Search unavailable."
                                }
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text("GO", style = mono.copy(color = palette.onAccent, fontWeight = FontWeight.Bold))
                }
            }

            mapError?.let { errText ->
                Text(
                    errText,
                    style = mono.copy(fontSize = 12.sp),
                    modifier = Modifier.fillMaxWidth().vgaWindow(palette).padding(8.dp)
                )
            }

            if (results.isNotEmpty()) {
                Column(modifier = Modifier.fillMaxWidth().vgaWindow(palette)) {
                    results.forEach { place ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 48.dp)
                                .clickable {
                                    selectedPlace = place
                                    cameraCenterLatLng = LatLng(place.lat, place.lng)
                                    results = emptyList()
                                    mapError = null
                                }
                                .padding(horizontal = 10.dp, vertical = 8.dp)
                        ) {
                            Text(place.name, style = mono.copy(fontWeight = FontWeight.Bold))
                            if (place.subtitle.isNotBlank()) {
                                Text(place.subtitle, style = mono.copy(color = palette.textMuted, fontSize = 11.sp))
                            }
                        }
                    }
                }
            }

            selectedPlace?.let { place ->
                Column(modifier = Modifier.fillMaxWidth().vgaWindow(palette)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().background(palette.accent).padding(8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(place.name.uppercase(), style = mono.copy(color = palette.onAccent, fontWeight = FontWeight.Bold))
                        Text(
                            "X",
                            style = mono.copy(color = palette.onAccent, fontWeight = FontWeight.Bold),
                            modifier = Modifier.clickable { selectedPlace = null }.padding(horizontal = 8.dp)
                        )
                    }
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(String.format(Locale.US, "%.5f, %.5f", place.lat, place.lng), style = mono.copy(color = palette.textMuted))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                            TravelMode.entries.forEach { mode ->
                                val active = travelMode == mode
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(48.dp)
                                        .background(if (active) palette.accent else palette.surface)
                                        .clickable { travelMode = mode },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        mode.label,
                                        style = mono.copy(
                                            color = if (active) palette.onAccent else palette.text,
                                            fontWeight = FontWeight.Bold
                                        )
                                    )
                                }
                            }
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .background(palette.accent)
                                .clickable {
                                    mapError = null
                                    scope.launch {
                                        runCatching {
                                            val origin = Place("origin", "Current Location", "", userLatLng.latitude, userLatLng.longitude)
                                            api.fetchRoute(origin, place, travelMode)
                                        }.onSuccess { r ->
                                            if (r != null) {
                                                activeRoute = r
                                                navController.start(r)
                                            } else {
                                                mapError = "Route unavailable."
                                            }
                                        }.onFailure {
                                            mapError = "Routing failed."
                                        }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Text("START NAV", style = mono.copy(color = palette.onAccent, fontWeight = FontWeight.Bold))
                        }
                    }
                }
            }
        }
    }

    if (isTablet) {
        Row(modifier = Modifier.fillMaxSize().statusBarsPadding()) {
            Box(modifier = Modifier.width(360.dp).fillMaxHeight().vgaWindow(palette).padding(10.dp)) {
                searchAndPanels()
            }
            mapBox(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Box(modifier = Modifier.fillMaxSize()) {
            mapBox(Modifier.fillMaxSize())
            Box(modifier = Modifier.fillMaxWidth().statusBarsPadding().padding(10.dp).padding(bottom = 32.dp)) {
                searchAndPanels()
            }
        }
    }
}
