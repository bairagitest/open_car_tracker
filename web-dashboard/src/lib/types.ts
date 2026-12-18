export type TriggerSource = "AUTO_BT" | "AUTO_IN_VEHICLE_NO_BT" | "GEOFENCE_WAKE";

export type ExpenseCategory = "TOLL_GPS" | "TOLL_FASTAG_SMS" | "FUEL";

export interface TripSummary {
  trip_id: string;
  device_id?: string;
  vehicle_reg_no?: string | null;
  start_coords?: string | null;
  end_coords?: string | null;
  date: string;
  start_time: string;
  end_time: string | null;
  start_village: string;
  end_village: string;
  distance_km: number;
  duration_min: number;
  idle_min: number;
  avg_speed_kmph: number;
  max_speed_kmph: number;
  harsh_events: number;
  toll_total_inr: number;
  trigger_source: TriggerSource;
  audit_flags: string;
}

export interface TelemetryPoint {
  point_id: string;
  trip_id: string;
  timestamp: string;
  lat: number;
  lng: number;
  speed_kmph: number;
  bearing: number;
  is_harsh_event: boolean;
  harsh_type: string | null;
  village_name: string | null;
}

export interface ExpenseRecord {
  event_id: string;
  trip_id: string | null;
  plaza_id?: string | null;
  timestamp: string;
  category: ExpenseCategory;
  plaza_or_vendor: string;
  amount_inr: number;
  is_return_discount: boolean;
  odometer_km: number | null;
  /** Who paid for a FUEL entry. Null/undefined is treated as "us" (conservative). */
  paid_by?: "user" | "us" | null;
  vehicle_reg_no?: string | null;
}

export interface TelemetryIngestPayload {
  device_id: string;
  vehicle_reg_no?: string | null;
  home?: { lat: number; lng: number } | null;
  trips?: TripSummary[];
  points?: TelemetryPoint[];
  tolls?: ExpenseRecord[];
}

export interface HeartbeatPayload {
  device_id: string;
  timestamp: string;
  battery_pct: number;
  location_permission_ok: boolean;
  bt_enabled: boolean;
  app_version: string;
}

export type HealthBadgeStatus =
  | "Online"
  | "Stale"
  | "BT Off Warning"
  | "Permission Alert";

export interface HeartbeatStatusResponse {
  heartbeat: HeartbeatPayload | null;
  is_stale: boolean;
  hours_since_last: number | null;
  status_label: HealthBadgeStatus;
  is_demo: boolean;
}

export interface DashboardKPIs {
  total_distance_km: number;
  total_trips: number;
  fuel_efficiency_kmpl: number | null;
  fuel_efficiency_note: string;
  running_cost_per_km: number | null;
  toll_spend_inr: number;
  fuel_spend_inr: number;
  /** Fuel cost borne by us: burned fuel cost minus fuel the user paid for. */
  our_fuel_cost_inr: number;
  /** Return-trip tolls paid by us (is_return_discount entries). */
  return_toll_cost_inr: number;
  return_discounts_count: number;
  harsh_events_total: number;
  last_known_village: string;
  last_trip_time: string | null;
}

export interface TelemetryDashboardResponse {
  trips: TripSummary[];
  points: TelemetryPoint[];
  selected_trip_id: string | null;
  expenses: ExpenseRecord[];
  kpis: DashboardKPIs;
  heartbeat: HeartbeatStatusResponse;
  is_demo: boolean;
  /** Registration numbers seen in trips or expenses, for the vehicle dropdown. */
  vehicles: string[];
  selected_vehicle: string | null;
  vehicle_status: VehicleStatus | null;
}

export interface VehicleStatus {
  reg_no: string;
  /** ISO time the car was set up from the dashboard, or null if only seen in data. */
  setup_at: string | null;
  device_id: string | null;
  last_sync_at: string | null;
  trip_count: number;
  rate_per_km: number | null;
  mileage_kmpl: number | null;
  home: { lat: number; lng: number } | null;
}

/** Returned by GET /api/provision. The QR encodes install_url. */
export interface SetupQrPayload {
  api_url: string;
  install_url: string;
}
