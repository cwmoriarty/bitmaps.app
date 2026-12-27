package app.bitmaps.navigation

import android.content.Context
import android.speech.tts.TextToSpeech
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.bitmaps.model.RouteManeuver
import app.bitmaps.model.RouteResult
import java.util.Locale
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

class NavigationController(context: Context) {
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    var voiceEnabled: Boolean = true
    var activeRoute: RouteResult? by mutableStateOf(null)
        private set
    var activeStepIndex: Int by mutableIntStateOf(0)
        private set

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.US
                ttsReady = true
            }
        }
    }

    fun start(route: RouteResult) {
        activeRoute = route
        activeStepIndex = 0
        route.maneuvers.firstOrNull()?.let { speak(it.instruction) }
    }

    fun stop() {
        activeRoute = null
        activeStepIndex = 0
        tts?.stop()
    }

    fun currentManeuver(): RouteManeuver? =
        activeRoute?.maneuvers?.getOrNull(activeStepIndex)

    fun onLocationUpdate(lat: Double, lng: Double): Int {
        val route = activeRoute ?: return activeStepIndex
        val nextIdx = activeStepIndex + 1
        val next = route.maneuvers.getOrNull(nextIdx) ?: return activeStepIndex
        if (haversineMeters(lat, lng, next.lat, next.lng) < 35.0) {
            activeStepIndex = nextIdx
            speak(next.instruction)
        }
        return activeStepIndex
    }

    fun speak(text: String) {
        if (voiceEnabled && ttsReady) {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "bitmaps-nav")
        }
    }

    fun shutdown() {
        tts?.stop()
        tts?.shutdown()
    }

    private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return 2 * r * atan2(sqrt(a), sqrt(1 - a))
    }
}
