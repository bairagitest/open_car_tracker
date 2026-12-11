<div align="center">

# 🚗 OpenCarTrack

**A headless, offline-first Android telemetry daemon and fleet dashboard for a 2019 Maruti Suzuki Dzire (and any Bluetooth-equipped car).**

Trips are detected automatically, tolls are resolved offline, and everything syncs to a Next.js dashboard on Vercel.

[![Android](https://img.shields.io/badge/Android-26%2B-3DDC84?logo=android&logoColor=white)](#-android-app)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)](#-web-dashboard)
[![Kotlin](https://img.shields.io/badge/Kotlin-Compose%20%2B%20Room-7F52FF?logo=kotlin&logoColor=white)](#-android-app)
[![License](https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-blue)](#-license)

</div>

---

## ✨ Highlights

- 🔕 **Zero driver friction.** After a one-time setup, the app hides its launcher icon and runs on its own.
- 📡 **Works without signal.** Trips, tolls, and villages resolve from on-device SQLite. Data queues in Room and syncs later.
- 🛣️ **Smart toll logic.** Plaza geofencing (150 m) with NHAI-style **24-hour return-trip** fares.
- 🗺️ **Trip replay.** Speed-coded MapLibre routes with toll pins and harsh-driving markers.
- 💰 **Profit calculator.** Enter your rate per km and driver bata to see profit, using burned fuel minus user-paid fuel and return-trip tolls.
- 🔐 **Bearer-authenticated ingestion.** Every write endpoint requires an API secret.

---

## 🧭 How it works

```
┌──────────────────────── Driver's Android phone (headless) ─────────────────────────┐
│  3-tier wake-up:  Car Bluetooth (AUTO_BT)  →  IN_VEHICLE activity (no BT)           │
│                   →  150 m parking geofence watchdog                                │
│                                                                                     │
│  TelemetryService (location | connectedDevice)  →  Room vault (synced = false)     │
│  Offline spatial DBs: india_villages.db · tolls.db                                  │
│  WorkManager: SyncWorker (batched POST) · HeartbeatWorker (24 h ping)               │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        │  HTTPS + Authorization: Bearer <API_SECRET>
                                        ▼
┌──────────────────────── Vercel · Next.js (App Router) ─────────────────────────────┐
│  POST/GET /api/telemetry   trips · GPS points · toll crossings                      │
│  POST/GET /api/expenses    FASTag SMS · fuel bills (auto-linked to trips)           │
│  POST/GET /api/heartbeat   device health · stale-device warning                     │
│  Storage: Turso (libSQL) — or a local SQLite file when not configured               │
│  UI: KPI cards · route replay · ledger · profit calculator · setup QR               │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 📁 Repository layout

| Path | What's inside |
| --- | --- |
| [`android-app/`](android-app) | Kotlin + Jetpack Compose (setup UI only), Room, WorkManager, foreground service |
| [`web-dashboard/`](web-dashboard) | Next.js 15 (App Router), Tailwind CSS, MapLibre GL, libSQL |
| [`scripts/`](scripts) | `build_offline_dbs.py` builds the offline villages and tolls databases; `test_dry_run.py` verifies them |
| [`dzire-telemetry-prd.md.md`](dzire-telemetry-prd.md.md) | Product requirements (source of truth for Phase 1 and Phase 2) |
| [`claude.md`](claude.md) | Project rules and directory ownership |

---

## 📱 Android app

- **Min / target SDK:** 26 / 35 (Android 8 through 15; the PRD targets up to Android 16)
- **Foreground service:** `foregroundServiceType="location|connectedDevice"`
- **Trigger sources:** `AUTO_BT`, `AUTO_IN_VEHICLE_NO_BT`, `GEOFENCE_WAKE`
- **Admin re-entry:** dial `*#*#39473#*#*` (or send the `ACTION_UNHIDE` broadcast) to re-open setup
- **Sync:** WorkManager batches unsent trips, points, and tolls to `/api/telemetry` and marks them synced only after a 2xx response

Build a debug APK:

```bash
cd android-app
./gradlew assembleDebug
```

Run unit tests:

```bash
cd android-app
./gradlew testDebugUnitTest
```

---

## 🌐 Web dashboard

Run it locally:

```bash
cd web-dashboard
npm install
npm run dev          # http://localhost:3000
```

With no environment variables set, the dashboard shows **demo data** so you can explore the UI right away.

Production build:

```bash
cd web-dashboard
npm run build
```

### Environment variables

Copy `web-dashboard/.env.example` to `.env.local` and fill in:

| Variable | Required | Purpose |
| --- | --- | --- |
| `API_SECRET` | Yes (for ingestion) | Bearer token that the phone sends. Generate with `openssl rand -hex 32`. |
| `TURSO_DATABASE_URL` | No | Turso / libSQL URL. Recommended on Vercel. |
| `TURSO_AUTH_TOKEN` | No | Token for the Turso database above. |

Without `TURSO_DATABASE_URL`, the app uses a local SQLite file (`./data/telemetry.db`, or `/tmp/telemetry.db` on Vercel).

### API

All `POST` routes require `Authorization: Bearer <API_SECRET>`.

| Method | Route | Description |
| --- | --- | --- |
| `POST` | `/api/telemetry` | Batch of `trips`, `points`, and `tolls` from one device. Idempotent on `trip_id`, `point_id`, and `event_id`. |
| `GET` | `/api/telemetry` | Dashboard data. Optional `trip_id`, `from`, `to` filters. |
| `POST` | `/api/expenses` | FASTag SMS or fuel bill entries. Auto-linked to the matching trip window. |
| `GET` | `/api/expenses` | Expense ledger. |
| `POST` | `/api/heartbeat` | Daily device health (`battery_pct`, `location_permission_ok`, `bt_enabled`, `app_version`). |
| `GET` | `/api/heartbeat` | Latest status and an `Online` / `Stale` / `BT Off Warning` badge. |

Example trip sync:

```bash
curl -X POST https://your-app.vercel.app/api/telemetry \
  -H "Authorization: Bearer $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"device_id":"dzire-001","trips":[],"points":[],"tolls":[]}'
```

---

## 🗺️ Offline spatial data

The phone never needs the internet to name a village or charge a toll.

```bash
# Built-in seed dataset (Odisha focus), no network needed
python3 scripts/build_offline_dbs.py --out-dir android-app/app/src/main/assets

# Verify schemas, spatial queries, and toll matching
python3 scripts/test_dry_run.py
```

Real data can be ingested with `--geonames <IN.txt|IN.zip>` (GeoNames India) and `--tolls <file.csv|json|geojson>` (NHAI plaza list). Python 3.8+ standard library only.

> **Village coverage grows over time.** The bundled DB is a small home-region seed. Points that resolve to no village are queued as `UNRESOLVED`, and the app fetches nearby places from the backend when online. See FR-3.1 in the PRD.

---

## 💰 Trip profit model

Enter a **price per km** and a **driver bata** in the dashboard widget. The numbers are:

| Line | Formula |
| --- | --- |
| Revenue | total km × price per km |
| Our fuel cost | (km ÷ km/L) × ₹102/L − fuel the user paid for (floored at 0) |
| Return-trip tolls | tolls flagged as 24-hour return fares (we pay these) |
| Driver bata | bata × trips over 200 km |
| **Profit** | revenue − our fuel − return tolls − bata |

Single-side tolls are collected from the customer and are not a cost. Each fuel entry carries a `paid_by` flag (`user` or `us`).

---

## 🔐 Security

- All ingestion endpoints are protected by a Bearer token over HTTPS.
- Secrets live in environment variables. The repository contains **no** hardcoded credentials.
- Foreground notifications use `IMPORTANCE_MIN` with a neutral label.
- Trip and fuel data stays on your own Vercel and Turso instance.

---

## 🛠️ Tech stack

**Android:** Kotlin · Jetpack Compose · Room (KSP) · WorkManager · Google Play Services Location · OkHttp · Gson · ZXing

**Web:** Next.js 15 · React 19 · Tailwind CSS · MapLibre GL · libSQL / Turso · lucide-react · qrcode

**Data tools:** Python 3 standard library (`sqlite3`, `csv`, `json`, `zipfile`)

---

## 🗺️ Roadmap

- [x] **M1:** Core service, Bluetooth and activity triggers, Room queue, `/api/telemetry`
- [x] **M2:** Offline villages and tolls, Haversine geofencing, 24-hour return-trip fares
- [x] **M3:** Route replay, KPI and P&L views, setup QR generator, profit calculator
- [ ] **M4:** Stealth hardening, watchdog heartbeat, ELM327 OBD-II reader

Full requirements are in [`dzire-telemetry-prd.md.md`](dzire-telemetry-prd.md.md).

---

## 🤝 Contributing

1. Fork the repository and create a branch.
2. Keep changes inside the directory you own (see [`claude.md`](claude.md)).
3. Run the checks before opening a pull request:
   ```bash
   (cd android-app && ./gradlew assembleDebug)
   (cd web-dashboard && npm run build)
   python3 scripts/test_dry_run.py
   ```

---

## 📄 License

Open source under **MIT / Apache-2.0**. Distributed as signed APKs via GitHub Releases, not the Play Store.

---

<div align="center">

**Built for fleet owners who want their car's data without a subscription.**

</div>
