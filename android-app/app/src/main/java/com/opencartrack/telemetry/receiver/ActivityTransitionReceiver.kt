package com.opencartrack.telemetry.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import com.opencartrack.telemetry.service.TelemetryService

class ActivityTransitionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!ActivityTransitionResult.hasResult(intent)) return
        val result = ActivityTransitionResult.extractResult(intent) ?: return

        for (event in result.transitionEvents) {
            if (event.activityType != DetectedActivity.IN_VEHICLE) continue

            when (event.transitionType) {
                ActivityTransition.ACTIVITY_TRANSITION_ENTER -> {
                    Log.i(TAG, "IN_VEHICLE ENTER detected; starting TelemetryService")
                    TelemetryService.startTrip(context, TelemetryService.TRIGGER_AUTO_IN_VEHICLE_NO_BT)
                }

                ActivityTransition.ACTIVITY_TRANSITION_EXIT -> {
                    if (TelemetryService.isRunning) {
                        Log.i(TAG, "IN_VEHICLE EXIT detected; notifying TelemetryService")
                        TelemetryService.notifyActivityExit(context)
                    }
                }
            }
        }
    }

    companion object {
        private const val TAG = "ActivityTransitionRcvr"
        const val ACTION_ACTIVITY_TRANSITION = "com.opencartrack.telemetry.ACTION_ACTIVITY_TRANSITION"
    }
}
