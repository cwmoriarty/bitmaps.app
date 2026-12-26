package app.bitmaps.model

enum class TravelMode(val osrmProfile: String, val label: String) {
    DRIVING("driving", "DRIVE"),
    CYCLING("cycling", "CYCLE"),
    WALKING("foot", "WALK")
}

enum class SavedPlaceTag { HOME, WORK, FAVORITE, PIN }

data class Place(
    val id: String,
    val name: String,
    val subtitle: String,
    val lat: Double,
    val lng: Double
)

data class RouteManeuver(
    val instruction: String,
    val distanceMeters: Double,
    val lat: Double,
    val lng: Double
)

data class RouteResult(
    val mode: TravelMode,
    val distanceMeters: Double,
    val durationSeconds: Double,
    val coordinates: List<Pair<Double, Double>>,
    val maneuvers: List<RouteManeuver>
)
