package com.opencartrack.telemetry.receiver

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.service.TelemetryService

class BluetoothTripReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val config = ConfigStore(context)
        val configuredMac = config.carBtMac

        when (action) {
            BluetoothDevice.ACTION_ACL_CONNECTED -> {
                val device = extractBluetoothDevice(intent) ?: return
                val deviceMac = device.address?.uppercase() ?: return
                if (configuredMac.isNotBlank() && deviceMac != configuredMac) {
                    return
                }
                if (configuredMac.isBlank()) {
                    Log.d(TAG, "No car BT MAC configured yet; ignoring ACL_CONNECTED for $deviceMac")
                    return
                }
                Log.i(TAG, "Paired car BT connected ($deviceMac); starting TelemetryService")
                TelemetryService.startTrip(context, TelemetryService.TRIGGER_AUTO_BT)
            }

            BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
                val device = extractBluetoothDevice(intent) ?: return
                val deviceMac = device.address?.uppercase() ?: return
                if (configuredMac.isNotBlank() && deviceMac != configuredMac) {
                    return
                }
                if (TelemetryService.isRunning) {
                    Log.i(TAG, "Paired car BT disconnected ($deviceMac); notifying TelemetryService")
                    TelemetryService.notifyBtDisconnected(context)
                }
            }

            BluetoothAdapter.ACTION_STATE_CHANGED -> {
                val state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
                if ((state == BluetoothAdapter.STATE_OFF || state == BluetoothAdapter.STATE_TURNING_OFF) &&
                    TelemetryService.isRunning
                ) {
                    Log.i(TAG, "Bluetooth adapter turned off mid-trip; notifying TelemetryService")
                    TelemetryService.notifyBtDisconnected(context)
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun extractBluetoothDevice(intent: Intent): BluetoothDevice? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        } else {
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
        }
    }

    companion object {
        private const val TAG = "BluetoothTripReceiver"
    }
}
