package com.opencartrack.telemetry.service

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.DetectedActivity
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.receiver.ActivityTransitionReceiver
import com.opencartrack.telemetry.receiver.GeofenceBroadcastReceiver

object TripTriggersManager {
    private const val TAG = "TripTriggersManager"
    private const val PARKING_GEOFENCE_ID = "opencartrack_parking_geofence"
    private const val PARKING_GEOFENCE_RADIUS_M = 150f

    @SuppressLint("MissingPermission")
    fun registerActivityTransitions(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                Log.w(TAG, "ACTIVITY_RECOGNITION permission not granted; skipping transition registration")
                return
            }
        }

        val transitions = listOf(
            ActivityTransition.Builder()
                .setActivityType(DetectedActivity.IN_VEHICLE)
                .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
                .build(),
            ActivityTransition.Builder()
                .setActivityType(DetectedActivity.IN_VEHICLE)
                .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_EXIT)
                .build()
        )
        val request = ActivityTransitionRequest(transitions)
        val pendingIntent = activityTransitionPendingIntent(context)

        ActivityRecognition.getClient(context)
            .requestActivityTransitionUpdates(request, pendingIntent)
            .addOnSuccessListener { Log.i(TAG, "Registered IN_VEHICLE activity transitions") }
            .addOnFailureListener { e -> Log.w(TAG, "Failed to register activity transitions: ${e.message}") }
    }

    @SuppressLint("MissingPermission")
    fun registerParkingGeofence(context: Context, lat: Double, lng: Double) {
        val fineGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val bgGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else true

        if (!fineGranted || !bgGranted) {
            Log.w(TAG, "Location/Background permission missing; skipping parking geofence")
            return
        }

        ConfigStore(context).apply {
            lastParkLat = lat
            lastParkLng = lng
        }

        val client = LocationServices.getGeofencingClient(context)
        val pendingIntent = geofencePendingIntent(context)

        val geofence = Geofence.Builder()
            .setRequestId(PARKING_GEOFENCE_ID)
            .setCircularRegion(lat, lng, PARKING_GEOFENCE_RADIUS_M)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT)
            .build()

        val request = GeofencingRequest.Builder()
            .setInitialTrigger(0)
            .addGeofence(geofence)
            .build()

        client.removeGeofences(listOf(PARKING_GEOFENCE_ID)).addOnCompleteListener {
            client.addGeofences(request, pendingIntent)
                .addOnSuccessListener { Log.i(TAG, "Registered 150m parking geofence at $lat,$lng") }
                .addOnFailureListener { e -> Log.w(TAG, "Failed to register parking geofence: ${e.message}") }
        }
    }

    private fun activityTransitionPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, ActivityTransitionReceiver::class.java).apply {
            action = ActivityTransitionReceiver.ACTION_ACTIVITY_TRANSITION
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        return PendingIntent.getBroadcast(context, 1001, intent, flags)
    }

    private fun geofencePendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = GeofenceBroadcastReceiver.ACTION_GEOFENCE_EVENT
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        return PendingIntent.getBroadcast(context, 1002, intent, flags)
    }
}
