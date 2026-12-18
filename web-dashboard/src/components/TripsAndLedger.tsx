"use client";

import { placeLabel } from "@/lib/place";
import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Fuel,
  Navigation,
  ReceiptIndianRupee,
} from "lucide-react";
import type { ExpenseRecord, TripSummary } from "@/lib/types";

interface TripsAndLedgerProps {
  trips: TripSummary[];
  expenses: ExpenseRecord[];
  selectedTripId: string | null;
  onSelectTrip: (tripId: string) => void;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function triggerBadge(source: TripSummary["trigger_source"]) {
  switch (source) {
    case "AUTO_BT":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "AUTO_IN_VEHICLE_NO_BT":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "GEOFENCE_WAKE":
      return "bg-purple-50 text-purple-700 border-purple-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

/** Readable trip stop reason from the STOP_* audit flag the phone adds. */
function stopReasonLabel(flags: string | null | undefined): string | null {
  if (!flags) return null;
  if (flags.includes("STOP_MANUAL")) return "Stopped manually";
  if (flags.includes("STOP_AT_HOME_CONFIRMED")) return "Ended at home (confirmed)";
  if (flags.includes("STOP_AT_HOME_TIMEOUT")) return "Ended at home (no answer, auto-yes)";
  return null;
}

export function TripsAndLedger({
  trips,
  expenses,
  selectedTripId,
  onSelectTrip,
}: TripsAndLedgerProps) {
  const [ledgerFilter, setLedgerFilter] = useState<"ALL" | "TOLLS" | "FUEL">(
    "ALL"
  );

  const filteredExpenses = useMemo(() => {
    if (ledgerFilter === "TOLLS") {
      return expenses.filter(
        (e) => e.category === "TOLL_GPS" || e.category === "TOLL_FASTAG_SMS"
      );
    }
    if (ledgerFilter === "FUEL") {
      return expenses.filter((e) => e.category === "FUEL");
    }
    return expenses;
  }, [expenses, ledgerFilter]);

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Recent Trips Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-7">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Navigation className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Recent Trips
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Click a row to load route replay
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Date & Route</th>
                <th className="px-3 py-3 text-right">Dist / Time</th>
                <th className="px-3 py-3 text-right">Speed</th>
                <th className="px-3 py-3 text-right">Tolls</th>
                <th className="px-4 py-3">Trigger & Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trips.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    No trips recorded yet.
                  </td>
                </tr>
              ) : (
                trips.map((trip) => {
                  const isSelected = trip.trip_id === selectedTripId;
                  const hasAuditWarning =
                    trip.audit_flags && trip.audit_flags !== "NONE";
                  return (
                    <tr
                      key={trip.trip_id}
                      onClick={() => onSelectTrip(trip.trip_id)}
                      className={`cursor-pointer transition ${
                        isSelected
                          ? "bg-blue-50/70 hover:bg-blue-50"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {placeLabel(trip.start_village, trip.start_coords)} → {placeLabel(trip.end_village, trip.end_coords)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {formatDateTime(trip.start_time)}
                          {!trip.end_time && (
                            <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              LIVE
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-semibold text-slate-900">
                          {trip.distance_km.toFixed(1)} km
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {trip.duration_min}m ({trip.idle_min}m idle)
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-medium text-slate-800">
                          {trip.avg_speed_kmph.toFixed(0)} km/h
                        </div>
                        <div className="text-[11px] text-slate-500">
                          max {trip.max_speed_kmph.toFixed(0)} •{" "}
                          {trip.harsh_events} harsh
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-900">
                        ₹{trip.toll_total_inr.toFixed(0)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${triggerBadge(
                              trip.trigger_source
                            )}`}
                          >
                            {trip.trigger_source}
                          </span>
                          {stopReasonLabel(trip.audit_flags) && (
                            <span className="text-[10px] text-slate-500">
                              {stopReasonLabel(trip.audit_flags)}
                            </span>
                          )}
                          {hasAuditWarning ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700">
                              <AlertCircle className="h-3 w-3" />
                              {trip.audit_flags}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                              <CheckCircle2 className="h-3 w-3" />
                              CLEAN
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Toll & Fuel Ledger Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ReceiptIndianRupee className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Toll & Fuel Ledger
            </h2>
          </div>

          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(["ALL", "TOLLS", "FUEL"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setLedgerFilter(tab)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  ledgerFilter === tab
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab === "ALL" ? "All" : tab === "TOLLS" ? "Tolls" : "Fuel"}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Vendor / Plaza</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    No matching expense records.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const isFuel = exp.category === "FUEL";
                  return (
                    <tr key={exp.event_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          {isFuel ? (
                            <Fuel className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <ReceiptIndianRupee className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                          )}
                          <span>{exp.plaza_or_vendor}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span>{formatDateTime(exp.timestamp)}</span>
                          {exp.odometer_km !== null && (
                            <span>• Odo {exp.odometer_km.toFixed(0)} km</span>
                          )}
                          {exp.trip_id && (
                            <button
                              type="button"
                              onClick={() => onSelectTrip(exp.trip_id!)}
                              className="font-medium text-blue-600 hover:underline"
                            >
                              View trip
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              isFuel
                                ? "bg-emerald-50 text-emerald-700"
                                : exp.category === "TOLL_FASTAG_SMS"
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {exp.category}
                          </span>
                          {exp.is_return_discount && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              24h Return
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        ₹{exp.amount_inr.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
