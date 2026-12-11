package com.opencartrack.telemetry.debug

import android.content.Context
import android.util.Log
import com.opencartrack.telemetry.data.db.AppDatabase
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity
import com.opencartrack.telemetry.data.db.entity.TripEntity
import com.opencartrack.telemetry.domain.GeoMath
import com.opencartrack.telemetry.domain.RoomTollHistoryRepository
import com.opencartrack.telemetry.domain.TollFareCalculator
import com.opencartrack.telemetry.domain.TollPlaza
import com.opencartrack.telemetry.worker.SyncWorker
import kotlin.random.Random

/**
 * DEBUG ONLY. Writes two simulated Odisha trips straight into the Room vault, runs them
 * through the real TollFareCalculator, and queues SyncWorker to upload them.
 *
 * Trip A: a random city chain that passes Pipili Toll Plaza (NH-316), with one harsh
 *         brake and a BT_DISABLED_MID_TRIP audit flag.
 * Trip B: the same chain reversed, starting ~3 h after A, so it crosses Pipili again
 *         inside 24 h and gets the return fare (return_fee - single_fee).
 */
object MockTripSimulator {
    private const val TAG = "TelemetryService"

    private data class City(val name: String, val lat: Double, val lng: Double)

    // Same coordinates as web-dashboard/scripts/odisha_fixtures.json.
    private val cities = listOf(
        City("Boudh", 20.8364, 84.3243),
        City("Cuttack", 20.4625, 85.8830),
        City("Sambalpur", 21.4669, 83.9812),
        City("Burla", 21.5034, 83.8686),
        City("Jharsuguda", 21.8554, 84.0062),
        City("Bolangir", 20.7011, 83.4846),
        City("Bhubaneswar", 20.2961, 85.8245),
        City("Puri", 19.8135, 85.8312),
        City("Sonepur", 20.8333, 83.9167),
    )

    private val pipili = TollPlaza(
        plazaId = "OD_NH316_PIPILI",
        name = "Pipili Toll Plaza",
        highway = "NH-316",
        state = "Odisha",
        lat = 20.1365,
        lng = 85.839,
        radiusMeters = 150,
        singleFee = 55.0,
        returnFee = 85.0,
    )

    private data class Waypoint(val lat: Double, val lng: Double, val city: String?, val toll: Boolean = false)

    suspend fun run(context: Context) {
        val db = AppDatabase.getInstance(context)
        db.tollCrossingDao().deleteSimulated()
        val calculator = TollFareCalculator(RoomTollHistoryRepository(db.tollCrossingDao()))
        val now = System.currentTimeMillis()

        val chain = buildChain()
        val tripAStart = now - 4 * HOUR_MS
        val tripBStart = now - 1 * HOUR_MS

        val a = simulateTrip(
            id = "debug-sim-${now}-A",
            waypoints = chain,
            startMs = tripAStart,
            injectHarshBrake = true,
            triggerSource = "AUTO_BT",
            auditFlags = "BT_DISABLED_MID_TRIP",
            calculator = calculator,
            db = db,
        )
        val b = simulateTrip(
            id = "debug-sim-${now}-B",
            waypoints = chain.reversed(),
            startMs = tripBStart,
            injectHarshBrake = false,
            triggerSource = "AUTO_BT",
            auditFlags = "NONE",
            calculator = calculator,
            db = db,
        )

        Log.i(TAG, "MockTrip A: ${"%.1f".format(a.distanceKm)} km, toll ₹${a.tollInr} (${a.tollNote})")
        Log.i(TAG, "MockTrip B: ${"%.1f".format(b.distanceKm)} km, toll ₹${b.tollInr} (${b.tollNote})")
        SyncWorker.enqueueImmediate(context)
        Log.i(TAG, "MockTrip queued SyncWorker for upload")
    }

    private data class RunSummary(val distanceKm: Double, val tollInr: Double, val tollNote: String)

    /** Random city chain: a random city, Bhubaneswar -> [Pipili toll] -> Puri, then another random city. */
    private fun buildChain(): List<Waypoint> {
        val others = cities.filter { it.name != "Bhubaneswar" && it.name != "Puri" }
        val first = others.random(Random(System.nanoTime()))
        val last = others.filter { it.name != first.name }.random(Random(System.nanoTime()))
        val bhubaneswar = cities.first { it.name == "Bhubaneswar" }
        val puri = cities.first { it.name == "Puri" }
        return listOf(
            Waypoint(first.lat, first.lng, first.name),
            Waypoint(bhubaneswar.lat, bhubaneswar.lng, bhubaneswar.name),
            Waypoint(pipili.lat, pipili.lng, null, toll = true),
            Waypoint(puri.lat, puri.lng, puri.name),
            Waypoint(last.lat, last.lng, last.name),
        )
    }

