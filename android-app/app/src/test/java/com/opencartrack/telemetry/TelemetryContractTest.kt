package com.opencartrack.telemetry

import com.google.gson.JsonParser
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity
import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity
import com.opencartrack.telemetry.data.db.entity.TripEntity
import com.opencartrack.telemetry.data.prefs.QrProvisioningPayload
import com.opencartrack.telemetry.domain.GeoMath
import com.opencartrack.telemetry.network.HeartbeatPayload
import com.opencartrack.telemetry.network.TelemetryBatchPayload
import com.opencartrack.telemetry.network.TelemetryMapper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TelemetryContractTest {

    @Test
    fun `haversine distance between Bhubaneswar and Cuttack is ~24 km`() {
        val distKm = GeoMath.haversineKm(20.2961, 85.8245, 20.4625, 85.8830)
        assertTrue("Expected ~19-22km straight line, got $distKm", distKm in 18.0..23.0)
    }

    @Test
    fun `telemetry batch json matches shared API contract`() {
        val trip = TripEntity(
            tripId = "trip-123",
            date = "2026-12-10",
            startTime = "2026-12-10T08:00:00Z",
            endTime = null,
            startVillage = "Bhubaneswar, Khordha",
            endVillage = "Pipili, Puri",
            distanceKm = 21.5,
            durationMin = 35,
            idleMin = 4,
            avgSpeedKmph = 36.8,
            maxSpeedKmph = 78.2,
            harshEvents = 1,
            tollTotalInr = 90.0,
            triggerSource = "AUTO_BT",
            auditFlags = "NONE"
        )
        val point = LocationPointEntity(
            pointId = "pt-1",
            tripId = "trip-123",
            timestamp = "2026-12-10T08:05:00Z",
            lat = 20.1112,
            lng = 85.8331,
            speedKmph = 52.0,
            bearing = 180.0,
            isHarshEvent = false,
            harshType = null,
            villageName = "Pipili, Puri"
        )
        val toll = TollCrossingEntity(
            eventId = "toll-1",
            tripId = "trip-123",
            plazaId = "NH316_PIPILI",
            timestamp = "2026-12-10T08:15:00Z",
            timestampEpochMs = 1_700_000_000_000L,
            category = "TOLL_GPS",
            plazaOrVendor = "Pipili Toll Plaza",
            amountInr = 90.0,
            isReturnDiscount = false,
            odometerKm = null
        )

        val payload = TelemetryBatchPayload(
            deviceId = "dzire-001",
            trips = listOf(TelemetryMapper.toDto(trip)),
            points = listOf(TelemetryMapper.toDto(point)),
            tolls = listOf(TelemetryMapper.toDto(toll))
        )

        val json = TelemetryMapper.gson.toJson(payload)
        val root = JsonParser.parseString(json).asJsonObject
        assertEquals("dzire-001", root.get("device_id").asString)

        val tripObj = root.getAsJsonArray("trips")[0].asJsonObject
        assertTrue(tripObj.has("end_time"))
        assertTrue(tripObj.get("end_time").isJsonNull)
        assertEquals("AUTO_BT", tripObj.get("trigger_source").asString)

        val pointObj = root.getAsJsonArray("points")[0].asJsonObject
        assertTrue(pointObj.has("harsh_type"))
        assertTrue(pointObj.get("harsh_type").isJsonNull)

        val tollObj = root.getAsJsonArray("tolls")[0].asJsonObject
        assertEquals("NH316_PIPILI", tollObj.get("plaza_id").asString)
        assertTrue(tollObj.has("odometer_km"))
        assertTrue(tollObj.get("odometer_km").isJsonNull)
    }

    @Test
    fun `heartbeat and QR payloads serialize with exact contract keys`() {
        val hb = HeartbeatPayload(
            deviceId = "dzire-001",
            timestamp = "2026-12-10T09:00:00Z",
            batteryPct = 85,
            locationPermissionOk = true,
            btEnabled = true,
            appVersion = "1.0.0"
        )
        val hbObj = JsonParser.parseString(TelemetryMapper.gson.toJson(hb)).asJsonObject
        assertEquals(85, hbObj.get("battery_pct").asInt)
        assertEquals(true, hbObj.get("location_permission_ok").asBoolean)
        assertEquals(true, hbObj.get("bt_enabled").asBoolean)
        assertEquals("1.0.0", hbObj.get("app_version").asString)

        val qrJson = """{"api_url":"https://car.vercel.app","api_secret":"sec123","car_bt_mac":"AA:BB:CC:11:22:33","dialer_code":"*#*#39473#*#*"}"""
        val parsedQr = TelemetryMapper.gson.fromJson(qrJson, QrProvisioningPayload::class.java)
        assertEquals("https://car.vercel.app", parsedQr.apiUrl)
        assertEquals("sec123", parsedQr.apiSecret)
        assertEquals("AA:BB:CC:11:22:33", parsedQr.carBtMac)
        assertEquals("*#*#39473#*#*", parsedQr.dialerCode)
    }
}
