package com.opencartrack.telemetry.receiver

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Log
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.ui.SetupAndHideActivity

class SecretCodeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Log.i(TAG, "Re-entry trigger received: ${intent.action}")
        val pm = context.packageManager
        val component = ComponentName(context, SetupAndHideActivity::class.java)
        pm.setComponentEnabledSetting(
            component,
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
            PackageManager.DONT_KILL_APP
        )
        ConfigStore(context).isArmed = false

        val launchIntent = Intent(context, SetupAndHideActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        context.startActivity(launchIntent)
    }

    companion object {
        private const val TAG = "SecretCodeReceiver"
        const val ACTION_UNHIDE = "com.opencartrack.telemetry.ACTION_UNHIDE"
    }
}
