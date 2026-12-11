package com.opencartrack.telemetry.data.db.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "trips")
data class TripEntity(
    @PrimaryKey
    @ColumnInfo(name = "trip_id")
    val tripId: String,
    @ColumnInfo(name = "date")
    val date: String,
    @ColumnInfo(name = "start_time")
    val startTime: String,
    @ColumnInfo(name = "end_time")
    val endTime: String?,
    @ColumnInfo(name = "start_village")
    val startVillage: String,
    @ColumnInfo(name = "end_village")
    val endVillage: String,
    @ColumnInfo(name = "distance_km")
    val distanceKm: Double,
    @ColumnInfo(name = "duration_min")
    val durationMin: Int,
    @ColumnInfo(name = "idle_min")
    val idleMin: Int,
    @ColumnInfo(name = "avg_speed_kmph")
    val avgSpeedKmph: Double,
    @ColumnInfo(name = "max_speed_kmph")
    val maxSpeedKmph: Double,
    @ColumnInfo(name = "harsh_events")
    val harshEvents: Int,
    @ColumnInfo(name = "toll_total_inr")
    val tollTotalInr: Double,
    @ColumnInfo(name = "trigger_source")
    val triggerSource: String,
    @ColumnInfo(name = "audit_flags")
    val auditFlags: String,
    @ColumnInfo(name = "synced")
    val synced: Boolean = false
)
