package com.opencartrack.telemetry.data.db.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "location_points",
    indices = [
        Index(value = ["trip_id"]),
        Index(value = ["synced"])
    ]
)
data class LocationPointEntity(
    @PrimaryKey
    @ColumnInfo(name = "point_id")
    val pointId: String,
    @ColumnInfo(name = "trip_id")
    val tripId: String,
    @ColumnInfo(name = "timestamp")
    val timestamp: String,
    @ColumnInfo(name = "lat")
    val lat: Double,
    @ColumnInfo(name = "lng")
    val lng: Double,
    @ColumnInfo(name = "speed_kmph")
    val speedKmph: Double,
    @ColumnInfo(name = "bearing")
    val bearing: Double,
    @ColumnInfo(name = "is_harsh_event")
    val isHarshEvent: Boolean,
    @ColumnInfo(name = "harsh_type")
    val harshType: String?,
    @ColumnInfo(name = "village_name")
    val villageName: String?,
    @ColumnInfo(name = "synced")
    val synced: Boolean = false
)
