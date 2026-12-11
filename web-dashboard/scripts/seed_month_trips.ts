/**
 * Seeds ~40 randomized Odisha trips (last 30 days), toll crossings, and fuel refills
 * through the real ingestion routes (/api/telemetry and /api/expenses).
 *
 * Usage (from web-dashboard/):
 *   npx tsx scripts/seed_month_trips.ts --dry-run
 *   npx tsx scripts/seed_month_trips.ts                       # http://localhost:3000
 *   npx tsx scripts/seed_month_trips.ts --base-url https://opencartrack.vercel.app --allow-production
 *
 * Reads API_SECRET from web-dashboard/.env.local. Output is deterministic per UTC day,
 * and every record id starts with "seed-" so it can be found and removed later.
 */

import fs from "fs";
import path from "path";

interface City { name: string; district: string; lat: number; lng: number }
interface Plaza {
  plaza_id: string; name: string; highway: string;
  lat: number; lng: number; radius_m: number;
  single_fee: number; return_fee: number;
}
interface Fixtures { cities: City[]; plazas: Plaza[] }

const DEVICE_ID = "seed-odisha-sim";
const TRIP_COUNT = 40; // 35–45 requested
const PRODUCTION_HOST = "opencartrack.vercel.app";
const ODO_START_KM = 48000;
// Placeholder plate for seeded data only. Pass --vehicle <reg> to tag it with a real car.
const vehicleArgIdx = process.argv.indexOf("--vehicle");
const VEHICLE_REG_NO = (vehicleArgIdx >= 0 ? process.argv[vehicleArgIdx + 1] : "SEED0001").toUpperCase();

// ---------- args & env ----------
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const allowProduction = args.includes("--allow-production");
const baseUrlArg = args.indexOf("--base-url");
const baseUrl = (baseUrlArg >= 0 ? args[baseUrlArg + 1] : "http://localhost:3000").replace(/\/+$/, "");

function readApiSecret(): string {
  const envPath = path.join(__dirname, "..", ".env.local");
  const text = fs.readFileSync(envPath, "utf8");
  const line = text.split("\n").find((l) => l.startsWith("API_SECRET="));
  const value = line?.slice("API_SECRET=".length).trim();
  if (!value) throw new Error("API_SECRET missing from web-dashboard/.env.local");
  return value;
}

if (baseUrl.includes(PRODUCTION_HOST) && !allowProduction && !dryRun) {
  console.error(`Refusing to seed ${baseUrl} without --allow-production (fake data cannot be bulk-deleted).`);
  process.exit(1);
}

// ---------- deterministic random ----------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dayKey = new Date().toISOString().slice(0, 10).replace(/-/g, "");
let rand = mulberry32(Number(dayKey));
const rnd = (min: number, max: number) => min + rand() * (max - min);
const rndInt = (min: number, max: number) => Math.floor(rnd(min, max + 1));
const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];

// ---------- geo ----------
type LL = { lat: number; lng: number };
function haversineM(a: LL, b: LL): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function densify(wps: LL[], stepM = 20): LL[] {
  const out: LL[] = [];
  for (let i = 0; i < wps.length - 1; i++) {
    const a = wps[i], b = wps[i + 1];
    const n = Math.max(1, Math.round(haversineM(a, b) / stepM));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
    }
  }
  out.push(wps[wps.length - 1]);
  return out;
}
function nearestCity(p: LL, cities: City[]): { city: City; d: number } {
  let best = cities[0], bestD = Infinity;
  for (const c of cities) {
    const d = haversineM(p, c);
    if (d < bestD) { best = c; bestD = d; }
  }
  return { city: best, d: bestD };
}

