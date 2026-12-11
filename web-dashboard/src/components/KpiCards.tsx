"use client";

import {
  Activity,
  BatteryCharging,
  Bluetooth,
  Fuel,
  MapPin,
  ReceiptIndianRupee,
  Route,
  ShieldAlert,
} from "lucide-react";
import type { DashboardKPIs, HeartbeatStatusResponse } from "@/lib/types";

interface KpiCardsProps {
  kpis: DashboardKPIs;
  heartbeat: HeartbeatStatusResponse;
}

function getBadgeStyle(status: HeartbeatStatusResponse["status_label"]) {
  switch (status) {
    case "Online":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "BT Off Warning":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "Permission Alert":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "Stale":
    default:
      return "bg-red-50 text-red-700 border-red-200";
  }
}

function getDotStyle(status: HeartbeatStatusResponse["status_label"]) {
  switch (status) {
    case "Online":
      return "bg-emerald-500";
    case "BT Off Warning":
      return "bg-amber-500";
    case "Permission Alert":
    case "Stale":
    default:
      return "bg-red-500";
  }
}

export function KpiCards({ kpis, heartbeat }: KpiCardsProps) {
  const hb = heartbeat.heartbeat;

  return (
    <div className="space-y-4">
      {heartbeat.is_stale && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
          <div>
            <span className="font-semibold">Daemon Heartbeat Stale:</span>{" "}
            {heartbeat.hours_since_last !== null
              ? `No heartbeat received in ${heartbeat.hours_since_last} hours (>24h threshold). Check driver phone battery optimization or permissions.`
              : "No heartbeat ping received yet from the Android daemon."}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Total Distance */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Distance
            </span>
            <span className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <Route className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {kpis.total_distance_km.toLocaleString("en-IN", {
                maximumFractionDigits: 1,
              })}
            </span>
            <span className="text-sm font-medium text-slate-500">km</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
            <span>{kpis.total_trips} logged trips</span>
            <span
              className={
                kpis.harsh_events_total > 0
                  ? "font-medium text-amber-600"
                  : "text-emerald-600"
              }
            >
              {kpis.harsh_events_total} harsh events
            </span>
          </div>
        </div>

        {/* Card 2: Fuel Efficiency & Running Cost */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Fuel & Running Cost
            </span>
            <span className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <Fuel className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-3">
            <div>
              <span className="text-3xl font-bold tracking-tight text-slate-900">
                {kpis.fuel_efficiency_kmpl !== null
                  ? kpis.fuel_efficiency_kmpl.toFixed(1)
                  : "—"}
              </span>
              <span className="ml-1 text-sm font-medium text-slate-500">
                km/L
              </span>
            </div>
            <div className="border-l border-slate-200 pl-3">
              <span className="text-lg font-semibold text-slate-800">
                {kpis.running_cost_per_km !== null
                  ? `₹${kpis.running_cost_per_km.toFixed(2)}`
                  : "—"}
              </span>
              <span className="ml-1 text-xs text-slate-500">/km</span>
            </div>
          </div>
          <div className="mt-2 truncate text-xs text-slate-500">
            {kpis.fuel_efficiency_note}
          </div>
        </div>

        {/* Card 3: Toll & Fuel Spend */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Toll Spend
            </span>
            <span className="rounded-lg bg-amber-50 p-2 text-amber-600">
              <ReceiptIndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              ₹
              {kpis.toll_spend_inr.toLocaleString("en-IN", {
                maximumFractionDigits: 0,
              })}
            </span>
            {kpis.return_discounts_count > 0 && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                {kpis.return_discounts_count}× 24h return
              </span>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
            <span>
              Fuel: ₹
              {kpis.fuel_spend_inr.toLocaleString("en-IN", {
                maximumFractionDigits: 0,
              })}
            </span>
            <span>
              Total: ₹
              {(kpis.toll_spend_inr + kpis.fuel_spend_inr).toLocaleString(
                "en-IN",
                { maximumFractionDigits: 0 }
              )}
            </span>
          </div>
        </div>

        {/* Card 4: Active / Last Known Status & Daemon Health */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Daemon & Status
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getBadgeStyle(
                heartbeat.status_label
              )}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${getDotStyle(
                  heartbeat.status_label
                )}`}
              />
              {heartbeat.status_label}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{kpis.last_known_village}</span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              <BatteryCharging className="h-3.5 w-3.5 text-slate-400" />
              {hb ? `${hb.battery_pct}%` : "—"}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${
                hb?.bt_enabled === false ? "font-medium text-amber-700" : ""
              }`}
            >
              <Bluetooth className="h-3.5 w-3.5 text-slate-400" />
              {hb ? (hb.bt_enabled ? "BT On" : "BT Off") : "—"}
            </span>
            <span className="inline-flex items-center gap-1">
              <Activity className="h-3.5 w-3.5 text-slate-400" />
              {hb ? `v${hb.app_version}` : "No ping"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
