package com.opencartrack.telemetry.service

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Build
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.opencartrack.telemetry.R
import com.opencartrack.telemetry.data.db.AppDatabase
import com.opencartrack.telemetry.data.location.CurrentLocation
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity
import com.opencartrack.telemetry.data.db.entity.TripEntity
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.data.spatial.OfflineSpatialEngine
import com.opencartrack.telemetry.domain.GeoMath
import com.opencartrack.telemetry.domain.RoomTollHistoryRepository
import com.opencartrack.telemetry.domain.TollFareCalculator
import com.opencartrack.telemetry.worker.SyncWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import kotlin.math.sqrt

class TelemetryService : LifecycleService(), SensorEventListener {

    private lateinit var database: AppDatabase
    private lateinit var spatialEngine: OfflineSpatialEngine
    private lateinit var tollFareCalculator: TollFareCalculator
    private lateinit var configStore: ConfigStore
    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var sensorManager: SensorManager

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    // Active trip state
    private var activeTripId: String? = null
    private var triggerSource: String = TRIGGER_AUTO_BT
    private var tripStartEpochMs: Long = 0L
    private var startVillage: String = "Unknown"
    private var endVillage: String = "Unknown"
    private var distanceKm: Double = 0.0
    private var idleMs: Long = 0L
    private var maxSpeedKmph: Double = 0.0
    private var harshEventsCount: Int = 0
    private var tollTotalInr: Double = 0.0
    private val auditFlagsSet = linkedSetOf<String>()
    // Why this trip is ending; recorded as an audit flag STOP_* on the trip.
    private var stopReasonFlag: String? = null

    private var lastLocation: Location? = null
    private var lastLocationEpochMs: Long = 0L
    @Volatile
    private var lastSpeedKmph: Double = 0.0
    private var stationarySinceMs: Long? = null
    private var awaitingStationaryStop: Boolean = false
    private var lastHarshEpochMs: Long = 0L
    private var pendingCrashEpochMs: Long? = null
    private var isFinalizing: Boolean = false

    private var periodicSyncJob: Job? = null
    private var stationaryWatchJob: Job? = null

    // Home-only rule: start/stop need a Yes/No answer; no answer in 60 s means yes.
    private enum class ConfirmKind { START, STOP }
    private data class PendingConfirm(val kind: ConfirmKind, val source: String)
    private var pendingConfirm: PendingConfirm? = null
    private var confirmJob: Job? = null
    private var startSuppressedUntilMs: Long = 0L
    private var stopSuppressedUntilMs: Long = 0L

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val locations = result.locations
            if (locations.isEmpty()) return
            for (loc in locations) {
                handleLocationUpdate(loc)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        database = AppDatabase.getInstance(this)
        spatialEngine = OfflineSpatialEngine(this)
        tollFareCalculator = TollFareCalculator(RoomTollHistoryRepository(database.tollCrossingDao()))
        configStore = ConfigStore(this)
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager

        ensureNotificationChannel()
        promoteToForeground()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        promoteToForeground()

        when (intent?.action) {
            ACTION_START_TRIP -> {
                val source = intent.getStringExtra(EXTRA_TRIGGER_SOURCE) ?: TRIGGER_AUTO_BT
                if (activeTripId == null && !isFinalizing) {
                    requestStart(source)
                } else {
                    Log.d(TAG, "Trip $activeTripId already active; ignoring duplicate start ($source)")
                }
            }

            ACTION_CONFIRM_YES -> resolveConfirm(yes = true, timedOut = false)

            ACTION_CONFIRM_NO -> resolveConfirm(yes = false, timedOut = false)

            ACTION_BT_DISCONNECTED -> {
                handleBtDisconnected()
            }

            ACTION_ACTIVITY_EXIT -> {
                handleActivityExit()
            }

            ACTION_STOP_TRIP -> {
                // Manual Stop is an explicit choice, so it works away from home too.
                clearPendingConfirm()
                if (activeTripId != null && !isFinalizing) {
                    stopReasonFlag = "STOP_MANUAL"
                    finalizeAndStopTrip()
                } else {
                    stopServiceCleanly()
                }
            }
        }

        return START_STICKY
    }

