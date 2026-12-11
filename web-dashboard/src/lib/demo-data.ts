import type {
  ExpenseRecord,
  HeartbeatPayload,
  TelemetryPoint,
  TripSummary,
} from "./types";

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function minutesAfter(baseIso: string, minutes: number): string {
  return new Date(new Date(baseIso).getTime() + minutes * 60 * 1000).toISOString();
}

function datePart(iso: string): string {
  return iso.slice(0, 10);
}

export function getDemoData(): {
  trips: TripSummary[];
  points: TelemetryPoint[];
  expenses: ExpenseRecord[];
  heartbeat: HeartbeatPayload;
} {
  const trip1Start = hoursAgo(5);
  const trip1End = minutesAfter(trip1Start, 68);

  const trip2Start = hoursAgo(12);
  const trip2End = minutesAfter(trip2Start, 74);

  const trip3Start = hoursAgo(30);
  const trip3End = minutesAfter(trip3Start, 52);

  const trips: TripSummary[] = [
    {
      trip_id: "demo-trip-puri-bbsr-01",
      device_id: "dzire-od02-demo",
      date: datePart(trip1Start),
      start_time: trip1Start,
      end_time: trip1End,
      start_village: "Atharnala, Puri",
      end_village: "Rasulgarh, Khordha",
      distance_km: 61.4,
      duration_min: 68,
      idle_min: 6,
      avg_speed_kmph: 54.2,
      max_speed_kmph: 92.6,
      harsh_events: 1,
      toll_total_inr: 40,
      trigger_source: "AUTO_BT",
      audit_flags: "NONE",
    },
    {
      trip_id: "demo-trip-bbsr-puri-02",
      device_id: "dzire-od02-demo",
      date: datePart(trip2Start),
      start_time: trip2Start,
      end_time: trip2End,
      start_village: "Rasulgarh, Khordha",
      end_village: "Grand Road, Puri",
      distance_km: 62.1,
      duration_min: 74,
      idle_min: 9,
      avg_speed_kmph: 50.4,
      max_speed_kmph: 88.0,
      harsh_events: 0,
      toll_total_inr: 75,
      trigger_source: "AUTO_BT",
      audit_flags: "NONE",
    },
    {
      trip_id: "demo-trip-bbsr-manguli-03",
      device_id: "dzire-od02-demo",
      date: datePart(trip3Start),
      start_time: trip3Start,
      end_time: trip3End,
      start_village: "Patia, Khordha",
      end_village: "Manguli, Cuttack",
      distance_km: 34.8,
      duration_min: 52,
      idle_min: 7,
      avg_speed_kmph: 40.2,
      max_speed_kmph: 78.4,
      harsh_events: 1,
      toll_total_inr: 85,
      trigger_source: "AUTO_IN_VEHICLE_NO_BT",
      audit_flags: "BT_DISABLED_MID_TRIP",
    },
  ];

  // Trip 1: Puri -> Bhubaneswar along NH-316 (with Pipili toll & one harsh braking event)
  const trip1Coords: Array<{
    min: number;
    lat: number;
    lng: number;
    speed: number;
    bearing: number;
    harsh?: boolean;
    harshType?: string | null;
    village: string;
  }> = [
    { min: 0, lat: 19.8167, lng: 85.8331, speed: 12, bearing: 355, village: "Atharnala, Puri" },
    { min: 5, lat: 19.8520, lng: 85.8290, speed: 44, bearing: 358, village: "Malatipatpur, Puri" },
    { min: 11, lat: 19.9045, lng: 85.8240, speed: 68, bearing: 356, village: "Chandanpur, Puri" },
    { min: 17, lat: 19.9560, lng: 85.8210, speed: 74, bearing: 359, village: "Sakhigopal, Puri" },
    { min: 23, lat: 20.0140, lng: 85.8255, speed: 89, bearing: 4, village: "Teisipur, Puri" },
    {
      min: 28,
      lat: 20.0680,
      lng: 85.8295,
      speed: 32,
      bearing: 2,
      harsh: true,
      harshType: "HARSH_BRAKING",
      village: "Dandamakundapur, Puri",
    },
    { min: 34, lat: 20.1180, lng: 85.8330, speed: 18, bearing: 3, village: "Pipili Toll Plaza, Puri" },
    { min: 40, lat: 20.1630, lng: 85.8380, speed: 76, bearing: 7, village: "Uttara Chhak, Khordha" },
    { min: 47, lat: 20.2140, lng: 85.8475, speed: 62, bearing: 10, village: "Dhauli, Khordha" },
    { min: 54, lat: 20.2560, lng: 85.8540, speed: 46, bearing: 8, village: "Kalpana Square, Khordha" },
    { min: 61, lat: 20.2890, lng: 85.8615, speed: 29, bearing: 12, village: "Bomikhal, Khordha" },
    { min: 68, lat: 20.3056, lng: 85.8640, speed: 0, bearing: 15, village: "Rasulgarh, Khordha" },
  ];

  // Trip 2: Bhubaneswar -> Puri along NH-316
  const trip2Coords: Array<{
    min: number;
    lat: number;
    lng: number;
    speed: number;
    bearing: number;
    village: string;
  }> = [
    { min: 0, lat: 20.3056, lng: 85.8640, speed: 15, bearing: 185, village: "Rasulgarh, Khordha" },
    { min: 10, lat: 20.2420, lng: 85.8510, speed: 48, bearing: 188, village: "Ravi Talkies, Khordha" },
    { min: 20, lat: 20.1840, lng: 85.8410, speed: 72, bearing: 184, village: "Uttara Chhak, Khordha" },
    { min: 32, lat: 20.1180, lng: 85.8330, speed: 14, bearing: 182, village: "Pipili Toll Plaza, Puri" },
    { min: 46, lat: 20.0040, lng: 85.8235, speed: 84, bearing: 179, village: "Sakhigopal, Puri" },
    { min: 60, lat: 19.8820, lng: 85.8260, speed: 64, bearing: 177, village: "Chandanpur, Puri" },
    { min: 74, lat: 19.8135, lng: 85.8312, speed: 0, bearing: 180, village: "Grand Road, Puri" },
  ];

  // Trip 3: Patia, BBSR -> Manguli Toll Plaza, Cuttack (NH-16)
  const trip3Coords: Array<{
    min: number;
    lat: number;
    lng: number;
    speed: number;
    bearing: number;
    harsh?: boolean;
    harshType?: string | null;
    village: string;
  }> = [
    { min: 0, lat: 20.3533, lng: 85.8266, speed: 18, bearing: 45, village: "Patia, Khordha" },
    { min: 9, lat: 20.3690, lng: 85.8810, speed: 58, bearing: 20, village: "Phulnakhara, Cuttack" },
    {
      min: 19,
      lat: 20.4220,
      lng: 85.8890,
      speed: 28,
      bearing: 12,
      harsh: true,
      harshType: "SHARP_CORNER",
      village: "Link Road, Cuttack",
    },
    { min: 31, lat: 20.4780, lng: 85.9150, speed: 74, bearing: 32, village: "Jagatpur, Cuttack" },
    { min: 43, lat: 20.5210, lng: 85.9480, speed: 16, bearing: 40, village: "Manguli Toll Plaza, Cuttack" },
    { min: 52, lat: 20.5315, lng: 85.9560, speed: 0, bearing: 38, village: "Manguli, Cuttack" },
  ];

  const points: TelemetryPoint[] = [
    ...trip1Coords.map((p, idx) => ({
      point_id: `demo-pt-1-${idx + 1}`,
      trip_id: trips[0].trip_id,
      timestamp: minutesAfter(trip1Start, p.min),
      lat: p.lat,
      lng: p.lng,
      speed_kmph: p.speed,
      bearing: p.bearing,
      is_harsh_event: Boolean(p.harsh),
      harsh_type: p.harshType ?? null,
      village_name: p.village,
    })),
    ...trip2Coords.map((p, idx) => ({
      point_id: `demo-pt-2-${idx + 1}`,
      trip_id: trips[1].trip_id,
      timestamp: minutesAfter(trip2Start, p.min),
      lat: p.lat,
      lng: p.lng,
      speed_kmph: p.speed,
      bearing: p.bearing,
      is_harsh_event: false,
      harsh_type: null,
      village_name: p.village,
    })),
    ...trip3Coords.map((p, idx) => ({
      point_id: `demo-pt-3-${idx + 1}`,
      trip_id: trips[2].trip_id,
      timestamp: minutesAfter(trip3Start, p.min),
      lat: p.lat,
      lng: p.lng,
      speed_kmph: p.speed,
      bearing: p.bearing,
      is_harsh_event: Boolean(p.harsh),
      harsh_type: p.harshType ?? null,
      village_name: p.village,
    })),
  ];

  const expenses: ExpenseRecord[] = [
    {
      event_id: "demo-exp-toll-pipili-return",
      trip_id: trips[0].trip_id,
      plaza_id: "NH316-PIPILI",
      timestamp: minutesAfter(trip1Start, 34),
      category: "TOLL_GPS",
      plaza_or_vendor: "Pipili Toll Plaza (NH-316)",
      amount_inr: 40,
      is_return_discount: true,
      odometer_km: 48310.4,
    },
    {
      event_id: "demo-exp-toll-pipili-out",
      trip_id: trips[1].trip_id,
      plaza_id: "NH316-PIPILI",
      timestamp: minutesAfter(trip2Start, 32),
      category: "TOLL_FASTAG_SMS",
      plaza_or_vendor: "Pipili Toll Plaza (NH-316)",
      amount_inr: 75,
      is_return_discount: false,
      odometer_km: 48249.0,
    },
    {
      event_id: "demo-exp-fuel-iocl-01",
      trip_id: trips[1].trip_id,
      plaza_id: null,
      timestamp: minutesAfter(trip2Start, 5),
      category: "FUEL",
      plaza_or_vendor: "IOCL Rasulgarh Highway Pump",
      amount_inr: 1500,
      is_return_discount: false,
      odometer_km: 48220.0,
      paid_by: "user",
    },
    {
      event_id: "demo-exp-toll-manguli",
      trip_id: trips[2].trip_id,
      plaza_id: "NH16-MANGULI",
      timestamp: minutesAfter(trip3Start, 43),
      category: "TOLL_GPS",
      plaza_or_vendor: "Manguli Toll Plaza (NH-16)",
      amount_inr: 85,
      is_return_discount: false,
      odometer_km: 48175.2,
    },
    {
      event_id: "demo-exp-fuel-hpcl-prev",
      trip_id: null,
      plaza_id: null,
      timestamp: hoursAgo(62),
      category: "FUEL",
      plaza_or_vendor: "HPCL Patia Auto Care",
      amount_inr: 2040,
      is_return_discount: false,
      odometer_km: 47840.0,
      paid_by: "us",
    },
  ];

  const heartbeat: HeartbeatPayload = {
    device_id: "dzire-od02-demo",
    timestamp: hoursAgo(1.5),
    battery_pct: 84,
    location_permission_ok: true,
    bt_enabled: true,
    app_version: "1.0.0",
  };

  return { trips, points, expenses, heartbeat };
}
