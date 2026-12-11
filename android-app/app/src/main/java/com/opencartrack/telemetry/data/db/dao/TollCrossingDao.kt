package com.opencartrack.telemetry.data.db.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity

@Dao
interface TollCrossingDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(crossing: TollCrossingEntity)

    @Query(
        """
        SELECT * FROM toll_crossings
        WHERE plaza_id = :plazaId
          AND timestamp_epoch_ms >= :sinceEpochMs
          AND timestamp_epoch_ms <= :untilEpochMs
        ORDER BY timestamp_epoch_ms DESC
        LIMIT 1
        """
    )
    suspend fun findLatestCrossingSince(
        plazaId: String,
        sinceEpochMs: Long,
        untilEpochMs: Long
    ): TollCrossingEntity?

    @Query("SELECT * FROM toll_crossings WHERE synced = 0 ORDER BY timestamp_epoch_ms ASC LIMIT :limit")
    suspend fun getUnsynced(limit: Int = 100): List<TollCrossingEntity>

    @Query("UPDATE toll_crossings SET synced = 1 WHERE event_id IN (:eventIds)")
    suspend fun markSynced(eventIds: List<String>)

    /** Debug-only cleanup: removes simulated crossings so each mock run starts with clean toll history. */
    @Query("DELETE FROM toll_crossings WHERE trip_id LIKE 'debug-sim-%'")
    suspend fun deleteSimulated(): Int

    @Query("SELECT COUNT(*) FROM toll_crossings WHERE synced = 0")
    suspend fun countUnsynced(): Int
}
