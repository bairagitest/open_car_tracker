# Product Requirements Document (PRD)

**Project Name:** OpenCarTrack (Headless Android Vehicle Telemetry & Expense Daemon)

**Target Reference Vehicle:** 2019 Maruti Suzuki Dzire (extensible to any Bluetooth/OBD-II equipped vehicle)

**License:** MIT / Apache 2.0 (Open Source)

**Platform:** Android 10 (API 29) through Android 16 (API 36) + Next.js Web Dashboard (Vercel)

**Document Version:** 1.1

## 1. Executive Summary & Vision

**OpenCarTrack** is an open-source, zero-UI, offline-first Android background daemon designed to run silently on a driver’s primary Android smartphone, paired with a modern **Next.js web dashboard deployed on Vercel** directly from the GitHub repository. Once configured by the vehicle owner during a 3-minute one-time setup, the mobile application hides its launcher icon and operates autonomously without requiring any driver interaction.

Using a multi-tier wake-up engine (Car Bluetooth + Google Activity Recognition + Geofencing), embedded offline spatial databases (villages/towns and highway toll plazas), and optional Bluetooth OBD-II integration, OpenCarTrack captures trip telemetry, driving behavior, and automated toll/fuel expenses—syncing structured records to your **Vercel Fleet Dashboard**, Google Sheets, Home Assistant/MQTT, and WhatsApp.

## 2. Goals & Non-Goals

### 2.1 Primary Goals

* **Zero Driver Friction:** Completely headless operation after initial setup; no buttons, forms, or daily interactions required from the driver.

* **Offline-First Spatial Intelligence:** Resolve village/town names and highway toll plaza charges (including 24-hour return-trip fare rules) locally on-device with zero network dependency.

* **Resilient Auto-Start:** Reliably wake up and log trips even if Bluetooth is turned off or the phone is inside a rural cellular dead zone.

* **Vercel Fleet & Telemetry Dashboard:** Provide an interactive, zero-server-maintenance web dashboard hosted on Vercel (auto-deployed from GitHub) for interactive route maps, trip replay, fuel efficiency analytics (`km/L`), toll audit logs, and vehicle health monitoring.

* **Open & Self-Hostable Backends:** Push clean JSON payloads via configurable webhooks (Vercel Next.js API Routes, Google Apps Script, Home Assistant REST/MQTT, and WhatsApp bots) with zero vendor lock-in.

* **Auditability & Tamper Transparency:** Log trigger sources (`AUTO_BT`, `AUTO_IN_VEHICLE_NO_BT`), GPS interruptions, and daily health heartbeats.

### 2.2 Non-Goals

* Publishing the mobile app to the Google Play Store (distributed via GitHub Releases signed APKs / F-Droid).

* Real-time turn-by-turn navigation UI for the driver.

* Covert surveillance without consent (designed for commercial/family fleet owners with driver disclosure).

## 3. Target Personas

1. **Vehicle / Small Fleet Owner (Admin):** Installs and configures the APK on the driver's phone, views live/historical analytics on the **Vercel Web Dashboard**, receives WhatsApp alerts, and audits trip logs, fuel efficiency (`km/L`), toll spend, and driving safety.

2. **Vehicle Driver (Passive End-User):** Carries their daily Android phone with mobile data enabled; experiences zero UI interruptions and minimal battery impact (`< 4%` per driving hour).

3. **Open-Source Contributor:** Forks the GitHub monorepo, clicks **"Deploy with Vercel"** for instant dashboard hosting, and extends regional toll datasets, OBD-II PIDs, or UI widgets.

