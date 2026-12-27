package app.bitmaps.network

import app.bitmaps.model.Place
import app.bitmaps.model.RouteManeuver
import app.bitmaps.model.RouteResult
import app.bitmaps.model.TravelMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit

class BitmapsApiClient(
    private val proxyBaseUrl: String = "https://api.bitmaps.app"
) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    suspend fun fetchIpGeolocation(): Pair<Double, Double>? = withContext(Dispatchers.IO) {
        val req = Request.Builder().url("$proxyBaseUrl/api/ip-geo").build()
        runCatching {
            http.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use null
                val json = JSONObject(res.body?.string() ?: return@use null)
                json.getDouble("lat") to json.getDouble("lng")
            }
        }.getOrNull()
    }

    suspend fun searchPlaces(query: String, biasLat: Double? = null, biasLng: Double? = null): List<Place> =
        withContext(Dispatchers.IO) {
            val urlBuilder = "$proxyBaseUrl/api/geocode".toHttpUrl().newBuilder()
                .addQueryParameter("q", query.trim())
                .addQueryParameter("limit", "6")
            if (biasLat != null && biasLng != null) {
                urlBuilder.addQueryParameter("lat", String.format(Locale.US, "%.4f", biasLat))
                urlBuilder.addQueryParameter("lon", String.format(Locale.US, "%.4f", biasLng))
            }
            val req = Request.Builder().url(urlBuilder.build()).build()
            runCatching {
                http.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use emptyList()
                    val features = JSONObject(res.body?.string() ?: "{}").optJSONArray("features") ?: return@use emptyList()
                    buildList {
                        for (i in 0 until features.length()) {
                            val f = features.getJSONObject(i)
                            val coords = f.getJSONObject("geometry").getJSONArray("coordinates")
                            val lng = coords.getDouble(0)
                            val lat = coords.getDouble(1)
                            val p = f.getJSONObject("properties")
                            val name = p.optString("name").ifBlank { p.optString("street").ifBlank { p.optString("city", "$lat, $lng") } }
                            val sub = listOf(p.optString("city"), p.optString("state"), p.optString("country"))
                                .filter { it.isNotBlank() }
                                .joinToString(", ")
                            add(Place(id = "osm-${p.optLong("osm_id", i.toLong())}", name = name, subtitle = sub, lat = lat, lng = lng))
                        }
                    }
                }
            }.getOrDefault(emptyList())
        }

    suspend fun fetchRoute(origin: Place, destination: Place, mode: TravelMode): RouteResult? =
        withContext(Dispatchers.IO) {
            val coords = "${origin.lng},${origin.lat};${destination.lng},${destination.lat}"
            val url = "$proxyBaseUrl/api/route".toHttpUrl().newBuilder()
                .addQueryParameter("profile", mode.osrmProfile)
                .addQueryParameter("coords", coords)
                .build()
            val req = Request.Builder().url(url).build()
            runCatching {
                http.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    val routes = JSONObject(res.body?.string() ?: "{}").optJSONArray("routes") ?: return@use null
                    if (routes.length() == 0) return@use null
                    val r = routes.getJSONObject(0)
                    val geom = r.getJSONObject("geometry").getJSONArray("coordinates")
                    val polyline = buildList {
                        for (i in 0 until geom.length()) {
                            val pt = geom.getJSONArray(i)
                            add(pt.getDouble(1) to pt.getDouble(0))
                        }
                    }
                    val maneuvers = buildList {
                        val legs = r.getJSONArray("legs")
                        for (l in 0 until legs.length()) {
                            val steps = legs.getJSONObject(l).getJSONArray("steps")
                            for (s in 0 until steps.length()) {
                                val step = steps.getJSONObject(s)
                                val m = step.getJSONObject("maneuver")
                                val loc = m.getJSONArray("location")
                                val street = step.optString("name")
                                val instr = if (street.isBlank()) m.optString("type").uppercase(Locale.US)
                                else "${m.optString("type").uppercase(Locale.US)} ON $street"
                                add(
                                    RouteManeuver(
                                        instruction = instr,
                                        distanceMeters = step.optDouble("distance", 0.0),
                                        lat = loc.getDouble(1),
                                        lng = loc.getDouble(0)
                                    )
                                )
                            }
                        }
                    }
                    RouteResult(
                        mode = mode,
                        distanceMeters = r.optDouble("distance", 0.0),
                        durationSeconds = r.optDouble("duration", 0.0),
                        coordinates = polyline,
                        maneuvers = maneuvers
                    )
                }
            }.getOrNull()
        }
}
