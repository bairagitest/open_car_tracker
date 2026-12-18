import { CheckCircle2, Clock } from "lucide-react";
import type { VehicleStatus } from "@/lib/types";
import { formatRegNo } from "@/lib/vehicle";

interface VehicleStatusCardProps {
  status: VehicleStatus;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function minutesSince(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.round((Date.now() - t) / 60000);
}

function syncLabel(iso: string | null): { text: string; stale: boolean } {
  const mins = minutesSince(iso);
  if (mins === null) return { text: "Waiting for first sync", stale: false };
  const stale = mins > 24 * 60;
  const age = mins < 60 ? `${mins} min ago` : mins < 24 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  return { text: `${formatWhen(iso)} (${age})`, stale };
}

/** Shows that a car's setup is done, and what is still pending (first trip, first sync). */
export function VehicleStatusCard({ status }: VehicleStatusCardProps) {
  const setupDone = status.setup_at !== null;
  const deviceLive = status.last_sync_at !== null;
  const hasTrips = status.trip_count > 0;
  const sync = syncLabel(status.last_sync_at);

  return (
    <section
      aria-label="Vehicle setup status"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`rounded-lg p-2 ${setupDone ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}
          >
            {setupDone ? <CheckCircle2 className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
          </span>
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">Vehicle</p>
            <h2 className="font-mono text-lg font-semibold text-slate-900">
              {formatRegNo(status.reg_no)}
            </h2>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${setupDone ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}
        >
          {setupDone ? "Setup done" : "Setup pending"}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-slate-500">Set up on</dt>
          <dd className="font-medium text-slate-900">{formatWhen(status.setup_at)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Device</dt>
          <dd className={`font-medium ${sync.stale ? "text-red-600" : "text-slate-900"}`}>
            {deviceLive ? `Last synced ${sync.text}` : sync.text}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Home</dt>
          <dd className={`font-medium ${status.home ? "text-slate-900" : "text-red-600"}`}>
            {status.home
              ? `Set (${status.home.lat.toFixed(4)}, ${status.home.lng.toFixed(4)})`
              : "Not set. Trips cannot start until home is set on the phone."}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Trips</dt>
          <dd className="font-medium text-slate-900">{status.trip_count}</dd>
        </div>
      </dl>

      {sync.stale && (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          No sync from the phone for over 24 hours. Check that it has data and location permission.
        </p>
      )}

      {!hasTrips && (
        <p className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Start the first trip to see details here: route, speed, tolls and fuel.
        </p>
      )}
    </section>
  );
}
