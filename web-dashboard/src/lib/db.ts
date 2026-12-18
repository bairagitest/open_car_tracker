import fs from "fs";
import path from "path";
import { createClient, type Client, type InValue } from "@libsql/client";
import { getDemoData } from "./demo-data";
import { normalizeRegNo } from "./vehicle";
import type {
  VehicleStatus,
  DashboardKPIs,
  ExpenseCategory,
  ExpenseRecord,
  HealthBadgeStatus,
  HeartbeatPayload,
  HeartbeatStatusResponse,
  TelemetryDashboardResponse,
  TelemetryIngestPayload,
  TelemetryPoint,
  TriggerSource,
  TripSummary,
} from "./types";

const REFERENCE_PETROL_INR_PER_LITER = 102;

/** Demo seed data is for local development only. Production shows real data or an empty state. */
const DEMO_ENABLED = !process.env.VERCEL && process.env.DASHBOARD_DEMO !== "0";

/** Rows created by scripts/seed_month_trips.ts or the phone's debug simulator. */
const TRIP_TEST_FILTER = "trip_id NOT LIKE 'seed-%' AND trip_id NOT LIKE 'debug-sim-%'";
const EXPENSE_TEST_FILTER =
  "event_id NOT LIKE 'seed-%' AND (trip_id IS NULL OR trip_id NOT LIKE 'debug-sim-%')";
const STALE_THRESHOLD_HOURS = 24;

let clientInstance: Client | null = null;
let schemaReadyPromise: Promise<void> | null = null;