## 4. System Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    DRIVER'S ANDROID DEVICE (Headless APK)               │
│                                                                         │
│  ┌──────────────────────┐   ┌────────────────────────────────────────┐  │
│  │ One-Time Setup UI    │──▶│ Component Disabler + Secret Dialer     │  │
│  │ (Permissions/BT/URL) │   │ (Hides Launcher Icon post-setup)       │  │
│  └──────────────────────┘   └────────────────────────────────────────┘  │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ 3-Tier Wake-Up Layer                                              │  │
│  │  1. CompanionDeviceManager + Bluetooth ACL (Car Stereo MAC)       │  │
│  │  2. ActivityRecognitionClient (DetectedActivity.IN_VEHICLE)       │  │
│  │  3. Dynamic Parking Geofence (150m Exit) + 15m Watchdog Worker    │  │
│  └─────────────────────────────────┬─────────────────────────────────┘  │
│                                    ▼                                    │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ TelemetryForegroundService (type="location|connectedDevice")      │  │
│  │  • FusedLocationProvider (4s interval)                            │  │
│  │  • SensorManager (Linear Acceleration -> Harsh Braking/Turns)     │  │
│  │  • Optional ELM327 Bluetooth OBD-II Reader (RPM, Odo, Coolant)    │  │
│  │  • Offline Spatial Engine (SQLite: Villages DB + Tolls DB)        │  │
│  └─────────────────────────────────┬─────────────────────────────────┘  │
│                                    ▼                                    │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Local Room SQLite Vault (Offline Buffer & Deduplication)          │  │
│  └─────────────────────────────────┬─────────────────────────────────┘  │
└────────────────────────────────────┼────────────────────────────────────┘
                                     │ WorkManager (Batch HTTPS POST)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               VERCEL WEB APP & CLOUD DESTINATIONS (GitHub CI/CD)        │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Vercel Next.js App (Auto-Deployed from GitHub Monorepo)           │  │
