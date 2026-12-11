package com.opencartrack.telemetry.data.db.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "toll_crossings",
    indices = [
        Index(value = ["trip_id"]),
        Index(value = ["plaza_id", "timestamp_epoch_ms"]),
        Index(value = ["synced"])
    ]
)
data class TollCrossingEntity(
    @PrimaryKey
    @ColumnInfo(name = "event_id")
    val eventId: String,
    @ColumnInfo(name = "trip_id")
    val tripId: String?,
    @ColumnInfo(name = "plaza_id")
    val plazaId: String,
    @ColumnInfo(name = "timestamp")
    val timestamp: String,
    @ColumnInfo(name = "timestamp_epoch_ms")
    val timestampEpochMs: Long,
    @ColumnInfo(name = "category")
    val category: String = "TOLL_GPS",
    @ColumnInfo(name = "plaza_or_vendor")
    val plazaOrVendor: String,
    @ColumnInfo(name = "amount_inr")
    val amountInr: Double,
    @ColumnInfo(name = "is_return_discount")
    val isReturnDiscount: Boolean,
    @ColumnInfo(name = "odometer_km")
    val odometerKm: Double? = null,
    @ColumnInfo(name = "synced")
    val synced: Boolean = false
)
