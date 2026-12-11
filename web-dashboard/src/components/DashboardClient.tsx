"use client";

import { useCallback, useState } from "react";
import { Car, QrCode, RefreshCw } from "lucide-react";
import type { TelemetryDashboardResponse } from "@/lib/types";
import { formatRegNo } from "@/lib/vehicle";
import { KpiCards } from "./KpiCards";
import { ProfitWidget } from "./ProfitWidget";
import { RouteReplayMap } from "./RouteReplayMap";
import { SetupQrModal } from "./SetupQrModal";
import { TripsAndLedger } from "./TripsAndLedger";
import { VehicleStatusCard } from "./VehicleStatusCard";

interface DashboardClientProps {
  initialData: TelemetryDashboardResponse;
}

export function DashboardClient({ initialData }: DashboardClientProps) {
  const [data, setData] = useState<TelemetryDashboardResponse>(initialData);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // "" = all vehicles.
  const [vehicle, setVehicle] = useState(initialData.selected_vehicle ?? "");
  const [loading, setLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const fetchTelemetry = useCallback(
    async (opts?: { tripId?: string | null; from?: string; to?: string; vehicle?: string }) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        const tripId =
          opts?.tripId !== undefined ? opts.tripId : data.selected_trip_id;
        const from = opts?.from !== undefined ? opts.from : fromDate;
        const to = opts?.to !== undefined ? opts.to : toDate;
        const veh = opts?.vehicle !== undefined ? opts.vehicle : vehicle;

        if (tripId) params.set("trip_id", tripId);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (veh) params.set("vehicle", veh);

        const query = params.toString();
        const res = await fetch(`/api/telemetry${query ? `?${query}` : ""}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: TelemetryDashboardResponse = await res.json();
        setData(next);
      } catch (err) {
        console.error("Failed to refresh telemetry:", err);
      } finally {
        setLoading(false);
      }
    },
    [data.selected_trip_id, fromDate, toDate, vehicle]
  );

  const handleSelectVehicle = (next: string) => {
    setVehicle(next);
    void fetchTelemetry({ vehicle: next, tripId: null });
  };

  const handleSelectTrip = (tripId: string) => {
    void fetchTelemetry({ tripId });
  };

  const handleApplyDates = (nextFrom: string, nextTo: string) => {
    setFromDate(nextFrom);
    setToDate(nextTo);
    void fetchTelemetry({ from: nextFrom, to: nextTo });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <Car className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  OpenCarTrack
                </h1>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  2019 Maruti Suzuki Dzire
                </span>
                {data.is_demo && (
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Demo Seed Active
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Headless Android Telemetry, Offline Spatial Tolls & Fleet P&L
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Vehicle Selector */}
            <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
              <Car className="h-3.5 w-3.5 text-slate-500" />
              <span className="sr-only">Vehicle</span>
              <select
                aria-label="Select vehicle"
                value={vehicle}
                onChange={(e) => handleSelectVehicle(e.target.value)}
                className="bg-transparent font-medium text-slate-800 focus:outline-none"
              >
                <option value="">All vehicles</option>
                {data.vehicles.map((v) => (
                  <option key={v} value={v}>
                    {formatRegNo(v)}
                  </option>
                ))}
              </select>
            </label>

            {/* Date Range Filter */}
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
              <label htmlFor="from-date" className="text-slate-500">
                From
              </label>
              <input
                id="from-date"
                type="date"
                value={fromDate}
                onChange={(e) => handleApplyDates(e.target.value, toDate)}
                className="bg-transparent text-slate-800 focus:outline-none"
              />
              <span className="text-slate-300">–</span>
              <label htmlFor="to-date" className="text-slate-500">
                To
              </label>
              <input
                id="to-date"
                type="date"
                value={toDate}
                onChange={(e) => handleApplyDates(fromDate, e.target.value)}
                className="bg-transparent text-slate-800 focus:outline-none"
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => handleApplyDates("", "")}
                  className="ml-1 font-semibold text-blue-600 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void fetchTelemetry()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              <QrCode className="h-3.5 w-3.5" />
              Setup QR
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {data.vehicle_status && <VehicleStatusCard status={data.vehicle_status} />}
        <KpiCards kpis={data.kpis} heartbeat={data.heartbeat} />

        <ProfitWidget trips={data.trips} kpis={data.kpis} />

        <RouteReplayMap
          trips={data.trips}
          selectedTripId={data.selected_trip_id}
          points={data.points}
          expenses={data.expenses}
          onSelectTrip={handleSelectTrip}
          loadingPoints={loading}
        />

        <TripsAndLedger
          trips={data.trips}
          expenses={data.expenses}
          selectedTripId={data.selected_trip_id}
          onSelectTrip={handleSelectTrip}
        />
      </main>

      <SetupQrModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