// ---------- trip model ----------
interface Point {
  point_id: string; trip_id: string; timestamp: string; lat: number; lng: number;
  speed_kmph: number; bearing: number; is_harsh_event: boolean; harsh_type: string | null; village_name: string | null;
  t: number; // epoch ms, used internally
}
interface Trip {
  trip_id: string; date: string; start_time: string; end_time: string;
  start_village: string; end_village: string; distance_km: number; duration_min: number; idle_min: number;
  avg_speed_kmph: number; max_speed_kmph: number; harsh_events: number; toll_total_inr: number;
  trigger_source: string; audit_flags: string;
  points: Point[]; route: LL[]; startMs: number;
}
interface Toll {
  event_id: string; trip_id: string; plaza_id: string; timestamp: string; category: string;
  plaza_or_vendor: string; amount_inr: number; is_return_discount: boolean; odometer_km: null;
}

/** Plazas close to the straight line between two cities (small detour), so a route can pass through them. */
function viaCandidates(a: City, b: City, plazas: Plaza[]): Plaza[] {
  const direct = haversineM(a, b);
  return plazas.filter((p) => haversineM(a, p) + haversineM(p, b) <= 1.25 * direct);
}

function buildRoute(a: City, b: City, jitter: boolean, via?: Plaza): LL[] {
  const mids: LL[] = [];
  const segments = rndInt(2, 3);
  for (let i = 1; i <= segments; i++) {
    const t = i / (segments + 1);
    mids.push({
      lat: a.lat + (b.lat - a.lat) * t + (jitter ? rnd(-0.015, 0.015) : 0),
      lng: a.lng + (b.lng - a.lng) * t + (jitter ? rnd(-0.015, 0.015) : 0),
    });
  }
  if (via) {
    // Insert the plaza in order along the route, so the trip physically passes it.
    const ordered = [...mids, { lat: via.lat, lng: via.lng }].sort(
      (p, q) => haversineM(a, p) - haversineM(a, q)
    );
    // Keep the plaza exactly on the road so the crossing is detected.
    const idx = ordered.findIndex((p) => p.lat === via.lat && p.lng === via.lng);
    ordered.splice(idx, 1, { lat: via.lat, lng: via.lng });
    return [{ lat: a.lat, lng: a.lng }, ...ordered, { lat: b.lat, lng: b.lng }];
  }
  return [{ lat: a.lat, lng: a.lng }, ...mids, { lat: b.lat, lng: b.lng }];
}

function simulateTrip(id: string, route: LL[], startMs: number, cities: City[]): Trip {
  const dense = densify(route);
  const points: Point[] = [];
  let idx = 0;
  let speed = rnd(40, 70);
  let t = startMs;
  const harshIdx = new Set<number>();
  const harshCount = rndInt(0, 3);

  // Sample once per minute; advance along the route by the current speed.
  const samples: { i: number; t: number; v: number }[] = [];
  while (idx < dense.length - 1) {
    speed = Math.min(90, Math.max(40, speed + rnd(-5, 5)));
    samples.push({ i: idx, t, v: speed });
    idx += Math.max(1, Math.round((speed / 3.6) * 60 / 20));
    t += 60_000;
  }
  samples.push({ i: dense.length - 1, t, v: speed });

  for (let k = 0; k < harshCount; k++) harshIdx.add(rndInt(1, Math.max(1, samples.length - 2)));

  let distanceM = 0;
  let prev: LL | null = null;
  for (let s = 0; s < samples.length; s++) {
    const sample = samples[s];
    const p = dense[sample.i];
    if (prev) distanceM += haversineM(prev, p);
    prev = p;
    const near = nearestCity(p, cities);
    const harsh = harshIdx.has(s);
    points.push({
      point_id: `${id}-p${String(s).padStart(4, "0")}`,
      trip_id: id,
      timestamp: new Date(sample.t).toISOString(),
      lat: Number(p.lat.toFixed(6)),
      lng: Number(p.lng.toFixed(6)),
      speed_kmph: Number(sample.v.toFixed(1)),
      bearing: 0,
      is_harsh_event: harsh,
      harsh_type: harsh ? (rand() < 0.5 ? "HARSH_BRAKING" : "RAPID_ACCELERATION") : null,
      village_name: near.d < 10000 ? near.city.name : null,
      t: sample.t,
    });
  }

  const endMs = points[points.length - 1].t;
  const speeds = points.map((p) => p.speed_kmph);
  const triggerRoll = rand();
  const trigger = triggerRoll < 0.6 ? "AUTO_BT" : triggerRoll < 0.9 ? "AUTO_IN_VEHICLE_NO_BT" : "GEOFENCE_WAKE";

  return {
    trip_id: id,
    date: new Date(startMs).toISOString().slice(0, 10),
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(endMs).toISOString(),
    start_village: nearestCity(route[0], cities).city.name,
    end_village: nearestCity(route[route.length - 1], cities).city.name,
    distance_km: Number((distanceM / 1000).toFixed(2)),
    duration_min: Math.round((endMs - startMs) / 60000),
    idle_min: 0,
    avg_speed_kmph: Number((speeds.reduce((a, b) => a + b, 0) / speeds.length).toFixed(1)),
    max_speed_kmph: Math.max(...speeds),
    harsh_events: harshIdx.size,
    toll_total_inr: 0,
    trigger_source: trigger,
    audit_flags: rand() < 0.15 ? "BT_DISABLED_MID_TRIP" : "NONE",
    points,
    route: dense,
    startMs,
  };
}

