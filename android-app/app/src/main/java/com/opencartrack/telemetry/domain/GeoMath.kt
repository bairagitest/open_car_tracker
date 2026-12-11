package com.opencartrack.telemetry.domain

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

object GeoMath {
    private const val EARTH_RADIUS_METERS = 6_371_000.0
    private val IST_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
    private val DATE_FORMATTER: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE

    fun haversineMeters(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val rLat1 = Math.toRadians(lat1)
        val rLat2 = Math.toRadians(lat2)

        val a = sin(dLat / 2).pow(2) + cos(rLat1) * cos(rLat2) * sin(dLng / 2).pow(2)
        val c = 2 * asin(sqrt(a.coerceIn(0.0, 1.0)))
        return EARTH_RADIUS_METERS * c
    }

    fun haversineKm(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        return haversineMeters(lat1, lng1, lat2, lng2) / 1000.0
    }

    /**
     * Returns [minLat, maxLat, minLng, maxLng] bounding box around (lat, lng) for a given radius in meters.
     */
    fun boundingBox(lat: Double, lng: Double, radiusMeters: Double): DoubleArray {
        val latDelta = Math.toDegrees(radiusMeters / EARTH_RADIUS_METERS)
        val cosLat = cos(Math.toRadians(lat)).coerceAtLeast(0.01)
        val lngDelta = Math.toDegrees(radiusMeters / (EARTH_RADIUS_METERS * cosLat))
        return doubleArrayOf(
            lat - latDelta,
            lat + latDelta,
            lng - lngDelta,
            lng + lngDelta
        )
    }

    fun nowIsoUtc(epochMs: Long = System.currentTimeMillis()): String {
        return Instant.ofEpochMilli(epochMs).toString()
    }

    fun localDateIso(epochMs: Long = System.currentTimeMillis()): String {
        return Instant.ofEpochMilli(epochMs).atZone(IST_ZONE).toLocalDate().format(DATE_FORMATTER)
    }
}
