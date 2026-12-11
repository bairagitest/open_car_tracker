package com.opencartrack.telemetry.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * DEBUG ONLY. Start a simulated trip with:
 *   adb shell am broadcast -a com.opencartrack.telemetry.DEBUG_SIMULATE_TRIP
 */
class DebugSimulateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION) return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                MockTripSimulator.run(context.applicationContext)
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        const val ACTION = "com.opencartrack.telemetry.DEBUG_SIMULATE_TRIP"
    }
}