// ---------- build dataset ----------
function buildDataset(fx: Fixtures) {
  const cities = fx.cities;
  const now = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const trips: Trip[] = [];
  const tolls: Toll[] = [];

  let n = 0;
  while (trips.length < TRIP_COUNT) {
    const dayOffset = rndInt(0, 29);
    const startMs = now - dayOffset * 86400000 + rndInt(6, 19) * 3600000 + rndInt(0, 59) * 60000;
    const a = pick(cities);
    let b = pick(cities);
    while (b.name === a.name) b = pick(cities);
    const candidates = viaCandidates(a, b, fx.plazas);
    const via = candidates.length > 0 && rand() < 0.85 ? pick(candidates) : undefined;
    const route = buildRoute(a, b, true, via);
    trips.push(simulateTrip(`seed-trip-${dayKey}-${String(n).padStart(3, "0")}`, route, startMs, cities));
    n++;

    // Every third trip gets a return leg 6–18 h later, on the same reversed route.
    if (n % 3 === 0 && trips.length < TRIP_COUNT) {
      const back = [...route].reverse();
      const returnStart = startMs + rndInt(6, 18) * 3600000;
      trips.push(simulateTrip(`seed-trip-${dayKey}-${String(n).padStart(3, "0")}`, back, returnStart, cities));
      n++;
    }
  }
  trips.sort((x, y) => x.startMs - y.startMs);
  trips.length = Math.min(trips.length, TRIP_COUNT);

  // Toll crossings: a plaza counts when the route passes within 1.5 km of it.
  // A repeat crossing within 24 h uses the return fare delta, as the Android app does.
  const lastCrossing = new Map<string, number>();
  for (const trip of trips) {
    let tollTotal = 0;
    const seen = new Set<string>();
    for (const plaza of fx.plazas) {
      let best = Infinity, bestIdx = -1;
      trip.route.forEach((p, i) => {
        const d = haversineM(p, plaza);
        if (d < best) { best = d; bestIdx = i; }
      });
      if (best > 1500 || bestIdx < 0 || seen.has(plaza.plaza_id)) continue;
      seen.add(plaza.plaza_id);
      // Map the dense route index to the nearest sampled point's time.
      const frac = bestIdx / Math.max(1, trip.route.length - 1);
      const crossMs = trip.startMs + frac * (new Date(trip.end_time).getTime() - trip.startMs);

      const prev = lastCrossing.get(plaza.plaza_id);
      const isReturn = prev !== undefined && crossMs - prev <= 24 * 3600000;
      // Return-trip toll is ours: we pay the lesser of the single and return fares.
      const amount = isReturn ? Math.max(0, Math.min(plaza.single_fee, plaza.return_fee)) : plaza.single_fee;
      lastCrossing.set(plaza.plaza_id, crossMs);

      tollTotal += amount;
      tolls.push({
        event_id: `seed-toll-${trip.trip_id}-${plaza.plaza_id}`,
        trip_id: trip.trip_id,
        plaza_id: plaza.plaza_id,
        timestamp: new Date(crossMs).toISOString(),
        category: "TOLL_GPS",
        plaza_or_vendor: plaza.name,
        amount_inr: amount,
        is_return_discount: isReturn,
        odometer_km: null,
      });
    }
    trip.toll_total_inr = tollTotal;
  }

  // Fuel refills every 450–550 km of cumulative distance.
  const fuel: Record<string, unknown>[] = [];
  let cumKm = 0, sinceRefill = 0, nextRefillAt = rnd(450, 550);
  for (const trip of trips) {
    cumKm += trip.distance_km;
    sinceRefill += trip.distance_km;
    if (sinceRefill >= nextRefillAt) {
      const brand = pick(["IOCL", "HPCL", "BPCL"]);
      const city = nearestCity(trip.route[trip.route.length - 1], cities).city.name;
      fuel.push({
        event_id: `seed-fuel-${trip.trip_id}`,
        trip_id: trip.trip_id,
        timestamp: trip.end_time,
        category: "FUEL",
        plaza_or_vendor: `${brand} ${city} Pump`,
        amount_inr: Math.round(rnd(2000, 3500) / 10) * 10,
        is_return_discount: false,
        odometer_km: Number((ODO_START_KM + cumKm).toFixed(1)),
        paid_by: rand() < 0.7 ? "us" : "user",
        vehicle_reg_no: VEHICLE_REG_NO,
      });
      sinceRefill = 0;
      nextRefillAt = rnd(450, 550);
    }
  }

  return { trips, tolls, fuel };
}