│  │  • /api/telemetry  (Ingests batched GPS, Trips, Tolls & OBD data) │  │
│  │  • /api/expenses   (Ingests FASTag SMS & Fuel UPI/WhatsApp logs)  │  │
│  │  • /api/heartbeat  (Monitors 24h device health & permissions)     │  │
│  │  • Storage: Vercel Postgres / Supabase / Turso (SQLite Edge)      │  │
│  │  • Web UI: Interactive Leaflet/MapLibre Routes, KPI & P&L Charts  │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│                                                                         │
│  Optional Parallel / Fan-Out Targets:                                   │
│  • Google Apps Script Webhook ──▶ Google Sheets Backup Ledger           │
│  • WhatsApp Cloud API / CallMeBot ──▶ Trip & Toll Summary Alerts        │
│  • Home Assistant / MQTT Broker ──▶ Local Smart-Home Automations        │
└─────────────────────────────────────────────────────────────────────────┘
```

## 5. Functional Requirements

### FR-1: One-Time Setup & Stealth Lifecycle

* **FR-1.1 Guided Provisioning Screen:** A single `SetupActivity` guiding the admin through:

  1. Runtime permissions (`ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `BLUETOOTH_CONNECT`, `ACTIVITY_RECOGNITION`, `POST_NOTIFICATIONS`).

  2. Battery optimization exemption (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`) plus OEM autostart deep-links (Xiaomi/MIUI, Realme/ColorOS, Vivo/Funtouch, Samsung).

  3. Pairing the car's Bluetooth head unit via `CompanionDeviceManager` to acquire background execution privileges.

  4. Entering the **Vercel API Endpoint URL**, API Secret Token, and optional WhatsApp/Google Sheets credentials (or scanning a setup QR code generated directly from the Vercel dashboard's Settings page).

* **FR-1.2 Launcher Icon Removal:** Tapping **Arm & Hide** disables `SetupActivity` via `PackageManager.setComponentEnabledSetting()`, removing the app icon from the home screen and app drawer.

* **FR-1.3 Admin Re-Entry:** Dialing a configurable secret code (e.g., `*#*#39473#*#*`) or sending an ADB broadcast re-enables `SetupActivity` for maintenance or reconfiguration.

### FR-2: Multi-Tier Trip Detection (Immune to Bluetooth Off)

* **FR-2.1 Primary Trigger (Car Bluetooth):** Start `TelemetryForegroundService` immediately upon `BluetoothDevice.ACTION_ACL_CONNECTED` matching the paired car MAC address (`trigger_source = AUTO_BT`).

* **FR-2.2 Fallback Trigger 1 (Activity Recognition):** If Bluetooth is turned off, subscribe to `ActivityTransitionRequest` for `DetectedActivity.IN_VEHICLE` (`ENTER` / `EXIT`) and start logging automatically (`trigger_source = AUTO_IN_VEHICLE_NO_BT`).

* **FR-2.3 Fallback Trigger 2 (Dynamic Parking Geofence):** Upon every trip end, register a 150-meter Android Geofence around the parked coordinate. Exiting the geofence wakes the service if Play Services activity transitions are delayed.

* **FR-2.4 Mid-Trip Bluetooth Disconnect Protection:** If Bluetooth disconnects while speed $> 10\text{ km/h}$, keep logging active, append a `BT_DISABLED_MID_TRIP` audit flag, and terminate the trip only when speed stays $< 3\text{ km/h}$ for 120 consecutive seconds.

### FR-3: Offline Spatial Lookup (Villages & Toll Plazas)

* **FR-3.1 Embedded Village/Town Reverse Geocoding (Gradual, Trip-Driven):** Bundle a small seed SQLite asset (`india_villages.db`, generated from open GeoNames data) limited to the home region and frequently driven routes. Lookups resolve against the local DB in `< 5 ms` without internet. The local DB grows over time instead of shipping the full India dataset:
  * A point that resolves to no village within 5 km is stored as `UNRESOLVED` in the local Room vault (never guessed).
  * When network is available, the app requests `GET /api/villages?lat=&lng=&radius_km=` (or a per-district bundle) from the backend, which serves the full GeoNames India set, and inserts the results into the local `villages` table.
  * Unresolved points are re-resolved on the next sync, so future lookups in the same area work fully offline.

* **FR-3.2 Offline Toll Geofencing & Fare Calculation:** Bundle a SQLite/JSON database (`tolls.db`) containing toll plaza coordinates (`150m` radius), highway numbers, and vehicle-class rates (`single_fee`, `return_fee`).

* **FR-3.3 24-Hour Return-Trip Discount Logic:** Automatically check local `TollCrossings` history; if the same `plaza_id` was crossed within the preceding 24 hours, log the discounted return fare (`return_fee - single_fee`) instead of the full single fare.

* **FR-3.4 Remote Tariff Updates:** Allow `WorkManager` to fetch updated `tolls.json` directly from the GitHub repository or Vercel `/api/tolls` endpoint without requiring an APK reinstall.

### FR-4: Sensor Telemetry, Safety & Optional OBD-II

* **FR-4.1 GPS & Speed Logging:** Poll `FusedLocationProviderClient` every 4 seconds (`PRIORITY_HIGH_ACCURACY`) while in a trip; compute cumulative Haversine distance, average speed, peak speed, and idle duration (`speed == 0` while engine/trip active).

* **FR-4.2 Driving Behavior & Crash Detection:** Monitor `Sensor.TYPE_LINEAR_ACCELERATION` while speed $> 10\text{ km/h}$:

  * Log harsh braking / rapid acceleration / sharp cornering events ($> 3.8\text{ m/s}^2$).

  * Trigger an immediate high-priority SOS webhook/WhatsApp alert with GPS pin if impact G-force exceeds $4.0\text{ G}$ followed by stationary state.

* **FR-4.3 Optional ELM327 Bluetooth OBD-II Module:** If an ELM327 dongle MAC is configured, connect over Bluetooth SPP during trips to poll true ECU odometer, fuel tank level (`PID 012F`), engine RPM (`PID 010C`), coolant temperature (`PID 0105`), and Diagnostic Trouble Codes (`Mode 03`).

### FR-5: Zero-UI Expense Integration

* **FR-5.1 Automated Toll Reconciliation:** Combine GPS-detected toll crossings with optional server-side parsing of owner FASTag SMS/email alerts posted to `/api/expenses`.

* **FR-5.2 Automated Fuel Capture:** Support webhook ingestion from owner UPI/card fuel merchant alerts (`IOCL`, `HPCL`, `BPCL`, `Nayara`, `Shell`) or a lightweight WhatsApp bot command (`fuel <amount> <odometer>`), reconciling against trip distance to calculate `km/L` and `₹/km`.

### FR-6: Store-and-Forward Cloud Sync & Watchdog

* **FR-6.1 Local Room Buffer:** Persist every telemetry point, toll crossing, and trip summary in an encrypted/private Room SQLite database (`synced = false`) before attempting network transmission.

* **FR-6.2 Batched Sync (`WorkManager`):** Flush unsent batches every 3 minutes during active trips (since mobile data is always on) and immediately upon trip completion, with exponential backoff on network errors.

* **FR-6.3 Daily Watchdog Heartbeat:** Send a lightweight 24-hour health ping (`battery_pct`, `location_permission_ok`, `bt_enabled`, `app_version`) to `/api/heartbeat` even when the car is parked so the owner is alerted if permissions are revoked or the app is tampered with.

### FR-7: Vercel Web Dashboard & API Backend (Next.js)

* **FR-7.1 One-Click GitHub-to-Vercel Deployment:** Hosted inside `/web-dashboard` of the GitHub monorepo using Next.js (App Router), Tailwind CSS, and an edge-compatible database (Vercel Postgres, Supabase, or Turso SQLite), with a `Deploy with Vercel` button in the README.

* **FR-7.2 Ingestion API Routes:**
  * `POST /api/telemetry`: Validates Bearer API token, deduplicates `trip_id` / `point_id`, stores raw GPS points and trip summaries, and optionally forwards notifications to WhatsApp / Google Sheets.
  * `POST /api/expenses`: Accepts parsed FASTag SMS and fuel bill payloads and auto-links them to the matching trip window.
  * `POST /api/heartbeat`: Updates device health status and triggers a warning banner if $> 24\text{ hours}$ elapse without a ping.

* **FR-7.3 Interactive Fleet & Trip Views:**
  * **Live / Last Known Status Card:** Shows current ignition/movement state, last known village/town, driver phone battery %, and daemon health badge (`Online` / `Stale` / `BT Off Warning`).
  * **Interactive Route Replay Map (MapLibre / Leaflet + OpenStreetMap):** Renders trip polylines color-coded by speed, overlaid with pins for toll plaza crossings (`₹`), harsh braking events, and start/end villages.
  * **Expense, Mileage & Rental P&L Analytics:** Charts for monthly distance (`km`), fuel efficiency (`km/L`), toll spend (`₹`), running cost (`₹/km`), and date-range filtering for rental/outstation bookings.
  * **QR Provisioning Generator:** Generates a scannable configuration QR code containing the Vercel URL and API secret so the admin can provision the Android app in seconds without typing URLs on the driver's phone.
  * **Maintenance & Document Reminders:** Tracks service countdowns (oil change, alignment) based on cumulative odometer and alerts before Insurance/PUC expiry.

## 6. Non-Functional Requirements

* **Battery Efficiency:** Zero active GPS/sensor polling when stationary/parked (`< 1%` daily standby drain); `< 4%` battery drain per hour of active driving.

* **Android OS Compliance:** Explicit `foregroundServiceType="location|connectedDevice"` declaration to satisfy Android 14/15/16 background restrictions and avoid OS runtime timeouts.

* **Foreground Notification Discretion:** Use `NotificationManager.IMPORTANCE_MIN` with a neutral system label (e.g., *"Car Audio Link Service"*) so it makes zero sound and remains collapsed at the bottom of the shade.

* **Authentication & Security:**
  * Dashboard protected via NextAuth / Clerk or password-protected admin session.
  * All mobile-to-Vercel ingestion endpoints authenticated via `Authorization: Bearer <API_SECRET>` over HTTPS.
  * Open-source repository ships with `.env.example` and zero hardcoded secrets.

## 7. Data Schema (API JSON, Database & Google Sheets)

### 7.1 `Trip_Summaries`

| Field | Type | Description | 
| ----- | ----- | ----- | 
| `trip_id` | String | Unique UUID + timestamp | 
| `date` | ISO Date | `YYYY-MM-DD` | 
| `start_time` / `end_time` | ISO Timestamp | Ignition/motion start and stop | 
| `start_village` / `end_village` | String | Offline-resolved Village, District | 
| `distance_km` | Float | Total distance traveled | 
| `duration_min` / `idle_min` | Integer | Total trip minutes and stationary idle minutes | 
| `avg_speed_kmph` / `max_speed_kmph` | Float | Average and peak speed | 
| `harsh_events` | Integer | Count of harsh braking/acceleration spikes | 
| `toll_total_inr` | Float | Sum of offline-detected toll fees for the trip | 
| `trigger_source` | Enum | `AUTO_BT`, `AUTO_IN_VEHICLE_NO_BT`, `GEOFENCE_WAKE` | 
| `audit_flags` | String | e.g., `NONE`, `BT_DISABLED_MID_TRIP`, `GPS_GAP_45S` | 

### 7.2 `Tolls_And_Expenses`

| Field | Type | Description | 
| ----- | ----- | ----- | 
| `event_id` | String | Unique event identifier | 
| `trip_id` | String | Linked trip ID (nullable for standalone fuel logs) | 
| `timestamp` | ISO Timestamp | Time of crossing or payment | 
| `category` | Enum | `TOLL_GPS`, `TOLL_FASTAG_SMS`, `FUEL` | 
| `plaza_or_vendor` | String | Toll plaza name or fuel station brand | 
| `amount_inr` | Float | Fee or fuel amount in INR | 
| `is_return_discount` | Boolean | True if 24-hour FASTag return fare applied | 
| `odometer_km` | Float | Optional ECU or manual odometer reading | 

## 8. Open-Source Monorepo Structure & Milestones

### 8.1 GitHub Repo Layout (`opencartrack`)

```
├── android-app/                  # Kotlin + Jetpack Compose (Setup UI only) + Room + WorkManager
│   ├── app/src/main/assets/      # Sample tolls.json & schema for villages.db
│   └── ...
├── web-dashboard/                # Next.js (App Router) + Tailwind + MapLibre dashboard for Vercel
│   ├── src/app/api/telemetry/    # Ingestion & deduplication webhook
│   ├── src/app/api/expenses/     # FASTag & fuel ingestion endpoint
│   ├── src/app/api/heartbeat/    # Watchdog health endpoint
│   └── src/app/(dashboard)/      # Map replay, expense charts, maintenance & QR setup UI
├── data-tools/                   # Python scripts to build offline villages.db (GeoNames) & tolls.db (OSM/NHAI)
├── integrations/
│   ├── google-apps-script/       # Optional Google Sheets sync adapter (Code.gs)
│   └── home-assistant/           # Optional MQTT / REST sensor templates
└── docs/                         # Setup guide, Vercel 1-click deploy guide & OEM battery whitelist docs
```

### 8.2 Phased Delivery Roadmap

* **Milestone 1 (Core MVP + Vercel Ingestion):** Kotlin background service, `CompanionDeviceManager` Bluetooth pairing, `IN_VEHICLE` fallback, Room offline queue, and Next.js `/api/telemetry` endpoint deployed on Vercel.

* **Milestone 2 (Offline Spatial & Tolls):** Python builder scripts for a small seed `india_villages.db` (home region only) and `tolls.db`, Haversine geofencing, 24-hour return-trip fare calculation, and the trip-driven village DB growth path (`UNRESOLVED` queue plus `/api/villages` fetch, FR-3.1).

* **Milestone 3 (Vercel Analytics UI & QR Provisioning):** Interactive MapLibre trip replay, fuel/toll P&L charts, maintenance reminders, and QR-code setup generator on the Vercel web app.

* **Milestone 4 (Stealth, Watchdog & OBD-II):** Launcher icon hiding, secret dialer code re-entry, daily health heartbeat, and optional ELM327 Bluetooth PID reader (ECU odometer, fuel level, coolant temp).