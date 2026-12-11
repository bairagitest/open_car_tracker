package com.opencartrack.telemetry.data.db.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.opencartrack.telemetry.data.db.entity.TripEntity

@Dao
interface TripDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(trip: TripEntity)

    @Update
    suspend fun update(trip: TripEntity)

    @Query("SELECT * FROM trips WHERE trip_id = :tripId LIMIT 1")
    suspend fun getById(tripId: String): TripEntity?

    @Query("SELECT * FROM trips WHERE synced = 0 ORDER BY start_time ASC LIMIT :limit")
    suspend fun getUnsynced(limit: Int = 50): List<TripEntity>

    @Query("UPDATE trips SET synced = 1 WHERE trip_id IN (:tripIds)")
    suspend fun markSynced(tripIds: List<String>)

    @Query("SELECT COUNT(*) FROM trips WHERE synced = 0")
    suspend fun countUnsynced(): Int
}
