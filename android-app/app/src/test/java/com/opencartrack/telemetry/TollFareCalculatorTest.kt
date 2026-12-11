package com.opencartrack.telemetry

import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity
import com.opencartrack.telemetry.domain.TollFareCalculator
import com.opencartrack.telemetry.domain.TollHistoryRepository
import com.opencartrack.telemetry.domain.TollPlaza
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TollFareCalculatorTest {

    private class InMemoryTollHistoryRepository : TollHistoryRepository {
        private val crossings = mutableListOf<TollCrossingEntity>()

        override suspend fun findLatestCrossingSince(
            plazaId: String,
            sinceEpochMs: Long,
            untilEpochMs: Long
        ): TollCrossingEntity? {
            return crossings
                .filter {
                    it.plazaId == plazaId &&
                        it.timestampEpochMs >= sinceEpochMs &&
                        it.timestampEpochMs <= untilEpochMs
                }
                .maxByOrNull { it.timestampEpochMs }
        }

        override suspend fun insertCrossing(crossing: TollCrossingEntity) {
            crossings.add(crossing)
        }
    }

    private val pipiliPlaza = TollPlaza(
        plazaId = "NH316_PIPILI",
        name = "Pipili Toll Plaza",
        highway = "NH-316",
        state = "Odisha",
        lat = 20.1112,
        lng = 85.8331,
        radiusMeters = 150,
        singleFee = 90.0,
        returnFee = 135.0
    )

    private val manguliPlaza = TollPlaza(
        plazaId = "NH16_MANGULI",
        name = "Manguli Toll Plaza",
        highway = "NH-16",
        state = "Odisha",
        lat = 20.5250,
        lng = 85.9460,
        radiusMeters = 150,
        singleFee = 110.0,
        returnFee = 165.0
    )

    @Test
    fun `first crossing charges full single fee without return discount`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        val decision = calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        assertNotNull(decision)
        assertEquals(90.0, decision!!.appliedFeeInr, 0.001)
        assertFalse(decision.isReturnDiscount)
        assertEquals("TOLL_GPS", decision.crossing.category)
        assertEquals("NH316_PIPILI", decision.crossing.plazaId)
    }

    @Test
    fun `duplicate GPS fix within 10-minute cooldown is ignored`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        val first = calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        val duplicate = calculator.evaluateAndRecordCrossing(
            pipiliPlaza,
            "trip-1",
            nowEpochMs = t0 + 3 * 60 * 1000L
        )

        assertNotNull(first)
        assertNull(duplicate)
    }

    @Test
    fun `return crossing within 24 hours applies return_fee minus single_fee discount`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        val outbound = calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        val returnTrip = calculator.evaluateAndRecordCrossing(
            pipiliPlaza,
            "trip-2",
            nowEpochMs = t0 + 6 * 60 * 60 * 1000L
        )

        assertNotNull(outbound)
        assertNotNull(returnTrip)
        assertEquals(45.0, returnTrip!!.appliedFeeInr, 0.001)
        assertTrue(returnTrip.isReturnDiscount)
    }

    @Test
    fun `crossing after 24 hours resets to full single fee`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        val nextDay = calculator.evaluateAndRecordCrossing(
            pipiliPlaza,
            "trip-2",
            nowEpochMs = t0 + 24 * 60 * 60 * 1000L + 1_000L
        )

        assertNotNull(nextDay)
        assertEquals(90.0, nextDay!!.appliedFeeInr, 0.001)
        assertFalse(nextDay.isReturnDiscount)
    }

    @Test
    fun `third crossing within 24 hours after return discount starts new single-fare journey`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        val c1 = calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        val c2 = calculator.evaluateAndRecordCrossing(
            pipiliPlaza,
            "trip-2",
            nowEpochMs = t0 + 4 * 60 * 60 * 1000L
        )
        val c3 = calculator.evaluateAndRecordCrossing(
            pipiliPlaza,
            "trip-3",
            nowEpochMs = t0 + 8 * 60 * 60 * 1000L
        )

        assertEquals(90.0, c1!!.appliedFeeInr, 0.001)
        assertFalse(c1.isReturnDiscount)

        assertEquals(45.0, c2!!.appliedFeeInr, 0.001)
        assertTrue(c2.isReturnDiscount)

        assertEquals(90.0, c3!!.appliedFeeInr, 0.001)
        assertFalse(c3.isReturnDiscount)
    }

    @Test
    fun `different toll plazas are tracked independently`() = runTest {
        val calculator = TollFareCalculator(InMemoryTollHistoryRepository())
        val t0 = 1_700_000_000_000L

        val pipili = calculator.evaluateAndRecordCrossing(pipiliPlaza, "trip-1", nowEpochMs = t0)
        val manguli = calculator.evaluateAndRecordCrossing(
            manguliPlaza,
            "trip-1",
            nowEpochMs = t0 + 60 * 60 * 1000L
        )

        assertEquals(90.0, pipili!!.appliedFeeInr, 0.001)
        assertFalse(pipili.isReturnDiscount)
        assertEquals(110.0, manguli!!.appliedFeeInr, 0.001)
        assertFalse(manguli.isReturnDiscount)
    }
}