    private suspend fun simulateTrip(
        id: String,
        waypoints: List<Waypoint>,
        startMs: Long,
        injectHarshBrake: Boolean,
        triggerSource: String,
        auditFlags: String,
        calculator: TollFareCalculator,
        db: AppDatabase,
    ): RunSummary {
        val random = Random(id.hashCode())
        val points = mutableListOf<LocationPointEntity>()
        var t = startMs
        var distanceKm = 0.0
        var maxSpeed = 0.0
        var speedSum = 0.0
        var speedCount = 0
        var tollInr = 0.0
        var tollNote = "no toll"
        val harshIndex = if (injectHarshBrake) 40 else -1

        for (leg in 0 until waypoints.size - 1) {
            val from = waypoints[leg]
            val to = waypoints[leg + 1]
            val legKm = GeoMath.haversineKm(from.lat, from.lng, to.lat, to.lng)
            val steps = (legKm / 0.5).toInt().coerceAtLeast(1) // one point per ~500 m
            for (s in 0..steps) {
                if (leg > 0 && s == 0) continue // avoid duplicating the shared waypoint
                val f = s.toDouble() / steps
                val lat = from.lat + (to.lat - from.lat) * f
                val lng = from.lng + (to.lng - from.lng) * f
                val speed = 40.0 + random.nextDouble() * 50.0 // 40–90 km/h
                val isHarsh = points.size == harshIndex
                points += LocationPointEntity(
                    pointId = "$id-p${points.size.toString().padStart(4, '0')}",
                    tripId = id,
                    timestamp = GeoMath.nowIsoUtc(t),
                    lat = lat,
                    lng = lng,
                    speedKmph = if (isHarsh) 8.0 else speed,
                    bearing = 0.0,
                    isHarshEvent = isHarsh,
                    harshType = if (isHarsh) "HARSH_BRAKING" else null,
                    villageName = nearestCityName(lat, lng),
                )
                speedSum += speed
                speedCount++
                maxSpeed = maxOf(maxSpeed, speed)
                if (points.size > 1) {
                    val prev = points[points.size - 2]
                    val stepKm = GeoMath.haversineKm(prev.lat, prev.lng, lat, lng)
                    distanceKm += stepKm
                    t += ((stepKm / speed) * HOUR_MS).toLong().coerceAtLeast(1_000L)
                }
            }
            if (to.toll) {
                // Cross the plaza at this point in time, through the app's real fare logic.
                val decision = calculator.evaluateAndRecordCrossing(
                    plaza = pipili,
                    tripId = id,
                    nowEpochMs = t,
                )
                if (decision != null) {
                    tollInr += decision.appliedFeeInr
                    tollNote = if (decision.isReturnDiscount) "24h return fare" else "single fare"
                }
            }
        }

        db.locationPointDao().let { dao -> points.forEach { dao.insert(it) } }
        db.tripDao().upsert(
            TripEntity(
                tripId = id,
                date = GeoMath.nowIsoUtc(startMs).substring(0, 10),
                startTime = GeoMath.nowIsoUtc(startMs),
                endTime = GeoMath.nowIsoUtc(t),
                startVillage = waypoints.first().city ?: "Unknown",
                endVillage = waypoints.last().city ?: "Unknown",
                distanceKm = (distanceKm * 100).toLong() / 100.0,
                durationMin = ((t - startMs) / 60_000L).toInt(),
                idleMin = 0,
                avgSpeedKmph = if (speedCount == 0) 0.0 else speedSum / speedCount,
                maxSpeedKmph = maxSpeed,
                harshEvents = if (injectHarshBrake) 1 else 0,
                tollTotalInr = tollInr,
                triggerSource = triggerSource,
                auditFlags = auditFlags,
            )
        )
        return RunSummary(distanceKm, tollInr, tollNote)
    }

    private fun nearestCityName(lat: Double, lng: Double): String? {
        val best = cities.minByOrNull { GeoMath.haversineKm(lat, lng, it.lat, it.lng) } ?: return null
        return if (GeoMath.haversineKm(lat, lng, best.lat, best.lng) < 10.0) best.name else null
    }

    private const val HOUR_MS = 3_600_000L
}
