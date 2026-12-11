package com.opencartrack.telemetry.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.service.TripTriggersManager
import com.opencartrack.telemetry.worker.HeartbeatWorker
import com.opencartrack.telemetry.worker.SyncWorker

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            TripTriggersManager.registerActivityTransitions(context)
            val config = ConfigStore(context)
            val lat = config.lastParkLat
            val lng = config.lastParkLng
            if (lat != null && lng != null) {
                TripTriggersManager.registerParkingGeofence(context, lat, lng)
            }
            HeartbeatWorker.schedulePeriodic(context)
            SyncWorker.scheduleWatchdog(context)
        }
    }
}