function getClient(): Client {
  if (clientInstance) return clientInstance;

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    clientInstance = createClient({
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
    return clientInstance;
  }

  const dbPath = process.env.VERCEL
    ? "/tmp/opencartrack-telemetry.db"
    : path.join(process.cwd(), "data", "telemetry.db");

  if (!process.env.VERCEL) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  clientInstance = createClient({
    url: `file:${dbPath}`,
  });
  return clientInstance;
}

async function ensureSchema(): Promise<Client> {
  const client = getClient();
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await client.batch(
        [
          `CREATE TABLE IF NOT EXISTS trips (
            trip_id TEXT PRIMARY KEY,
            device_id TEXT NOT NULL,
            date TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT,
            start_village TEXT NOT NULL,
            end_village TEXT NOT NULL,
            distance_km REAL NOT NULL DEFAULT 0,
            duration_min INTEGER NOT NULL DEFAULT 0,
            idle_min INTEGER NOT NULL DEFAULT 0,
            avg_speed_kmph REAL NOT NULL DEFAULT 0,
            max_speed_kmph REAL NOT NULL DEFAULT 0,
            harsh_events INTEGER NOT NULL DEFAULT 0,
            toll_total_inr REAL NOT NULL DEFAULT 0,
            trigger_source TEXT NOT NULL,
            audit_flags TEXT NOT NULL DEFAULT 'NONE',
            created_at TEXT NOT NULL
          )`,
          `CREATE TABLE IF NOT EXISTS points (
            point_id TEXT PRIMARY KEY,
            trip_id TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            speed_kmph REAL NOT NULL DEFAULT 0,
            bearing REAL NOT NULL DEFAULT 0,
            is_harsh_event INTEGER NOT NULL DEFAULT 0,
            harsh_type TEXT,
            village_name TEXT
          )`,
          `CREATE INDEX IF NOT EXISTS idx_points_trip_ts ON points (trip_id, timestamp)`,
          `CREATE TABLE IF NOT EXISTS expenses (
            event_id TEXT PRIMARY KEY,
            trip_id TEXT,
            plaza_id TEXT,
            timestamp TEXT NOT NULL,
            category TEXT NOT NULL,
            plaza_or_vendor TEXT NOT NULL,
            amount_inr REAL NOT NULL DEFAULT 0,
            is_return_discount INTEGER NOT NULL DEFAULT 0,
            odometer_km REAL,
            paid_by TEXT
          )`,
          `CREATE INDEX IF NOT EXISTS idx_expenses_ts ON expenses (timestamp)`,
          `CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses (trip_id)`,
          `CREATE TABLE IF NOT EXISTS heartbeats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            device_id TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            battery_pct INTEGER NOT NULL,
            location_permission_ok INTEGER NOT NULL,
            bt_enabled INTEGER NOT NULL,
            app_version TEXT NOT NULL,
            received_at TEXT NOT NULL
          )`,
          `CREATE TABLE IF NOT EXISTS vehicles (
            reg_no TEXT PRIMARY KEY,
            setup_at TEXT NOT NULL,
            device_id TEXT,
            last_sync_at TEXT
          )`,
          `CREATE INDEX IF NOT EXISTS idx_heartbeats_ts ON heartbeats (timestamp DESC, id DESC)`,
        ],
        "write"
      );
      // Migrate databases created before paid_by existed (SQLite has no ADD COLUMN IF NOT EXISTS).
      const expCols = await client.execute("PRAGMA table_info(expenses)");
      if (!expCols.rows.some((r) => String(r.name) === "paid_by")) {
        await client.execute("ALTER TABLE expenses ADD COLUMN paid_by TEXT");
      }
      // Vehicle registration number, so one dashboard can show several cars.
      if (!expCols.rows.some((r) => String(r.name) === "vehicle_reg_no")) {
        await client.execute("ALTER TABLE expenses ADD COLUMN vehicle_reg_no TEXT");
      }
      const vehCols = await client.execute("PRAGMA table_info(vehicles)");
      for (const [col, type] of [
        ["rate_per_km", "REAL"],
        ["mileage_kmpl", "REAL"],
        ["home_lat", "REAL"],
        ["home_lng", "REAL"],
      ] as const) {
        if (!vehCols.rows.some((r) => String(r.name) === col)) {
          await client.execute(`ALTER TABLE vehicles ADD COLUMN ${col} ${type}`);
        }
      }
      const tripCols = await client.execute("PRAGMA table_info(trips)");
      if (!tripCols.rows.some((r) => String(r.name) === "vehicle_reg_no")) {
        await client.execute("ALTER TABLE trips ADD COLUMN vehicle_reg_no TEXT");
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
  return client;
}

async function hasAnyRealData(client: Client): Promise<boolean> {
  const res = await client.execute(`
    SELECT
      (SELECT COUNT(*) FROM trips) AS trip_count,
      (SELECT COUNT(*) FROM expenses) AS expense_count,
      (SELECT COUNT(*) FROM heartbeats) AS heartbeat_count
  `);
  const row = res.rows[0];
  const tripCount = Number(row?.trip_count ?? 0);
  const expenseCount = Number(row?.expense_count ?? 0);
  const heartbeatCount = Number(row?.heartbeat_count ?? 0);
  return tripCount + expenseCount + heartbeatCount > 0;
}

async function findMatchingTripId(
  client: Client,
  timestampIso: string
): Promise<string | null> {
  const exactRes = await client.execute({
    sql: `SELECT trip_id FROM trips
          WHERE start_time <= ? AND (end_time IS NULL OR end_time >= ?)
          ORDER BY start_time DESC
          LIMIT 1`,
    args: [timestampIso, timestampIso],
  });
  if (exactRes.rows.length > 0) {
    return String(exactRes.rows[0].trip_id);
  }

  // Fallback: match closest trip within +/- 30 minutes of trip window
  const targetMs = Date.parse(timestampIso);
  if (Number.isNaN(targetMs)) return null;

  const tripsRes = await client.execute(
    `SELECT trip_id, start_time, end_time FROM trips ORDER BY start_time DESC LIMIT 50`
  );
  const windowMs = 30 * 60 * 1000;
  let bestTripId: string | null = null;
  let bestDiff = Infinity;

  for (const row of tripsRes.rows) {
    const startMs = Date.parse(String(row.start_time));
    const endMs = row.end_time ? Date.parse(String(row.end_time)) : startMs + 3600 * 1000;
    if (Number.isNaN(startMs)) continue;

    let diff = 0;
    if (targetMs < startMs) diff = startMs - targetMs;
    else if (targetMs > endMs) diff = targetMs - endMs;

    if (diff <= windowMs && diff < bestDiff) {
      bestDiff = diff;
      bestTripId = String(row.trip_id);
    }
  }
  return bestTripId;
}

export async function ingestTelemetry(
  payload: TelemetryIngestPayload
): Promise<{
  trips_processed: number;
  points_inserted: number;
  tolls_inserted: number;
}> {
  const client = await ensureSchema();
  const deviceId = payload.device_id || "unknown-device";
  const vehicleRegNo = normalizeRegNo(payload.vehicle_reg_no);
  const nowIso = new Date().toISOString();

  const trips = Array.isArray(payload.trips) ? payload.trips : [];
  const points = Array.isArray(payload.points) ? payload.points : [];
  const tolls = Array.isArray(payload.tolls) ? payload.tolls : [];

  const statements: Array<{ sql: string; args: InValue[] }> = [];

  for (const t of trips) {
    if (!t.trip_id) continue;
    statements.push({
      sql: `INSERT INTO trips (
        trip_id, device_id, date, start_time, end_time,
        start_village, end_village, distance_km, duration_min, idle_min,
        avg_speed_kmph, max_speed_kmph, harsh_events, toll_total_inr,
        trigger_source, audit_flags, created_at, vehicle_reg_no
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(trip_id) DO UPDATE SET
        device_id = excluded.device_id,
        vehicle_reg_no = COALESCE(excluded.vehicle_reg_no, trips.vehicle_reg_no),
        date = excluded.date,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        start_village = excluded.start_village,
        end_village = excluded.end_village,
        distance_km = excluded.distance_km,
        duration_min = excluded.duration_min,
        idle_min = excluded.idle_min,
        avg_speed_kmph = excluded.avg_speed_kmph,
        max_speed_kmph = excluded.max_speed_kmph,
        harsh_events = excluded.harsh_events,
        toll_total_inr = excluded.toll_total_inr,
        trigger_source = excluded.trigger_source,
        audit_flags = excluded.audit_flags`,
      args: [
        t.trip_id,
        deviceId,
        t.date,
        t.start_time,
        t.end_time ?? null,
        t.start_village ?? "",
        t.end_village ?? "",
        Number(t.distance_km ?? 0),
        Math.round(Number(t.duration_min ?? 0)),
        Math.round(Number(t.idle_min ?? 0)),
        Number(t.avg_speed_kmph ?? 0),
        Number(t.max_speed_kmph ?? 0),
        Math.round(Number(t.harsh_events ?? 0)),
        Number(t.toll_total_inr ?? 0),
        t.trigger_source ?? "AUTO_BT",
        t.audit_flags ?? "NONE",
        nowIso,
        normalizeRegNo(t.vehicle_reg_no) ?? vehicleRegNo,
      ],
    });
  }

  let pointsInserted = 0;
  for (const p of points) {
    if (!p.point_id || !p.trip_id) continue;
    statements.push({
      sql: `INSERT OR IGNORE INTO points (
        point_id, trip_id, timestamp, lat, lng, speed_kmph, bearing,
        is_harsh_event, harsh_type, village_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        p.point_id,
        p.trip_id,
        p.timestamp,
        Number(p.lat),
        Number(p.lng),
        Number(p.speed_kmph ?? 0),
        Number(p.bearing ?? 0),
        p.is_harsh_event ? 1 : 0,
        p.harsh_type ?? null,
        p.village_name ?? null,
      ],
    });
    pointsInserted++;
  }

  // A device reporting its car number marks that vehicle as set up and live.
  if (vehicleRegNo) {
    statements.push({
      sql: `INSERT INTO vehicles (reg_no, setup_at, device_id, last_sync_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(reg_no) DO UPDATE SET
              device_id = excluded.device_id,
              last_sync_at = excluded.last_sync_at`,
      args: [vehicleRegNo, nowIso, deviceId, nowIso],
    });
  }

  const home = payload.home;
  if (vehicleRegNo && home && Number.isFinite(home.lat) && Number.isFinite(home.lng)) {
    statements.push({
      sql: `UPDATE vehicles SET home_lat = ?, home_lng = ? WHERE reg_no = ?`,
      args: [Number(home.lat), Number(home.lng), vehicleRegNo],
    });
  }

  // Backfill: a device that now reports its car number also claims its earlier untagged trips and tolls.
  if (vehicleRegNo) {
    statements.push({
      sql: `UPDATE trips SET vehicle_reg_no = ? WHERE device_id = ? AND vehicle_reg_no IS NULL`,
      args: [vehicleRegNo, deviceId],
    });
    statements.push({
      sql: `UPDATE expenses SET vehicle_reg_no = ? WHERE vehicle_reg_no IS NULL
              AND trip_id IN (SELECT trip_id FROM trips WHERE device_id = ? AND vehicle_reg_no = ?)`,
      args: [vehicleRegNo, deviceId, vehicleRegNo],
    });
  }

  if (statements.length > 0) {
    await client.batch(statements, "write");
  }

  let tollsInserted = 0;
  for (const toll of tolls) {
    if (!toll.event_id) continue;
    const resolvedTripId =
      toll.trip_id ?? (await findMatchingTripId(client, toll.timestamp));
    const res = await client.execute({
      sql: `INSERT OR IGNORE INTO expenses (
        event_id, trip_id, plaza_id, timestamp, category,
        plaza_or_vendor, amount_inr, is_return_discount, odometer_km, paid_by,
        vehicle_reg_no
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        toll.event_id,
        resolvedTripId,
        toll.plaza_id ?? null,
        toll.timestamp,
        toll.category ?? "TOLL_GPS",
        toll.plaza_or_vendor ?? "Unknown Plaza",
        Number(toll.amount_inr ?? 0),
        toll.is_return_discount ? 1 : 0,
        toll.odometer_km !== null && toll.odometer_km !== undefined
          ? Number(toll.odometer_km)
          : null,
        null,
        vehicleRegNo,
      ],
    });
    tollsInserted += res.rowsAffected;
  }

  return {
    trips_processed: trips.length,
    points_inserted: pointsInserted,
    tolls_inserted: tollsInserted,
  };
}

export async function ingestExpenses(
  items: ExpenseRecord[]
): Promise<{ inserted: number; auto_linked: number }> {
  const client = await ensureSchema();
  let inserted = 0;
  let autoLinked = 0;

  for (const item of items) {
    if (!item.event_id) continue;
    let resolvedTripId = item.trip_id ?? null;
    if (!resolvedTripId && item.timestamp) {
      resolvedTripId = await findMatchingTripId(client, item.timestamp);
      if (resolvedTripId) autoLinked++;
    }

    const res = await client.execute({
      sql: `INSERT OR IGNORE INTO expenses (
        event_id, trip_id, plaza_id, timestamp, category,
        plaza_or_vendor, amount_inr, is_return_discount, odometer_km, paid_by,
        vehicle_reg_no
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        item.event_id,
        resolvedTripId,
        item.plaza_id ?? null,
        item.timestamp,
        item.category,
        item.plaza_or_vendor,
        Number(item.amount_inr ?? 0),
        item.is_return_discount ? 1 : 0,
        item.odometer_km !== null && item.odometer_km !== undefined
          ? Number(item.odometer_km)
          : null,
        item.paid_by === "user" ? "user" : "us",
        normalizeRegNo(item.vehicle_reg_no),
      ],
    });
    inserted += res.rowsAffected;
  }

  return { inserted, auto_linked: autoLinked };
}

/**
 * Marks a car as set up from the dashboard (QR generated with its registration number).
 * Keeps the original setup time on repeat calls.
 */
export async function registerVehicle(
  regNo: string,
  opts: { rate?: number | null; mileage?: number | null } = {}
): Promise<void> {
  const client = await ensureSchema();
  await client.execute({
    sql: `INSERT INTO vehicles (reg_no, setup_at, rate_per_km, mileage_kmpl) VALUES (?, ?, ?, ?)
          ON CONFLICT(reg_no) DO UPDATE SET
            rate_per_km = COALESCE(excluded.rate_per_km, vehicles.rate_per_km),
            mileage_kmpl = COALESCE(excluded.mileage_kmpl, vehicles.mileage_kmpl)`,
    args: [regNo, new Date().toISOString(), opts.rate ?? null, opts.mileage ?? null],
  });
}

export async function ingestHeartbeat(payload: HeartbeatPayload): Promise<void> {
  const client = await ensureSchema();
  await client.execute({
    sql: `INSERT INTO heartbeats (
      device_id, timestamp, battery_pct, location_permission_ok, bt_enabled, app_version, received_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      payload.device_id,
      payload.timestamp,
      Math.round(Number(payload.battery_pct)),
      payload.location_permission_ok ? 1 : 0,
      payload.bt_enabled ? 1 : 0,
      payload.app_version ?? "1.0.0",
      new Date().toISOString(),
    ],
  });
}

function buildHeartbeatStatus(
  heartbeat: HeartbeatPayload | null,
  isDemo: boolean
): HeartbeatStatusResponse {
  if (!heartbeat) {
    return {
      heartbeat: null,
      is_stale: true,
      hours_since_last: null,
      status_label: "Stale",
      is_demo: isDemo,
    };
  }

  const parsedMs = Date.parse(heartbeat.timestamp);
  const hoursSince = Number.isNaN(parsedMs)
    ? null
    : Math.max(0, (Date.now() - parsedMs) / (3600 * 1000));
  const isStale = hoursSince === null || hoursSince > STALE_THRESHOLD_HOURS;

  let statusLabel: HealthBadgeStatus = "Online";
  if (isStale) {
    statusLabel = "Stale";
  } else if (!heartbeat.location_permission_ok) {
    statusLabel = "Permission Alert";
  } else if (!heartbeat.bt_enabled) {
    statusLabel = "BT Off Warning";
  }

  return {
    heartbeat,
    is_stale: isStale,
    hours_since_last:
      hoursSince !== null ? Math.round(hoursSince * 10) / 10 : null,
    status_label: statusLabel,
    is_demo: isDemo,
  };
}

export async function getHeartbeatStatus(): Promise<HeartbeatStatusResponse> {
  const client = await ensureSchema();
  const hasReal = await hasAnyRealData(client);
  if (!hasReal && DEMO_ENABLED) {
    const demo = getDemoData();
    return buildHeartbeatStatus(demo.heartbeat, true);
  }

  const res = await client.execute(
    `SELECT device_id, timestamp, battery_pct, location_permission_ok, bt_enabled, app_version
     FROM heartbeats
     ORDER BY timestamp DESC, id DESC
     LIMIT 1`
  );

  if (res.rows.length === 0) {
    return buildHeartbeatStatus(null, false);
  }

  const row = res.rows[0];
  return buildHeartbeatStatus(
    {
      device_id: String(row.device_id),
      timestamp: String(row.timestamp),
      battery_pct: Number(row.battery_pct),
      location_permission_ok: Boolean(Number(row.location_permission_ok)),
      bt_enabled: Boolean(Number(row.bt_enabled)),
      app_version: String(row.app_version),
    },
    false
  );
}

function computeKPIs(
  trips: TripSummary[],
  expenses: ExpenseRecord[],
  points: TelemetryPoint[],
  mileageOverride: number | null = null
): DashboardKPIs {
  const totalDistanceKm = trips.reduce(
    (sum, t) => sum + Number(t.distance_km || 0),
    0
  );
  const harshEventsTotal = trips.reduce(
    (sum, t) => sum + Number(t.harsh_events || 0),
    0
  );

  const tollExpenses = expenses.filter(
    (e) => e.category === "TOLL_GPS" || e.category === "TOLL_FASTAG_SMS"
  );
  const fuelExpenses = expenses.filter((e) => e.category === "FUEL");

  const tollSpendFromLedger = tollExpenses.reduce(
    (sum, e) => sum + Number(e.amount_inr || 0),
    0
  );
  const tollSpendFromTrips = trips.reduce(
    (sum, t) => sum + Number(t.toll_total_inr || 0),
    0
  );
  const tollSpendInr =
    tollExpenses.length > 0 ? tollSpendFromLedger : tollSpendFromTrips;

  const fuelSpendInr = fuelExpenses.reduce(
    (sum, e) => sum + Number(e.amount_inr || 0),
    0
  );

  const returnDiscountsCount = expenses.filter(
    (e) => e.is_return_discount
  ).length;

  // Estimate fuel efficiency (km/L):
  // Prefer odometer span across fuel refills if >= 2 fuel logs carry odometer_km,
  // otherwise compare total logged trip distance against fuel spend at reference price.
  let fuelEfficiencyKmpl: number | null = null;
  let fuelEfficiencyNote = "Awaiting fuel logs";

  const fuelWithOdo = fuelExpenses
    .filter((f) => f.odometer_km !== null && Number(f.odometer_km) > 0)
    .sort((a, b) => Number(a.odometer_km) - Number(b.odometer_km));

  if (fuelWithOdo.length >= 2) {
    const odoSpan =
      Number(fuelWithOdo[fuelWithOdo.length - 1].odometer_km) -
      Number(fuelWithOdo[0].odometer_km);
    const fuelSinceFirstInr = fuelWithOdo
      .slice(1)
      .reduce((sum, f) => sum + Number(f.amount_inr || 0), 0);
    const estLiters = fuelSinceFirstInr / REFERENCE_PETROL_INR_PER_LITER;
    if (odoSpan > 0 && estLiters > 0) {
      fuelEfficiencyKmpl = Math.round((odoSpan / estLiters) * 10) / 10;
      fuelEfficiencyNote = `Odometer span (${Math.round(odoSpan)} km @ ₹${REFERENCE_PETROL_INR_PER_LITER}/L)`;
    }
  } else if (totalDistanceKm > 0 && fuelSpendInr > 0) {
    const estLiters = fuelSpendInr / REFERENCE_PETROL_INR_PER_LITER;
    fuelEfficiencyKmpl = Math.round((totalDistanceKm / estLiters) * 10) / 10;
    fuelEfficiencyNote = `Est. @ ₹${REFERENCE_PETROL_INR_PER_LITER}/L`;
  }

  if (mileageOverride && mileageOverride > 0) {
    fuelEfficiencyKmpl = mileageOverride;
    fuelEfficiencyNote = "From vehicle setup";
  }

  // Our fuel cost (confirmed model):
  //   burned litres = trip km / km-per-L, valued at reference ₹/L,
  //   minus fuel the user paid for. Fuel left in the tank at trip start is not counted.
  // Falls back to fuel entries marked "us" when no km/L estimate exists.
  const userPaidFuelInr = fuelExpenses
    .filter((f) => f.paid_by === "user")
    .reduce((sum, f) => sum + Number(f.amount_inr || 0), 0);
  let ourFuelCostInr: number;
  if (fuelEfficiencyKmpl !== null && fuelEfficiencyKmpl > 0) {
    const burnedLiters = totalDistanceKm / fuelEfficiencyKmpl;
    const burnedCostInr = burnedLiters * REFERENCE_PETROL_INR_PER_LITER;
    ourFuelCostInr = Math.max(0, burnedCostInr - userPaidFuelInr);
  } else {
    ourFuelCostInr = Math.max(0, fuelSpendInr - userPaidFuelInr);
  }

  // Return-trip tolls are paid by us; single-side tolls are collected from the customer.
  const returnTollCostInr = tollExpenses
    .filter((e) => e.is_return_discount)
    .reduce((sum, e) => sum + Number(e.amount_inr || 0), 0);

  const runningCostPerKm =
    totalDistanceKm > 0
      ? Math.round(
          ((ourFuelCostInr + returnTollCostInr) / totalDistanceKm) * 100
        ) / 100
      : null;

  const latestTrip = trips[0];
  const latestPoint = points[points.length - 1];
  const lastKnownVillage =
    latestTrip?.end_village ||
    latestPoint?.village_name ||
    latestTrip?.start_village ||
    "Unknown";

  const lastTripTime = latestTrip
    ? latestTrip.end_time ?? latestTrip.start_time
    : null;

  return {
    total_distance_km: Math.round(totalDistanceKm * 10) / 10,
    total_trips: trips.length,
    fuel_efficiency_kmpl: fuelEfficiencyKmpl,
    fuel_efficiency_note: fuelEfficiencyNote,
    running_cost_per_km: runningCostPerKm,
    toll_spend_inr: Math.round(tollSpendInr * 100) / 100,
    fuel_spend_inr: Math.round(fuelSpendInr * 100) / 100,
    our_fuel_cost_inr: Math.round(ourFuelCostInr * 100) / 100,
    return_toll_cost_inr: Math.round(returnTollCostInr * 100) / 100,
    return_discounts_count: returnDiscountsCount,
    harsh_events_total: harshEventsTotal,
    last_known_village: lastKnownVillage,
    last_trip_time: lastTripTime,
  };
}

function inDateRange(isoOrDate: string, from?: string, to?: string): boolean {
  const day = isoOrDate.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export async function getDashboardTelemetry(options?: {
  tripId?: string;
  from?: string;
  to?: string;
  vehicle?: string | null;
  includeTest?: boolean;
}): Promise<TelemetryDashboardResponse> {
  const client = await ensureSchema();
  const hasReal = await hasAnyRealData(client);
  const vehicle = normalizeRegNo(options?.vehicle ?? null);

  if (!hasReal && DEMO_ENABLED) {
    const demo = getDemoData();
    const filteredTrips = demo.trips.filter((t) =>
      inDateRange(t.date, options?.from, options?.to)
    );
    const filteredExpenses = demo.expenses.filter((e) =>
      inDateRange(e.timestamp, options?.from, options?.to)
    );
    const selectedTripId =
      options?.tripId && filteredTrips.some((t) => t.trip_id === options.tripId)
        ? options.tripId
        : filteredTrips[0]?.trip_id ?? null;

    const selectedPoints = selectedTripId
      ? demo.points.filter((p) => p.trip_id === selectedTripId)
      : [];

    const heartbeat = buildHeartbeatStatus(demo.heartbeat, true);
    const kpis = computeKPIs(filteredTrips, filteredExpenses, selectedPoints);

    return {
      trips: filteredTrips,
      points: selectedPoints,
      selected_trip_id: selectedTripId,
      expenses: filteredExpenses,
      kpis,
      heartbeat,
      is_demo: true,
      vehicles: [],
      selected_vehicle: null,
      vehicle_status: null,
    };
  }

  const tripFilters: string[] = [];
  const tripArgs: InValue[] = [];
  if (vehicle) {
    tripFilters.push("vehicle_reg_no = ?");
    tripArgs.push(vehicle);
  }
  if (!options?.includeTest) {
    tripFilters.push(TRIP_TEST_FILTER);
  }
  if (options?.from) {
    tripFilters.push("date >= ?");
    tripArgs.push(options.from);
  }
  if (options?.to) {
    tripFilters.push("date <= ?");
    tripArgs.push(options.to);
  }
  const tripWhere =
    tripFilters.length > 0 ? `WHERE ${tripFilters.join(" AND ")}` : "";

  const tripsRes = await client.execute({
    sql: `SELECT trips.*,
            (SELECT printf('%.5f,%.5f', lat, lng) FROM points WHERE points.trip_id = trips.trip_id ORDER BY timestamp ASC LIMIT 1) AS start_coords,
            (SELECT printf('%.5f,%.5f', lat, lng) FROM points WHERE points.trip_id = trips.trip_id ORDER BY timestamp DESC LIMIT 1) AS end_coords
          FROM trips ${tripWhere} ORDER BY start_time DESC LIMIT 100`,
    args: tripArgs,
  });

  const trips: TripSummary[] = tripsRes.rows.map((row) => ({
    trip_id: String(row.trip_id),
    device_id: String(row.device_id),
    vehicle_reg_no: row.vehicle_reg_no ? String(row.vehicle_reg_no) : null,
    start_coords: row.start_coords ? String(row.start_coords) : null,
    end_coords: row.end_coords ? String(row.end_coords) : null,
    date: String(row.date),
    start_time: String(row.start_time),
    end_time: row.end_time ? String(row.end_time) : null,
    start_village: String(row.start_village),
    end_village: String(row.end_village),
    distance_km: Number(row.distance_km),
    duration_min: Number(row.duration_min),
    idle_min: Number(row.idle_min),
    avg_speed_kmph: Number(row.avg_speed_kmph),
    max_speed_kmph: Number(row.max_speed_kmph),
    harsh_events: Number(row.harsh_events),
    toll_total_inr: Number(row.toll_total_inr),
    trigger_source: String(row.trigger_source) as TriggerSource,
    audit_flags: String(row.audit_flags),
  }));

  const selectedTripId =
    options?.tripId && trips.some((t) => t.trip_id === options.tripId)
      ? options.tripId
      : trips[0]?.trip_id ?? null;

  let points: TelemetryPoint[] = [];
  if (selectedTripId) {
    const pointsRes = await client.execute({
      sql: `SELECT * FROM points WHERE trip_id = ? ORDER BY timestamp ASC`,
      args: [selectedTripId],
    });
    points = pointsRes.rows.map((row) => ({
      point_id: String(row.point_id),
      trip_id: String(row.trip_id),
      timestamp: String(row.timestamp),
      lat: Number(row.lat),
      lng: Number(row.lng),
      speed_kmph: Number(row.speed_kmph),
      bearing: Number(row.bearing),
      is_harsh_event: Boolean(Number(row.is_harsh_event)),
      harsh_type: row.harsh_type ? String(row.harsh_type) : null,
      village_name: row.village_name ? String(row.village_name) : null,
    }));
  }

  const expFilters: string[] = [];
  const expArgs: InValue[] = [];
  if (vehicle) {
    expFilters.push("vehicle_reg_no = ?");
    expArgs.push(vehicle);
  }
  if (!options?.includeTest) {
    expFilters.push(EXPENSE_TEST_FILTER);
  }
  if (options?.from) {
    expFilters.push("substr(timestamp, 1, 10) >= ?");
    expArgs.push(options.from);
  }
  if (options?.to) {
    expFilters.push("substr(timestamp, 1, 10) <= ?");
    expArgs.push(options.to);
  }
  const expWhere =
    expFilters.length > 0 ? `WHERE ${expFilters.join(" AND ")}` : "";

  const expRes = await client.execute({
    sql: `SELECT * FROM expenses ${expWhere} ORDER BY timestamp DESC LIMIT 200`,
    args: expArgs,
  });

  const expenses: ExpenseRecord[] = expRes.rows.map((row) => ({
    event_id: String(row.event_id),
    trip_id: row.trip_id ? String(row.trip_id) : null,
    plaza_id: row.plaza_id ? String(row.plaza_id) : null,
    timestamp: String(row.timestamp),
    category: String(row.category) as ExpenseCategory,
    plaza_or_vendor: String(row.plaza_or_vendor),
    amount_inr: Number(row.amount_inr),
    is_return_discount: Boolean(Number(row.is_return_discount)),
    odometer_km:
      row.odometer_km !== null && row.odometer_km !== undefined
        ? Number(row.odometer_km)
        : null,
    paid_by: row.paid_by === "user" ? "user" : "us",
    vehicle_reg_no: row.vehicle_reg_no ? String(row.vehicle_reg_no) : null,
  }));

  const vehiclesRes = await client.execute(
    `SELECT DISTINCT v AS vehicle FROM (
       SELECT vehicle_reg_no AS v FROM trips
       UNION
       SELECT vehicle_reg_no AS v FROM expenses
       UNION
       SELECT reg_no AS v FROM vehicles
     ) WHERE v IS NOT NULL ORDER BY v`
  );

  let vehicleStatus: VehicleStatus | null = null;
  if (vehicle) {
    const setupRes = await client.execute({
      sql: `SELECT setup_at, device_id, last_sync_at, rate_per_km, mileage_kmpl, home_lat, home_lng
            FROM vehicles WHERE reg_no = ?`,
      args: [vehicle],
    });
    const countRes = await client.execute({
      sql: `SELECT COUNT(*) AS n FROM trips WHERE vehicle_reg_no = ?`,
      args: [vehicle],
    });
    const setup = setupRes.rows[0];
    vehicleStatus = {
      reg_no: vehicle,
      setup_at: setup ? String(setup.setup_at) : null,
      device_id: setup?.device_id ? String(setup.device_id) : null,
      last_sync_at: setup?.last_sync_at ? String(setup.last_sync_at) : null,
      trip_count: Number(countRes.rows[0]?.n ?? 0),
      rate_per_km: setup?.rate_per_km != null ? Number(setup.rate_per_km) : null,
      mileage_kmpl: setup?.mileage_kmpl != null ? Number(setup.mileage_kmpl) : null,
      home:
        setup?.home_lat != null && setup?.home_lng != null
          ? { lat: Number(setup.home_lat), lng: Number(setup.home_lng) }
          : null,
    };
  }
  const vehicles = vehiclesRes.rows.map((row) => String(row.vehicle));

  const heartbeat = await getHeartbeatStatus();
  const kpis = computeKPIs(trips, expenses, points, vehicleStatus?.mileage_kmpl ?? null);

  return {
    trips,
    points,
    selected_trip_id: selectedTripId,
    expenses,
    kpis,
    heartbeat,
    is_demo: false,
    vehicles,
    selected_vehicle: vehicle,
    vehicle_status: vehicleStatus,
  };
}

export async function getExpenses(options?: {
  category?: string;
  tripId?: string;
  from?: string;
  to?: string;
}): Promise<{
  expenses: ExpenseRecord[];
  totals: { toll_inr: number; fuel_inr: number; total_inr: number };
  is_demo: boolean;
}> {
  const client = await ensureSchema();
  const hasReal = await hasAnyRealData(client);

  let expenses: ExpenseRecord[] = [];
  let isDemo = false;

  if (!hasReal && DEMO_ENABLED) {
    isDemo = true;
    expenses = getDemoData().expenses.filter((e) => {
      if (options?.category && e.category !== options.category) return false;
      if (options?.tripId && e.trip_id !== options.tripId) return false;
      if (!inDateRange(e.timestamp, options?.from, options?.to)) return false;
      return true;
    });
  } else {
    const filters: string[] = [];
    const args: InValue[] = [];
    if (options?.category) {
      filters.push("category = ?");
      args.push(options.category);
    }
    if (options?.tripId) {
      filters.push("trip_id = ?");
      args.push(options.tripId);
    }
    if (options?.from) {
      filters.push("substr(timestamp, 1, 10) >= ?");
      args.push(options.from);
    }
    if (options?.to) {
      filters.push("substr(timestamp, 1, 10) <= ?");
      args.push(options.to);
    }

    const where = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
    const res = await client.execute({
      sql: `SELECT * FROM expenses ${where} ORDER BY timestamp DESC LIMIT 300`,
      args,
    });

    expenses = res.rows.map((row) => ({
      event_id: String(row.event_id),
      trip_id: row.trip_id ? String(row.trip_id) : null,
      plaza_id: row.plaza_id ? String(row.plaza_id) : null,
      timestamp: String(row.timestamp),
      category: String(row.category) as ExpenseCategory,
      plaza_or_vendor: String(row.plaza_or_vendor),
      amount_inr: Number(row.amount_inr),
      is_return_discount: Boolean(Number(row.is_return_discount)),
      odometer_km:
        row.odometer_km !== null && row.odometer_km !== undefined
          ? Number(row.odometer_km)
          : null,
      paid_by: row.paid_by === "user" ? "user" : "us",
    }));
  }

  const tollInr = expenses
    .filter((e) => e.category === "TOLL_GPS" || e.category === "TOLL_FASTAG_SMS")
    .reduce((sum, e) => sum + Number(e.amount_inr || 0), 0);
  const fuelInr = expenses
    .filter((e) => e.category === "FUEL")
    .reduce((sum, e) => sum + Number(e.amount_inr || 0), 0);

  return {
    expenses,
    totals: {
      toll_inr: Math.round(tollInr * 100) / 100,
      fuel_inr: Math.round(fuelInr * 100) / 100,
      total_inr: Math.round((tollInr + fuelInr) * 100) / 100,
    },
    is_demo: isDemo,
  };
}
