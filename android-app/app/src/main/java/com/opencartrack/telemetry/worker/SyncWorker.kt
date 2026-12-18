package com.opencartrack.telemetry.worker

import android.content.Context
import android.util.Log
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
import com.opencartrack.telemetry.data.db.AppDatabase
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.network.HomeDto
import com.opencartrack.telemetry.network.TelemetryBatchPayload
import com.opencartrack.telemetry.network.TelemetryMapper
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class SyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    override suspend fun doWork(): Result {
        val config = ConfigStore(applicationContext)
        if (!config.isConfigured()) {
            Log.d(TAG, "API URL or Secret not configured yet; skipping sync")
            return Result.success()
        }

        val db = AppDatabase.getInstance(applicationContext)
        val tripDao = db.tripDao()
        val pointDao = db.locationPointDao()
        val tollDao = db.tollCrossingDao()

        val deviceId = config.getOrCreateDeviceId()
        val endpoint = "${config.apiUrl}/api/telemetry"
        val secret = config.apiSecret

        while (true) {
            val trips = tripDao.getUnsynced(limit = 25)
            val points = pointDao.getUnsynced(limit = 250)
            val tolls = tollDao.getUnsynced(limit = 100)

            if (trips.isEmpty() && points.isEmpty() && tolls.isEmpty()) {
                return Result.success()
            }

            val payload = TelemetryBatchPayload(
                deviceId = deviceId,
                vehicleRegNo = config.vehicleRegNo.ifBlank { null },
                home = if (config.hasHome) HomeDto(config.homeLat!!, config.homeLng!!) else null,
                trips = trips.map(TelemetryMapper::toDto),
                points = points.map(TelemetryMapper::toDto),
                tolls = tolls.map(TelemetryMapper::toDto)
            )
            val json = TelemetryMapper.gson.toJson(payload)
            val body = json.toRequestBody(JSON_MEDIA_TYPE)
            val request = Request.Builder()
                .url(endpoint)
                .header("Authorization", "Bearer $secret")
                .post(body)
                .build()

            try {
                httpClient.newCall(request).execute().use { response ->
                    val code = response.code
                    if (response.isSuccessful) {
                        if (trips.isNotEmpty()) tripDao.markSynced(trips.map { it.tripId })
                        if (points.isNotEmpty()) pointDao.markSynced(points.map { it.pointId })
                        if (tolls.isNotEmpty()) tollDao.markSynced(tolls.map { it.eventId })
                        Log.i(
                            TAG,
                            "Synced batch: ${trips.size} trips, ${points.size} points, ${tolls.size} tolls"
                        )
                    } else if (code == 401 || code == 403 || code == 400) {
                        Log.e(TAG, "Sync rejected with HTTP $code: ${response.body?.string()}")
                        return Result.failure()
                    } else {
                        Log.w(TAG, "Sync failed with HTTP $code; scheduling retry")
                        return Result.retry()
                    }
                }
            } catch (e: IOException) {
                Log.w(TAG, "Network error during sync: ${e.message}; scheduling retry")
                return Result.retry()
            } catch (e: Exception) {
                Log.e(TAG, "Unexpected error during sync: ${e.message}")
                return Result.retry()
            }
        }
    }

    companion object {
        private const val TAG = "SyncWorker"
        private const val UNIQUE_IMMEDIATE_WORK = "opencartrack_immediate_sync"
        private const val UNIQUE_WATCHDOG_WORK = "opencartrack_watchdog_sync"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        fun enqueueImmediate(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_IMMEDIATE_WORK,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun scheduleWatchdog(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_WATCHDOG_WORK,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }
    }
}
