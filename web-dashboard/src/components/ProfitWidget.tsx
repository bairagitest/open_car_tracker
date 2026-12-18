"use client";

import { useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import type { DashboardKPIs, TripSummary } from "@/lib/types";

export const BATA_THRESHOLD_KM = 200;

interface ProfitWidgetProps {
  trips: TripSummary[];
  kpis: DashboardKPIs;
  /** Rate per km from the car's setup QR. Pre-fills the field. */
  setupRatePerKm?: number | null;
}

function parseAmount(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function ProfitWidget({ trips, kpis, setupRatePerKm }: ProfitWidgetProps) {
  const [ratePerKm, setRatePerKm] = useState(setupRatePerKm ? String(setupRatePerKm) : "");
  const [bataAmount, setBataAmount] = useState("");

  const summary = useMemo(() => {
    const rate = parseAmount(ratePerKm);
    const bata = parseAmount(bataAmount);
    const totalKm = trips.reduce((sum, t) => sum + t.distance_km, 0);
    const bataTrips = trips.filter((t) => t.distance_km > BATA_THRESHOLD_KM);
    const bataTotal = bataTrips.length * bata;
    const revenue = totalKm * rate;
    // Our fuel cost and return-trip tolls come from the server KPIs (see db.ts computeKPIs).
    // Single-side tolls are collected from the customer, so they are not a cost.
    const fuel = kpis.our_fuel_cost_inr;
    const returnTolls = kpis.return_toll_cost_inr;
    const costs = fuel + returnTolls + bataTotal;
    const profit = revenue - costs;
    return { rate, totalKm, bataTrips: bataTrips.length, bataTotal, revenue, fuel, returnTolls, costs, profit };
  }, [trips, kpis, ratePerKm, bataAmount]);

  const fmt = (n: number) =>
    `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Trip Profit Calculator
        </span>
        <span className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
          <Calculator className="h-4 w-4" />
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-slate-600">
          Price per km (₹)
          <input
            type="number"
            min="0"
            step="0.5"
            inputMode="decimal"
            value={ratePerKm}
            onChange={(e) => setRatePerKm(e.target.value)}
            placeholder={setupRatePerKm ? "" : "Set rate"}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </label>
        <label className="text-xs font-medium text-slate-600">
          Driver bata per trip over {BATA_THRESHOLD_KM} km (₹)
          <input
            type="number"
            min="0"
            step="1"
            inputMode="decimal"
            value={bataAmount}
            onChange={(e) => setBataAmount(e.target.value)}
            placeholder="e.g. 300"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </label>
      </div>

      <div className="mt-4 flex items-baseline gap-2">
        <span
          className={`text-3xl font-bold tracking-tight ${
            summary.profit < 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {fmt(summary.profit)}
        </span>
        <span className="text-sm font-medium text-slate-500">total profit</span>
      </div>

      <dl className="mt-3 space-y-1 text-xs text-slate-600">
        <div className="flex justify-between">
          <dt>Revenue ({summary.totalKm.toFixed(1)} km × ₹{summary.rate})</dt>
          <dd>{fmt(summary.revenue)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Our fuel cost (burned − user-paid)</dt>
          <dd>− {fmt(summary.fuel)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Return-trip tolls (paid by us)</dt>
          <dd>− {fmt(summary.returnTolls)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>
            Driver bata ({summary.bataTrips} trip{summary.bataTrips === 1 ? "" : "s"} &gt; {BATA_THRESHOLD_KM} km)
          </dt>
          <dd>− {fmt(summary.bataTotal)}</dd>
        </div>
      </dl>
    </div>
  );
}
