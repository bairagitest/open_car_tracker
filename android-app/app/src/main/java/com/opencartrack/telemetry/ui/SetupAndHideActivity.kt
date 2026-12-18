package com.opencartrack.telemetry.ui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.companion.AssociationInfo
import android.companion.AssociationRequest
import android.companion.BluetoothDeviceFilter
import android.companion.CompanionDeviceManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.opencartrack.telemetry.BuildConfig
import com.opencartrack.telemetry.data.db.AppDatabase
import com.opencartrack.telemetry.data.location.CurrentLocation
import com.opencartrack.telemetry.data.prefs.ConfigStore
import com.opencartrack.telemetry.service.TelemetryService
import com.opencartrack.telemetry.service.TripTriggersManager
import com.opencartrack.telemetry.worker.HeartbeatWorker
import com.opencartrack.telemetry.worker.SyncWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SetupAndHideActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyInstallLink(intent)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    SetupScreen(
                        onArmedAndHidden = { finish() }
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        applyInstallLink(intent)
        recreate()
    }

    /** Auto-configures from an install link (App Link) when one opened this screen. */
    private fun applyInstallLink(intent: Intent?) {
        val link = intent?.dataString ?: return
        if (!link.contains("/install")) return
        ConfigStore(this).applyProvisionInput(link)
            .onFailure { Toast.makeText(this, "Invalid setup link: ${it.message}", Toast.LENGTH_LONG).show() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SetupScreen(onArmedAndHidden: () -> Unit) {
    val context = LocalContext.current
    val config = remember { ConfigStore(context) }
    val scope = rememberCoroutineScope()

    var apiUrl by remember { mutableStateOf(config.apiUrl) }
    var apiSecret by remember { mutableStateOf(config.apiSecret) }
    var carBtMac by remember { mutableStateOf(config.carBtMac) }
    var carBtName by remember { mutableStateOf(config.carBtName) }
    var dialerCode by remember { mutableStateOf(config.dialerCode) }
    var vehicleRegNo by remember { mutableStateOf(config.vehicleRegNo) }
    var statusRefreshTick by remember { mutableStateOf(0) }
    var showJsonDialog by remember { mutableStateOf(false) }
    var jsonInput by remember { mutableStateOf("") }
    var showBondedPicker by remember { mutableStateOf(false) }
    var unsyncedSummary by remember { mutableStateOf("Tap Refresh Status") }

    val fgPermissions = remember { requiredForegroundPermissions() }
    val fgPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        statusRefreshTick++
        TripTriggersManager.registerActivityTransitions(context)
    }

    val bgPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        statusRefreshTick++
    }

    val companionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val selected = extractAssociatedDevice(result.data)
            if (selected != null) {
                carBtMac = selected.first
                carBtName = selected.second
                config.carBtMac = selected.first
                config.carBtName = selected.second
                Toast.makeText(context, "Paired: ${selected.second} (${selected.first})", Toast.LENGTH_SHORT).show()
            }
        }
    }

    val qrScannerLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val contents = result.contents ?: return@rememberLauncherForActivityResult
        config.applyProvisionInput(contents).onSuccess {
            apiUrl = config.apiUrl
            apiSecret = config.apiSecret
            if (config.carBtMac.isNotBlank()) carBtMac = config.carBtMac
            dialerCode = config.dialerCode
            vehicleRegNo = config.vehicleRegNo
            Toast.makeText(context, "QR configuration imported", Toast.LENGTH_SHORT).show()
        }.onFailure {
            Toast.makeText(context, "Invalid QR JSON: ${it.message}", Toast.LENGTH_LONG).show()
        }
    }

    // Recomputed on statusRefreshTick
    val fgGranted = remember(statusRefreshTick) {
        fgPermissions.all {
            ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
        }
    }
    val bgLocationGranted = remember(statusRefreshTick) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else true
    }
    val batteryExempt = remember(statusRefreshTick) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("OpenCarTrack Setup", fontWeight = FontWeight.SemiBold) }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .padding(16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (config.autoConfigured) {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
                ) {
                    Text(
                        "Auto-Configured from QR. Grant permissions, pair the car, then tap Arm & Hide.",
                        modifier = Modifier.padding(14.dp),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }

            TripCard(
                car = vehicleRegNo,
                server = apiUrl,
                homeSet = config.hasHome,
                onSetHome = {
                    if (!fgGranted) {
                        Toast.makeText(context, "Grant location permission first (Step 1)", Toast.LENGTH_LONG).show()
                        return@TripCard
                    }
                    CurrentLocation.get(context) { loc ->
                        if (loc == null) {
                            Toast.makeText(context, "No GPS fix. Stand outside and try again.", Toast.LENGTH_LONG).show()
                        } else {
                            config.homeLat = loc.latitude
                            config.homeLng = loc.longitude
                            Toast.makeText(context, "Home saved (150 m radius)", Toast.LENGTH_SHORT).show()
                            statusRefreshTick++
                        }
                    }
                },
                onStart = {
                    if (fgGranted) {
                        saveConfig(config, apiUrl, apiSecret, carBtMac, carBtName, dialerCode, vehicleRegNo)
                        TelemetryService.startTrip(context, TelemetryService.TRIGGER_MANUAL)
                    } else {
                        Toast.makeText(context, "Grant location permission first (Step 1)", Toast.LENGTH_LONG).show()
                    }
                },
                onStop = { TelemetryService.stopTrip(context) },
                fgGranted = fgGranted
            )

            // Step 1: Permissions & Battery
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("1. Permissions & Battery", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Foreground Perms: ${if (fgGranted) "OK" else "Missing"} | " +
                            "Background Location: ${if (bgLocationGranted) "OK" else "Missing"} | " +
                            "Battery Exempt: ${if (batteryExempt) "OK" else "Missing"}",
                        style = MaterialTheme.typography.bodySmall
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { fgPermLauncher.launch(fgPermissions) }) {
                            Text("Grant Perms")
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !bgLocationGranted) {
                            OutlinedButton(onClick = {
                                bgPermLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                            }) {
                                Text("Always Allow GPS")
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = {
                            requestIgnoreBatteryOptimizations(context)
                            statusRefreshTick++
                        }) {
                            Text("Battery Exemption")
                        }
                        OutlinedButton(onClick = {
                            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                data = Uri.parse("package:${context.packageName}")
                            }
                            context.startActivity(intent)
                        }) {
                            Text("OEM Autostart")
                        }
                    }
                }
            }

            // Step 2: Car Bluetooth Pairing
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("2. Car Bluetooth Head Unit", style = MaterialTheme.typography.titleMedium)
                    OutlinedTextField(
                        value = carBtMac,
                        onValueChange = { carBtMac = it.uppercase() },
                        label = { Text("Car BT MAC (e.g. AA:BB:CC:DD:EE:FF)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (carBtName.isNotBlank()) {
                        Text("Paired Device: $carBtName", style = MaterialTheme.typography.bodySmall)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            launchCompanionPairing(context, companionLauncher::launch)
                        }) {
                            Text("Companion Pair")
                        }
                        OutlinedButton(onClick = { showBondedPicker = true }) {
                            Text("Pick Bonded")
                        }
                    }
                }
            }

            // Step 3: Vercel API & QR Provisioning
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("3. Vercel Backend & QR Config", style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            val opts = ScanOptions().apply {
                                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                                setPrompt("Scan OpenCarTrack Dashboard QR")
                                setBeepEnabled(false)
                            }
                            qrScannerLauncher.launch(opts)
                        }) {
                            Text("Scan QR")
                        }
                        OutlinedButton(onClick = { showJsonDialog = true }) {
                            Text("Paste JSON")
                        }
                    }
                    OutlinedTextField(
                        value = apiUrl,
                        onValueChange = { apiUrl = it },
                        label = { Text("Vercel API URL (https://...)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = apiSecret,
                        onValueChange = { apiSecret = it },
                        label = { Text("API Secret Token") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = vehicleRegNo,
                        onValueChange = { vehicleRegNo = it.uppercase() },
                        label = { Text("Car registration no. (e.g. OD27B9919)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = dialerCode,
                        onValueChange = { dialerCode = it },
                        label = { Text("Admin Dialer Code") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }

            // Diagnostics & Actions
            Text(
                "Device ID: ${config.getOrCreateDeviceId()} | $unsyncedSummary",
                style = MaterialTheme.typography.bodySmall
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    saveConfig(config, apiUrl, apiSecret, carBtMac, carBtName, dialerCode, vehicleRegNo)
                    SyncWorker.enqueueImmediate(context)
                    HeartbeatWorker.enqueueImmediate(context)
                    scope.launch {
                        val summary = withContext(Dispatchers.IO) {
                            val db = AppDatabase.getInstance(context)
                            "Unsynced: ${db.tripDao().countUnsynced()} trips, " +
                                "${db.locationPointDao().countUnsynced()} pts, " +
                                "${db.tollCrossingDao().countUnsynced()} tolls"
                        }
                        unsyncedSummary = summary
                        statusRefreshTick++
                    }
                }) {
                    Text("Save & Sync Test")
                }

            }

            Spacer(modifier = Modifier.height(4.dp))

            Button(
                onClick = {
                    if (apiUrl.isBlank() || apiSecret.isBlank()) {
                        Toast.makeText(context, "Enter API URL and Secret first", Toast.LENGTH_SHORT).show()
                        return@Button
                    }
                    saveConfig(config, apiUrl, apiSecret, carBtMac, carBtName, dialerCode, vehicleRegNo)
                    config.isArmed = true

                    TripTriggersManager.registerActivityTransitions(context)
                    HeartbeatWorker.schedulePeriodic(context)
                    HeartbeatWorker.enqueueImmediate(context)
                    SyncWorker.scheduleWatchdog(context)

                    context.packageManager.setComponentEnabledSetting(
                        ComponentName(context, SetupAndHideActivity::class.java),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    )
                    Toast.makeText(
                        context,
                        "Armed & Hidden. Dial $dialerCode to re-open.",
                        Toast.LENGTH_LONG
                    ).show()
                    onArmedAndHidden()
                },
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Arm & Hide Launcher Icon", fontWeight = FontWeight.Bold)
            }
        }
    }

    if (showJsonDialog) {
        AlertDialog(
            onDismissRequest = { showJsonDialog = false },
            title = { Text("Import Provisioning JSON") },
            text = {
                OutlinedTextField(
                    value = jsonInput,
                    onValueChange = { jsonInput = it },
                    label = { Text("{\"api_url\":\"...\",\"api_secret\":\"...\"}") },
                    minLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    config.applyQrJson(jsonInput).onSuccess {
                        apiUrl = config.apiUrl
                        apiSecret = config.apiSecret
                        if (config.carBtMac.isNotBlank()) carBtMac = config.carBtMac
                        dialerCode = config.dialerCode
                        showJsonDialog = false
                        Toast.makeText(context, "Imported JSON config", Toast.LENGTH_SHORT).show()
                    }.onFailure {
                        Toast.makeText(context, "Invalid JSON: ${it.message}", Toast.LENGTH_LONG).show()
                    }
                }) {
                    Text("Import")
                }
            },
            dismissButton = {
                TextButton(onClick = { showJsonDialog = false }) { Text("Cancel") }
            }
        )
    }

    if (showBondedPicker) {
        val bonded = remember { getBondedDevices(context) }
        AlertDialog(
            onDismissRequest = { showBondedPicker = false },
            title = { Text("Select Paired Car Bluetooth") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (bonded.isEmpty()) {
                        Text("No paired Bluetooth devices found or BLUETOOTH_CONNECT permission missing.")
                    } else {
                        bonded.forEach { (mac, name) ->
                            OutlinedButton(
                                onClick = {
                                    carBtMac = mac
                                    carBtName = name
                                    config.carBtMac = mac
                                    config.carBtName = name
                                    showBondedPicker = false
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("$name ($mac)")
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showBondedPicker = false }) { Text("Close") }
            }
        )
    }
}

@Composable
private fun TripCard(
    car: String,
    server: String,
    homeSet: Boolean,
    fgGranted: Boolean,
    onSetHome: () -> Unit,
    onStart: () -> Unit,
    onStop: () -> Unit
) {
    // The service is a static flag, so poll it while this card is on screen.
    var running by remember { mutableStateOf(TelemetryService.isRunning) }
    LaunchedEffect(Unit) {
        while (true) {
            running = TelemetryService.isRunning
            delay(2_000)
        }
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                if (running) "TRIP ACTIVE: recording GPS" else "No active trip",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                "Car: ${car.ifBlank { "not set" }} | Server: ${server.ifBlank { "not set" }}",
                style = MaterialTheme.typography.bodySmall
            )
            Text(
                if (homeSet) "Home set: trips start and end here (150 m)"
                else "Home not set: trips cannot start until you set it here",
                style = MaterialTheme.typography.bodySmall,
                color = if (homeSet) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error
            )
            OutlinedButton(onClick = onSetHome, modifier = Modifier.fillMaxWidth()) {
                Text(if (homeSet) "Update Home (use current GPS)" else "Set Home Here (use current GPS)")
            }
            if (!fgGranted) {
                Text(
                    "Location permission missing. Trips cannot record until Step 1 is done.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
            }
            Button(
                onClick = { if (running) onStop() else onStart() },
                modifier = Modifier.fillMaxWidth().height(56.dp)
            ) {
                Text(if (running) "Stop Trip" else "Start Trip", style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}

private fun saveConfig(
    config: ConfigStore,
    apiUrl: String,
    apiSecret: String,
    carBtMac: String,
    carBtName: String,
    dialerCode: String,
    vehicleRegNo: String
) {
    // Only persist overrides. Values equal to the build-time defaults are left unstored,
    // so a future APK with new BuildConfig values takes effect.
    if (apiUrl.trimEnd('/') != BuildConfig.OPEN_CAR_API_URL.trimEnd('/')) config.apiUrl = apiUrl
    if (apiSecret.trim() != BuildConfig.OPEN_CAR_API_SECRET) config.apiSecret = apiSecret
    config.carBtMac = carBtMac
    config.carBtName = carBtName
    config.dialerCode = dialerCode
    config.vehicleRegNo = vehicleRegNo
}

private fun requiredForegroundPermissions(): Array<String> {
    val list = mutableListOf(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION,
        Manifest.permission.CAMERA
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        list.add(Manifest.permission.ACTIVITY_RECOGNITION)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        list.add(Manifest.permission.BLUETOOTH_CONNECT)
        list.add(Manifest.permission.BLUETOOTH_SCAN)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        list.add(Manifest.permission.POST_NOTIFICATIONS)
    }
    return list.toTypedArray()
}

@SuppressLint("BatteryLife")
private fun requestIgnoreBatteryOptimizations(context: Context) {
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!pm.isIgnoringBatteryOptimizations(context.packageName)) {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
        }
        context.startActivity(intent)
    } else {
        Toast.makeText(context, "Already exempt from battery optimization", Toast.LENGTH_SHORT).show()
    }
}

@SuppressLint("MissingPermission")
private fun getBondedDevices(context: Context): List<Pair<String, String>> {
    return try {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        manager?.adapter?.bondedDevices?.map {
            it.address.uppercase() to (it.name ?: "Bluetooth Device")
        } ?: emptyList()
    } catch (_: SecurityException) {
        emptyList()
    }
}

private fun launchCompanionPairing(
    context: Context,
    launchIntentSender: (IntentSenderRequest) -> Unit
) {
    val manager = context.getSystemService(Context.COMPANION_DEVICE_SERVICE) as? CompanionDeviceManager
    if (manager == null) {
        Toast.makeText(context, "CompanionDeviceManager unavailable", Toast.LENGTH_SHORT).show()
        return
    }

    val request = AssociationRequest.Builder()
        .addDeviceFilter(BluetoothDeviceFilter.Builder().build())
        .setSingleDevice(false)
        .build()

    val callback = object : CompanionDeviceManager.Callback() {
        @Deprecated("Deprecated in API 33")
        override fun onDeviceFound(chooserLauncher: IntentSender) {
            launchIntentSender(IntentSenderRequest.Builder(chooserLauncher).build())
        }

        override fun onAssociationPending(intentSender: IntentSender) {
            launchIntentSender(IntentSenderRequest.Builder(intentSender).build())
        }

        override fun onFailure(error: CharSequence?) {
            Toast.makeText(context, "BT pairing failed: $error", Toast.LENGTH_SHORT).show()
        }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        manager.associate(request, ContextCompat.getMainExecutor(context), callback)
    } else {
        @Suppress("DEPRECATION")
        manager.associate(request, callback, null)
    }
}

@Suppress("DEPRECATION")
private fun extractAssociatedDevice(data: Intent?): Pair<String, String>? {
    if (data == null) return null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val info = data.getParcelableExtra(CompanionDeviceManager.EXTRA_ASSOCIATION, AssociationInfo::class.java)
        val mac = info?.deviceMacAddress?.toString()?.uppercase()
        if (!mac.isNullOrBlank()) {
            return mac to (info.displayName?.toString() ?: "Car Head Unit")
        }
    }
    val btDevice: BluetoothDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        data.getParcelableExtra(CompanionDeviceManager.EXTRA_DEVICE, BluetoothDevice::class.java)
    } else {
        data.getParcelableExtra(CompanionDeviceManager.EXTRA_DEVICE)
    }
    val mac = btDevice?.address?.uppercase() ?: return null
    val name = try {
        btDevice.name ?: "Car Head Unit"
    } catch (_: SecurityException) {
        "Car Head Unit"
    }
    return mac to name
}
