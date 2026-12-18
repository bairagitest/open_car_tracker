package com.opencartrack.telemetry.network

import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.annotations.SerializedName
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity
import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity
import com.opencartrack.telemetry.data.db.entity.TripEntity

data class TelemetryBatchPayload(
    @SerializedName("device_id") val deviceId: String,
    @SerializedName("vehicle_reg_no") val vehicleRegNo: String? = null,
    @SerializedName("home") val home: HomeDto? = null,
    @SerializedName("trips") val trips: List<TripDto>,
    @SerializedName("points") val points: List<LocationPointDto>,
    @SerializedName("tolls") val tolls: List<TollDto>
)

data class TripDto(
    @SerializedName("trip_id") val tripId: String,
    @SerializedName("date") val date: String,
    @SerializedName("start_time") val startTime: String,
    @SerializedName("end_time") val endTime: String?,
    @SerializedName("start_village") val startVillage: String,
    @SerializedName("end_village") val endVillage: String,
    @SerializedName("distance_km") val distanceKm: Double,
    @SerializedName("duration_min") val durationMin: Int,
    @SerializedName("idle_min") val idleMin: Int,
    @SerializedName("avg_speed_kmph") val avgSpeedKmph: Double,
    @SerializedName("max_speed_kmph") val maxSpeedKmph: Double,
    @SerializedName("harsh_events") val harshEvents: Int,
    @SerializedName("toll_total_inr") val tollTotalInr: Double,
    @SerializedName("trigger_source") val triggerSource: String,
    @SerializedName("audit_flags") val auditFlags: String
)

data class LocationPointDto(
    @SerializedName("point_id") val pointId: String,
    @SerializedName("trip_id") val tripId: String,
    @SerializedName("timestamp") val timestamp: String,
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
    @SerializedName("speed_kmph") val speedKmph: Double,
    @SerializedName("bearing") val bearing: Double,
    @SerializedName("is_harsh_event") val isHarshEvent: Boolean,
    @SerializedName("harsh_type") val harshType: String?,
    @SerializedName("village_name") val villageName: String?
)

data class TollDto(
    @SerializedName("event_id") val eventId: String,
    @SerializedName("trip_id") val tripId: String?,
    @SerializedName("plaza_id") val plazaId: String,
    @SerializedName("timestamp") val timestamp: String,
    @SerializedName("category") val category: String,
    @SerializedName("plaza_or_vendor") val plazaOrVendor: String,
    @SerializedName("amount_inr") val amountInr: Double,
    @SerializedName("is_return_discount") val isReturnDiscount: Boolean,
    @SerializedName("odometer_km") val odometerKm: Double?
)

data class HeartbeatPayload(
    @SerializedName("device_id") val deviceId: String,
    @SerializedName("timestamp") val timestamp: String,
    @SerializedName("battery_pct") val batteryPct: Int,
    @SerializedName("location_permission_ok") val locationPermissionOk: Boolean,
    @SerializedName("bt_enabled") val btEnabled: Boolean,
    @SerializedName("app_version") val appVersion: String
)

object TelemetryMapper {
    val gson: Gson = GsonBuilder()
        .serializeNulls()
        .create()

    fun toDto(trip: TripEntity): TripDto = TripDto(
        tripId = trip.tripId,
        date = trip.date,
        startTime = trip.startTime,
        endTime = trip.endTime,
        startVillage = trip.startVillage,
        endVillage = trip.endVillage,
        distanceKm = trip.distanceKm,
        durationMin = trip.durationMin,
        idleMin = trip.idleMin,
        avgSpeedKmph = trip.avgSpeedKmph,
        maxSpeedKmph = trip.maxSpeedKmph,
        harshEvents = trip.harshEvents,
        tollTotalInr = trip.tollTotalInr,
        triggerSource = trip.triggerSource,
        auditFlags = trip.auditFlags
    )

    fun toDto(point: LocationPointEntity): LocationPointDto = LocationPointDto(
        pointId = point.pointId,
        tripId = point.tripId,
        timestamp = point.timestamp,
        lat = point.lat,
        lng = point.lng,
        speedKmph = point.speedKmph,
        bearing = point.bearing,
        isHarshEvent = point.isHarshEvent,
        harshType = point.harshType,
        villageName = point.villageName
    )

    fun toDto(toll: TollCrossingEntity): TollDto = TollDto(
        eventId = toll.eventId,
        tripId = toll.tripId,
        plazaId = toll.plazaId,
        timestamp = toll.timestamp,
        category = toll.category,
        plazaOrVendor = toll.plazaOrVendor,
        amountInr = toll.amountInr,
        isReturnDiscount = toll.isReturnDiscount,
        odometerKm = toll.odometerKm
    )
}

data class HomeDto(
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double
)
