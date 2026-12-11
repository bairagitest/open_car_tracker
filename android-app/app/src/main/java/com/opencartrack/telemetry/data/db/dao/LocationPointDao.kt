package com.opencartrack.telemetry.data.db.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity

@Dao
interface LocationPointDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(point: LocationPointEntity)

    @Query("SELECT * FROM location_points WHERE synced = 0 ORDER BY timestamp ASC LIMIT :limit")
    suspend fun getUnsynced(limit: Int = 250): List<LocationPointEntity>

    @Query("UPDATE location_points SET synced = 1 WHERE point_id IN (:pointIds)")
    suspend fun markSynced(pointIds: List<String>)

    @Query("SELECT COUNT(*) FROM location_points WHERE synced = 0")
    suspend fun countUnsynced(): Int
}
