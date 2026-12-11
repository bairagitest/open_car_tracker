package com.opencartrack.telemetry

import android.app.Application
import com.opencartrack.telemetry.worker.HeartbeatWorker
import com.opencartrack.telemetry.worker.SyncWorker

class OpenCarTrackApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        HeartbeatWorker.schedulePeriodic(this)
        SyncWorker.scheduleWatchdog(this)
    }
}
