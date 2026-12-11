package com.opencartrack.telemetry.worker

import android.Manifest
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.BatteryManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.opencartrack.telemetry.BuildConfig
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.domain.GeoMath
import com.opencartrack.telemetry.network.HeartbeatPayload
import com.opencartrack.telemetry.network.TelemetryMapper
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class HeartbeatWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    override suspend fun doWork(): Result {
        val config = ConfigStore(applicationContext)
        if (!config.isConfigured()) {
            return Result.success()
        }

        val payload = HeartbeatPayload(
            deviceId = config.getOrCreateDeviceId(),
            timestamp = GeoMath.nowIsoUtc(),
            batteryPct = readBatteryPct(),
            locationPermissionOk = hasRequiredLocationPermissions(),
            btEnabled = isBluetoothEnabled(),
            appVersion = BuildConfig.VERSION_NAME
        )

        val endpoint = "${config.apiUrl}/api/heartbeat"
        val body = TelemetryMapper.gson.toJson(payload)
            .toRequestBody("application/json; charset=utf-8".toMediaType())

        val request = Request.Builder()
            .url(endpoint)
            .header("Authorization", "Bearer ${config.apiSecret}")
            .post(body)
            .build()

        return try {
            httpClient.newCall(request).execute().use { response ->
                when {
                    response.isSuccessful -> {
                        Log.i(TAG, "Heartbeat sent successfully: battery=${payload.batteryPct}%")
                        Result.success()
                    }
                    response.code in 400..403 -> {
                        Log.e(TAG, "Heartbeat rejected with HTTP ${response.code}")
                        Result.failure()
                    }
                    else -> {
                        Log.w(TAG, "Heartbeat failed HTTP ${response.code}; retrying")
                        Result.retry()
                    }
                }
            }
        } catch (e: IOException) {
            Log.w(TAG, "Heartbeat network error: ${e.message}")
            Result.retry()
        }
    }

    private fun readBatteryPct(): Int {
        val bm = applicationContext.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val propPct = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        if (propPct in 0..100) return propPct

        val intent = applicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        return if (level >= 0 && scale > 0) ((level * 100f) / scale).toInt() else -1
    }

    private fun hasRequiredLocationPermissions(): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            applicationContext,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val bg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                applicationContext,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else true
        return fine && bg
    }

    private fun isBluetoothEnabled(): Boolean {
        return try {
            val btManager = applicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            btManager?.adapter?.isEnabled == true
        } catch (_: SecurityException) {
            false
        }
    }

    companion object {
        private const val TAG = "HeartbeatWorker"
        private const val UNIQUE_PERIODIC_HEARTBEAT = "opencartrack_periodic_heartbeat"
        private const val UNIQUE_IMMEDIATE_HEARTBEAT = "opencartrack_immediate_heartbeat"

        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = PeriodicWorkRequestBuilder<HeartbeatWorker>(12, TimeUnit.HOURS)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 5, TimeUnit.MINUTES)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_PERIODIC_HEARTBEAT,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }

        fun enqueueImmediate(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<HeartbeatWorker>()
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_IMMEDIATE_HEARTBEAT,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }
    }
}
