package com.opencartrack.telemetry.ui

import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import com.opencartrack.telemetry.data.prefs.ConfigStore

/**
 * Entry point for the verified install App Link. It stays enabled even after the setup
 * screen is armed and disabled, so an install link always saves its configuration.
 */
class InstallLinkActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val link = intent?.dataString
        val config = ConfigStore(this)
        val result = link?.let { config.applyProvisionInput(it) }

        when {
            result == null -> Toast.makeText(this, "No setup data in link", Toast.LENGTH_LONG).show()
            result.isFailure -> Toast.makeText(
                this, "Invalid setup link: ${result.exceptionOrNull()?.message}", Toast.LENGTH_LONG
            ).show()
            setupScreenEnabled() -> {
                startActivity(Intent(this, SetupAndHideActivity::class.java).setData(intent.data))
            }
            else -> {
                val reg = config.vehicleRegNo.ifBlank { "this car" }
                Toast.makeText(
                    this,
                    "Setup saved for $reg. Dial the admin code to review settings.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
        finish()
    }

    private fun setupScreenEnabled(): Boolean {
        val state = packageManager.getComponentEnabledSetting(
            ComponentName(this, SetupAndHideActivity::class.java)
        )
        return state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT ||
            state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    }
}