    private fun ensureNotificationChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            getString(R.string.service_channel_name),
            NotificationManager.IMPORTANCE_MIN
        ).apply {
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        return NotificationCompat.Builder(this, NOTIFICATION_CHANNEL_ID)
            .setContentTitle(getString(R.string.service_notification_title))
            .setContentText(getString(R.string.service_notification_text))
            .setSmallIcon(R.drawable.ic_car_link)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .setOngoing(true)
            .build()
    }

    private fun promoteToForeground() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            var typeMask = 0
            val hasLocation = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

            val hasBt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.BLUETOOTH_CONNECT
                ) == PackageManager.PERMISSION_GRANTED
            } else {
                true
            }

            if (hasLocation) {
                typeMask = typeMask or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            }
            if (hasBt) {
                typeMask = typeMask or ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            }

            if (typeMask != 0) {
                ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, typeMask)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun beginNewTrip(source: String) {
        isRunning = true
        isFinalizing = false
        val nowMs = System.currentTimeMillis()
        tripStartEpochMs = nowMs
        triggerSource = source
        activeTripId = "${nowMs}-${UUID.randomUUID().toString().take(8)}"
        startVillage = "Unknown"
        endVillage = "Unknown"
        distanceKm = 0.0
        idleMs = 0L
        maxSpeedKmph = 0.0
        harshEventsCount = 0
        tollTotalInr = 0.0
        auditFlagsSet.clear()
        stopReasonFlag = null
        lastLocation = null
        lastLocationEpochMs = 0L
        lastSpeedKmph = 0.0
        stationarySinceMs = null
        awaitingStationaryStop = (source != TRIGGER_AUTO_BT)
        lastHarshEpochMs = 0L
        pendingCrashEpochMs = null

        val initialTrip = buildCurrentTripEntity(endEpochMs = null)
        lifecycleScope.launch(Dispatchers.IO) {
            database.tripDao().upsert(initialTrip)
        }

        startLocationUpdates()
        startAccelerometerMonitoring()
        startPeriodicSyncLoop()
        startStationaryWatchLoop()
        Log.i(TAG, "Started trip $activeTripId via $source")
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates() {
        val hasFine = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasFine && !hasCoarse) {
            auditFlagsSet.add("LOCATION_PERMISSION_MISSING")
            Log.w(TAG, "Location permission missing; cannot start FusedLocationProvider")
            return
        }

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, LOCATION_INTERVAL_MS)
            .setMinUpdateIntervalMillis(2_000L)
            .setMaxUpdateDelayMillis(LOCATION_INTERVAL_MS)
            .build()

        fusedLocationClient.requestLocationUpdates(
            request,
            locationCallback,
            Looper.getMainLooper()
        )
    }

    private fun startAccelerometerMonitoring() {
        val linearAccel = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)
        if (linearAccel != null) {
            sensorManager.registerListener(this, linearAccel, SensorManager.SENSOR_DELAY_UI)
        }
    }

    private fun startPeriodicSyncLoop() {
        periodicSyncJob?.cancel()
        periodicSyncJob = lifecycleScope.launch(Dispatchers.IO) {
            while (isActive && activeTripId != null && !isFinalizing) {
                delay(ACTIVE_TRIP_SYNC_INTERVAL_MS)
                if (activeTripId != null && !isFinalizing) {
                    SyncWorker.enqueueImmediate(applicationContext)
                }
            }
        }
    }

    private fun startStationaryWatchLoop() {
        stationaryWatchJob?.cancel()
        stationaryWatchJob = lifecycleScope.launch(Dispatchers.Main) {
            while (isActive && activeTripId != null && !isFinalizing) {
                delay(15_000L)
                val nowMs = System.currentTimeMillis()
                val stSince = stationarySinceMs
                if (awaitingStationaryStop && stSince != null && (nowMs - stSince) >= STATIONARY_STOP_MS) {
                    requestAutoStop()
                }
                if (!awaitingStationaryStop && triggerSource != TRIGGER_AUTO_BT &&
                    stSince != null && (nowMs - stSince) >= FALLBACK_IDLE_STOP_MS
                ) {
                    requestAutoStop()
                }
                checkPendingCrashTimeout(nowMs)
            }
        }
    }

    private fun handleLocationUpdate(location: Location) {
        val tripId = activeTripId ?: return
        if (isFinalizing) return

        val nowMs = System.currentTimeMillis()
        if (location.hasAccuracy() && location.accuracy > MAX_ACCEPTABLE_ACCURACY_M) {
            return
        }

        val prevLoc = lastLocation
        val dtMs = if (lastLocationEpochMs > 0L) (nowMs - lastLocationEpochMs).coerceAtLeast(0L) else 0L

        if (lastLocationEpochMs > 0L && dtMs > 45_000L) {
            auditFlagsSet.add("GPS_GAP_${dtMs / 1000L}S")
        }

        var stepMeters = 0.0
        if (prevLoc != null) {
            stepMeters = GeoMath.haversineMeters(
                prevLoc.latitude,
                prevLoc.longitude,
                location.latitude,
                location.longitude
            )
            // Guard against single-fix GPS teleportation spikes
            if (stepMeters >= 2.0 && stepMeters <= 2_500.0) {
                distanceKm += stepMeters / 1000.0
            }
        }

        val speedKmph = when {
            location.hasSpeed() -> (location.speed * 3.6).coerceAtLeast(0.0)
            dtMs > 500L -> ((stepMeters / (dtMs / 1000.0)) * 3.6).coerceIn(0.0, 220.0)
            else -> 0.0
        }
        lastSpeedKmph = speedKmph
        if (speedKmph > maxSpeedKmph) {
            maxSpeedKmph = speedKmph
        }

        if (speedKmph < STATIONARY_SPEED_KMPH) {
            if (dtMs in 1..60_000L) {
                idleMs += dtMs
            }
            if (stationarySinceMs == null) {
                stationarySinceMs = nowMs
            }
        } else {
            stationarySinceMs = null
        }

        checkPendingCrashTimeout(nowMs)

        lastLocation = location
        lastLocationEpochMs = nowMs

        val bearing = if (location.hasBearing()) location.bearing.toDouble() else 0.0
        val lat = location.latitude
        val lng = location.longitude

        lifecycleScope.launch(Dispatchers.IO) {
            val village = spatialEngine.findNearestVillage(lat, lng)?.displayLabel()
            if (village != null) {
                if (startVillage == "Unknown") startVillage = village
                endVillage = village
            }

            val matchingToll = spatialEngine.findMatchingToll(lat, lng)
            if (matchingToll != null) {
                val decision = tollFareCalculator.evaluateAndRecordCrossing(
                    plaza = matchingToll,
                    tripId = tripId,
                    nowEpochMs = nowMs
                )
                if (decision != null) {
                    tollTotalInr += decision.appliedFeeInr
                    Log.i(
                        TAG,
                        "Toll crossed: ${matchingToll.name}, fee=${decision.appliedFeeInr}, return=${decision.isReturnDiscount}"
                    )
                }
            }

            val point = LocationPointEntity(
                pointId = "pt-${nowMs}-${UUID.randomUUID().toString().take(8)}",
                tripId = tripId,
                timestamp = GeoMath.nowIsoUtc(nowMs),
                lat = lat,
                lng = lng,
                speedKmph = round2(speedKmph),
                bearing = round2(bearing),
                isHarshEvent = false,
                harshType = null,
                villageName = village,
                synced = false
            )
            database.locationPointDao().insert(point)
            database.tripDao().upsert(buildCurrentTripEntity(endEpochMs = null))
        }
    }

    private fun checkPendingCrashTimeout(nowMs: Long) {
        val crashTime = pendingCrashEpochMs ?: return
        val elapsed = nowMs - crashTime
        if (elapsed in 3_000L..15_000L && lastSpeedKmph < STATIONARY_SPEED_KMPH) {
            pendingCrashEpochMs = null
            auditFlagsSet.add("CRASH_SOS_TRIGGERED")
            val loc = lastLocation
            lifecycleScope.launch(Dispatchers.IO) {
                sendSosAlertIfConfigured(loc)
                SyncWorker.enqueueImmediate(applicationContext)
            }
        } else if (elapsed > 15_000L) {
            pendingCrashEpochMs = null
        }
    }

    private suspend fun sendSosAlertIfConfigured(loc: Location?) {
        val sosUrl = configStore.sosWebhookUrl
        if (sosUrl.isBlank()) return
        try {
            val payload = JSONObject().apply {
                put("device_id", configStore.getOrCreateDeviceId())
                put("trip_id", activeTripId)
                put("timestamp", GeoMath.nowIsoUtc())
                put("alert", "POSSIBLE_CRASH_4G")
                put("lat", loc?.latitude ?: 0.0)
                put("lng", loc?.longitude ?: 0.0)
            }
            val body = payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val req = Request.Builder().url(sosUrl).post(body).build()
            httpClient.newCall(req).execute().close()
        } catch (e: Exception) {
            Log.w(TAG, "SOS webhook failed: ${e.message}")
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_LINEAR_ACCELERATION) return
        val tripId = activeTripId ?: return
        if (isFinalizing) return

        val ax = event.values[0]
        val ay = event.values[1]
        val az = event.values[2]
        val magnitude = sqrt(ax * ax + ay * ay + az * az)

        if (lastSpeedKmph <= HARSH_MIN_SPEED_KMPH) return
        val nowMs = System.currentTimeMillis()

        if (magnitude >= CRASH_THRESHOLD_MS2) {
            pendingCrashEpochMs = nowMs
            recordHarshPoint(tripId, nowMs, "CRASH_IMPACT_4G")
        } else if (magnitude > HARSH_THRESHOLD_MS2 && (nowMs - lastHarshEpochMs) >= HARSH_COOLDOWN_MS) {
            lastHarshEpochMs = nowMs
            recordHarshPoint(tripId, nowMs, "HARSH_EVENT")
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun recordHarshPoint(tripId: String, nowMs: Long, harshType: String) {
        harshEventsCount += 1
        val loc = lastLocation ?: return
        val speed = lastSpeedKmph
        val lat = loc.latitude
        val lng = loc.longitude
        val bearing = if (loc.hasBearing()) loc.bearing.toDouble() else 0.0

        lifecycleScope.launch(Dispatchers.IO) {
            val village = spatialEngine.findNearestVillage(lat, lng)?.displayLabel()
            val point = LocationPointEntity(
                pointId = "harsh-${nowMs}-${UUID.randomUUID().toString().take(8)}",
                tripId = tripId,
                timestamp = GeoMath.nowIsoUtc(nowMs),
                lat = lat,
                lng = lng,
                speedKmph = round2(speed),
                bearing = round2(bearing),
                isHarshEvent = true,
                harshType = harshType,
                villageName = village,
                synced = false
            )
            database.locationPointDao().insert(point)
            database.tripDao().upsert(buildCurrentTripEntity(endEpochMs = null))
        }
    }

    private fun handleBtDisconnected() {
        if (activeTripId == null || isFinalizing) return

        // Mid-trip BT disconnect protection (FR-2.4)
        if (lastSpeedKmph > HARSH_MIN_SPEED_KMPH || stationarySinceMs == null) {
            auditFlagsSet.add("BT_DISABLED_MID_TRIP")
            awaitingStationaryStop = true
            Log.w(TAG, "BT disconnected mid-trip (speed=$lastSpeedKmph km/h); keeping trip $activeTripId active until stationary 120s")
            lifecycleScope.launch(Dispatchers.IO) {
                database.tripDao().upsert(buildCurrentTripEntity(endEpochMs = null))
            }
        } else {
            val stSince = stationarySinceMs ?: System.currentTimeMillis()
            if ((System.currentTimeMillis() - stSince) >= STATIONARY_STOP_MS) {
                requestAutoStop()
            } else {
                awaitingStationaryStop = true
            }
        }
    }

    private fun handleActivityExit() {
        if (activeTripId == null || isFinalizing) return
        if (triggerSource == TRIGGER_AUTO_BT && !auditFlagsSet.contains("BT_DISABLED_MID_TRIP")) {
            // If car BT is still connected, keep waiting for BT disconnect or stationary confirmation
            awaitingStationaryStop = true
        } else {
            awaitingStationaryStop = true
        }
    }

    private fun distanceToHomeMeters(lat: Double, lng: Double): Double? {
        val homeLat = configStore.homeLat ?: return null
        val homeLng = configStore.homeLng ?: return null
        return GeoMath.haversineKm(lat, lng, homeLat, homeLng) * 1000.0
    }

    private fun isAtHome(lat: Double, lng: Double): Boolean =
        (distanceToHomeMeters(lat, lng) ?: Double.MAX_VALUE) <= HOME_RADIUS_M

    /** A trip may only start from home. Checks a fresh fix, then asks Yes/No. */
    private fun requestStart(source: String) {
        if (pendingConfirm != null) return
        if (!configStore.hasHome) {
            Log.w(TAG, "Start ignored ($source): home is not set")
            postConfirmNotification("Set your home location in the app first.", null)
            return
        }
        if (System.currentTimeMillis() < startSuppressedUntilMs) return
        CurrentLocation.get(this) { loc ->
            if (loc == null) {
                Log.w(TAG, "Start ignored ($source): no GPS fix")
                return@get
            }
            if (!isAtHome(loc.latitude, loc.longitude)) {
                Log.i(TAG, "Start ignored ($source): not at home")
                return@get
            }
            askConfirm(ConfirmKind.START, source, "Start trip from Home?")
        }
    }

    /** Automatic stops only happen at home. Away from home the trip keeps recording. */
    private fun requestAutoStop() {
        if (activeTripId == null || isFinalizing || pendingConfirm != null) return
        if (System.currentTimeMillis() < stopSuppressedUntilMs) return
        val loc = lastLocation
        if (loc != null && isAtHome(loc.latitude, loc.longitude)) {
            askConfirm(ConfirmKind.STOP, triggerSource, "End trip at Home?")
        } else {
            Log.i(TAG, "Auto-stop skipped: not at home; trip $activeTripId continues")
        }
    }

    private fun askConfirm(kind: ConfirmKind, source: String, question: String) {
        pendingConfirm = PendingConfirm(kind, source)
        postConfirmNotification(question, kind)
        confirmJob?.cancel()
        confirmJob = lifecycleScope.launch(Dispatchers.Main) {
            delay(CONFIRM_TIMEOUT_MS)
            Log.i(TAG, "No answer for $kind in 60 s; proceeding")
            resolveConfirm(yes = true, timedOut = true)
        }
    }

    private fun resolveConfirm(yes: Boolean, timedOut: Boolean) {
        val pending = pendingConfirm ?: return
        clearPendingConfirm()
        if (!yes) {
            // Respect "No": don't ask again for a while.
            if (pending.kind == ConfirmKind.START) startSuppressedUntilMs = System.currentTimeMillis() + SUPPRESS_MS
            else stopSuppressedUntilMs = System.currentTimeMillis() + SUPPRESS_MS
            Log.i(TAG, "${pending.kind} declined; not asking again for 5 min")
            return
        }
        when (pending.kind) {
            ConfirmKind.START -> if (activeTripId == null && !isFinalizing) beginNewTrip(pending.source)
            ConfirmKind.STOP -> if (activeTripId != null && !isFinalizing) {
                stopReasonFlag = if (timedOut) "STOP_AT_HOME_TIMEOUT" else "STOP_AT_HOME_CONFIRMED"
                finalizeAndStopTrip()
            }
        }
    }

    private fun clearPendingConfirm() {
        pendingConfirm = null
        confirmJob?.cancel()
        confirmJob = null
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(CONFIRM_NOTIFICATION_ID)
    }

    private fun postConfirmNotification(text: String, kind: ConfirmKind?) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(CONFIRM_CHANNEL_ID, "Trip confirmation", NotificationManager.IMPORTANCE_HIGH)
        )
        val builder = NotificationCompat.Builder(this, CONFIRM_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_car_link)
            .setContentTitle("OpenCarTrack")
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
        if (kind != null) {
            fun actionIntent(action: String, code: Int) = PendingIntent.getService(
                this,
                code,
                Intent(this, TelemetryService::class.java).setAction(action),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            builder.addAction(0, "Yes", actionIntent(ACTION_CONFIRM_YES, 1))
            builder.addAction(0, "No", actionIntent(ACTION_CONFIRM_NO, 2))
        }
        manager.notify(CONFIRM_NOTIFICATION_ID, builder.build())
    }

    private fun finalizeAndStopTrip() {
        if (isFinalizing) return
        val tripId = activeTripId ?: run {
            stopServiceCleanly()
            return
        }
        isFinalizing = true
        val endEpochMs = System.currentTimeMillis()
        val finalEntity = buildCurrentTripEntity(endEpochMs = endEpochMs)
        val parkLoc = lastLocation

        periodicSyncJob?.cancel()
        stationaryWatchJob?.cancel()
        fusedLocationClient.removeLocationUpdates(locationCallback)
        sensorManager.unregisterListener(this)

        lifecycleScope.launch(Dispatchers.IO) {
            database.tripDao().upsert(finalEntity)
            if (parkLoc != null) {
                TripTriggersManager.registerParkingGeofence(
                    applicationContext,
                    parkLoc.latitude,
                    parkLoc.longitude
                )
            }
            SyncWorker.enqueueImmediate(applicationContext)
            Log.i(TAG, "Finalized trip $tripId: dist=${finalEntity.distanceKm} km, tolls=${finalEntity.tollTotalInr}")
            withContext(Dispatchers.Main) {
                activeTripId = null
                stopServiceCleanly()
            }
        }
    }

    private fun buildCurrentTripEntity(endEpochMs: Long?): TripEntity {
        val nowMs = endEpochMs ?: System.currentTimeMillis()
        val durationMs = (nowMs - tripStartEpochMs).coerceAtLeast(0L)
        val durationMin = (durationMs / 60_000L).toInt()
        val idleMin = (idleMs / 60_000L).toInt().coerceAtMost(durationMin)
        val hours = durationMs / 3_600_000.0
        val avgSpeed = if (hours > 0.001) (distanceKm / hours).coerceIn(0.0, 200.0) else 0.0

        val allFlags = auditFlagsSet.toMutableList()
        stopReasonFlag?.let { allFlags.add(it) }
        val flags = if (allFlags.isEmpty()) "NONE" else allFlags.joinToString(",")

        return TripEntity(
            tripId = activeTripId ?: "unknown",
            date = GeoMath.localDateIso(tripStartEpochMs),
            startTime = GeoMath.nowIsoUtc(tripStartEpochMs),
            endTime = endEpochMs?.let { GeoMath.nowIsoUtc(it) },
            startVillage = startVillage,
            endVillage = endVillage,
            distanceKm = round2(distanceKm),
            durationMin = durationMin,
            idleMin = idleMin,
            avgSpeedKmph = round2(avgSpeed),
            maxSpeedKmph = round2(maxSpeedKmph),
            harshEvents = harshEventsCount,
            tollTotalInr = round2(tollTotalInr),
            triggerSource = triggerSource,
            auditFlags = flags,
            synced = false
        )
    }

    private fun stopServiceCleanly() {
        isRunning = false
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        isRunning = false
        periodicSyncJob?.cancel()
        stationaryWatchJob?.cancel()
        runCatching { fusedLocationClient.removeLocationUpdates(locationCallback) }
        runCatching { sensorManager.unregisterListener(this) }
        spatialEngine.close()
        super.onDestroy()
    }

    private fun round2(value: Double): Double = (value * 100.0).roundToInt() / 100.0

    companion object {
        private const val TAG = "TelemetryService"
        private const val NOTIFICATION_CHANNEL_ID = "car_audio_link_channel"
        private const val NOTIFICATION_ID = 4201

        private const val LOCATION_INTERVAL_MS = 4_000L
        private const val ACTIVE_TRIP_SYNC_INTERVAL_MS = 180_000L
        private const val STATIONARY_STOP_MS = 120_000L
        private const val FALLBACK_IDLE_STOP_MS = 300_000L
        private const val MAX_ACCEPTABLE_ACCURACY_M = 65f

        private const val STATIONARY_SPEED_KMPH = 3.0
        private const val HARSH_MIN_SPEED_KMPH = 10.0
        private const val HARSH_THRESHOLD_MS2 = 3.8f
        private const val CRASH_THRESHOLD_MS2 = 39.24f // 4.0G * 9.81 m/s^2
        private const val HARSH_COOLDOWN_MS = 5_000L

        const val TRIGGER_AUTO_BT = "AUTO_BT"
        const val TRIGGER_AUTO_IN_VEHICLE_NO_BT = "AUTO_IN_VEHICLE_NO_BT"
        const val TRIGGER_GEOFENCE_WAKE = "GEOFENCE_WAKE"
        const val TRIGGER_MANUAL = "MANUAL"

        const val ACTION_CONFIRM_YES = "com.opencartrack.telemetry.ACTION_CONFIRM_YES"
        const val ACTION_CONFIRM_NO = "com.opencartrack.telemetry.ACTION_CONFIRM_NO"
        const val HOME_RADIUS_M = 150.0
        const val CONFIRM_TIMEOUT_MS = 60_000L
        const val SUPPRESS_MS = 5 * 60_000L
        private const val CONFIRM_CHANNEL_ID = "trip_confirm_channel"
        private const val CONFIRM_NOTIFICATION_ID = 4202

        const val ACTION_START_TRIP = "com.opencartrack.telemetry.ACTION_START_TRIP"
        const val ACTION_STOP_TRIP = "com.opencartrack.telemetry.ACTION_STOP_TRIP"
        const val ACTION_BT_DISCONNECTED = "com.opencartrack.telemetry.ACTION_BT_DISCONNECTED"
        const val ACTION_ACTIVITY_EXIT = "com.opencartrack.telemetry.ACTION_ACTIVITY_EXIT"
        const val EXTRA_TRIGGER_SOURCE = "extra_trigger_source"

        @Volatile
        var isRunning: Boolean = false
            private set

        fun startTrip(context: Context, triggerSource: String) {
            val intent = Intent(context, TelemetryService::class.java).apply {
                action = ACTION_START_TRIP
                putExtra(EXTRA_TRIGGER_SOURCE, triggerSource)
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun notifyBtDisconnected(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, TelemetryService::class.java).apply {
                action = ACTION_BT_DISCONNECTED
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun notifyActivityExit(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, TelemetryService::class.java).apply {
                action = ACTION_ACTIVITY_EXIT
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stopTrip(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, TelemetryService::class.java).apply {
                action = ACTION_STOP_TRIP
            }
            ContextCompat.startForegroundService(context, intent)
        }
    }
}