// ---------- posting ----------
async function post(pathname: string, body: unknown, secret: string) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${pathname} -> HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

async function main() {
  const fx: Fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, "odisha_fixtures.json"), "utf8"));
  const { trips, tolls, fuel } = buildDataset(fx);

  const totalKm = trips.reduce((s, t) => s + t.distance_km, 0);
  const totalPoints = trips.reduce((s, t) => s + t.points.length, 0);
  const harsh = trips.reduce((s, t) => s + t.harsh_events, 0);
  const returns = tolls.filter((t) => t.is_return_discount).length;
  const summary = {
    trips: trips.length, points: totalPoints, km: Number(totalKm.toFixed(1)),
    tolls: tolls.length, return_discounts: returns, harsh_events: harsh, fuel_refills: fuel.length,
    cities_used: [...new Set(trips.flatMap((t) => [t.start_village, t.end_village]))].length,
  };
  console.log("Dataset:", JSON.stringify(summary, null, 2));

  if (dryRun) {
    console.log("Dry run: nothing posted.");
    return;
  }

  const secret = readApiSecret();
  let postedPoints = 0;
  for (const trip of trips) {
    const tripTolls = tolls.filter((t) => t.trip_id === trip.trip_id);
    const pts = trip.points.map(({ t: _t, ...p }) => p);
    const tripRow = { ...trip, vehicle_reg_no: VEHICLE_REG_NO };
    for (const k of ["points", "route", "startMs"] as const) delete (tripRow as Record<string, unknown>)[k];

    for (let i = 0; i < pts.length; i += 500) {
      const chunk = pts.slice(i, i + 500);
      await post("/api/telemetry", {
        device_id: DEVICE_ID,
        vehicle_reg_no: VEHICLE_REG_NO,
        trips: i === 0 ? [tripRow] : [],
        points: chunk,
        tolls: i === 0 ? tripTolls : [],
      }, secret);
      postedPoints += chunk.length;
    }
  }
  console.log(`Posted ${trips.length} trips, ${postedPoints} points, ${tolls.length} tolls.`);

  const expRes = await post("/api/expenses", { expenses: fuel }, secret);
  console.log("Expenses:", JSON.stringify(expRes));

  const check = await fetch(`${baseUrl}/api/telemetry`).then((r) => r.json());
  console.log(`Verify: GET /api/telemetry -> is_demo=${check.is_demo}, trips=${check.trips?.length ?? 0}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
