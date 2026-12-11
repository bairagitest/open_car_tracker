package com.opencartrack.telemetry.domain

import com.opencartrack.telemetry.data.db.dao.TollCrossingDao
import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity
import java.util.UUID

data class TollPlaza(
    val plazaId: String,
    val name: String,
    val highway: String?,
    val state: String?,
    val lat: Double,
    val lng: Double,
    val radiusMeters: Int,
    val singleFee: Double,
    val returnFee: Double
)

data class TollFareDecision(
    val crossing: TollCrossingEntity,
    val appliedFeeInr: Double,
    val isReturnDiscount: Boolean
)

interface TollHistoryRepository {
    suspend fun findLatestCrossingSince(
        plazaId: String,
        sinceEpochMs: Long,
        untilEpochMs: Long
    ): TollCrossingEntity?

    suspend fun insertCrossing(crossing: TollCrossingEntity)
}

class RoomTollHistoryRepository(
    private val dao: TollCrossingDao
) : TollHistoryRepository {
    override suspend fun findLatestCrossingSince(
        plazaId: String,
        sinceEpochMs: Long,
        untilEpochMs: Long
    ): TollCrossingEntity? {
        return dao.findLatestCrossingSince(plazaId, sinceEpochMs, untilEpochMs)
    }

    override suspend fun insertCrossing(crossing: TollCrossingEntity) {
        dao.insert(crossing)
    }
}

/**
 * Evaluates NHAI 24-hour return-trip toll fares and prevents duplicate booth triggers.
 *
 * Rules:
 * 1. Cooldown: If the same plaza was crossed within [cooldownMs] (default 10 minutes), ignore as duplicate GPS jitter.
 * 2. 24-Hour Return Window: If the same plaza was crossed within the preceding 24 hours and that crossing
 *    was a full single-fare onward trip (isReturnDiscount == false), charge (returnFee - singleFee).coerceAtLeast(0.0)
 *    with isReturnDiscount = true.
 * 3. Otherwise charge singleFee with isReturnDiscount = false.
 */
class TollFareCalculator(
    private val historyRepository: TollHistoryRepository,
    private val cooldownMs: Long = DEFAULT_COOLDOWN_MS,
    private val returnWindowMs: Long = TWENTY_FOUR_HOURS_MS
) {
    suspend fun evaluateAndRecordCrossing(
        plaza: TollPlaza,
        tripId: String?,
        nowEpochMs: Long = System.currentTimeMillis(),
        odometerKm: Double? = null
    ): TollFareDecision? {
        val windowStart = (nowEpochMs - returnWindowMs).coerceAtLeast(0L)
        val latest = historyRepository.findLatestCrossingSince(
            plazaId = plaza.plazaId,
            sinceEpochMs = windowStart,
            untilEpochMs = nowEpochMs
        )

        if (latest != null && (nowEpochMs - latest.timestampEpochMs) < cooldownMs) {
            return null
        }

        val isReturnDiscount = latest != null && !latest.isReturnDiscount
        // Return-trip toll is ours: we pay the lesser of the single and return fares.
        val amountInr = if (isReturnDiscount) {
            minOf(plaza.singleFee, plaza.returnFee).coerceAtLeast(0.0)
        } else {
            plaza.singleFee.coerceAtLeast(0.0)
        }

        val entity = TollCrossingEntity(
            eventId = "toll-${nowEpochMs}-${UUID.randomUUID().toString().take(8)}",
            tripId = tripId,
            plazaId = plaza.plazaId,
            timestamp = GeoMath.nowIsoUtc(nowEpochMs),
            timestampEpochMs = nowEpochMs,
            category = "TOLL_GPS",
            plazaOrVendor = plaza.name,
            amountInr = amountInr,
            isReturnDiscount = isReturnDiscount,
            odometerKm = odometerKm,
            synced = false
        )

        historyRepository.insertCrossing(entity)
        return TollFareDecision(
            crossing = entity,
            appliedFeeInr = amountInr,
            isReturnDiscount = isReturnDiscount
        )
    }

    companion object {
        const val DEFAULT_COOLDOWN_MS: Long = 10 * 60 * 1000L
        const val TWENTY_FOUR_HOURS_MS: Long = 24 * 60 * 60 * 1000L
    }
}
