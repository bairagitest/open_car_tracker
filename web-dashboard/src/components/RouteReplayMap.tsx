"use client";

import { placeLabel } from "@/lib/place";
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import {
  AlertTriangle,
  Gauge,
  MapPin,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import type { ExpenseRecord, TelemetryPoint, TripSummary } from "@/lib/types";

interface RouteReplayMapProps {
  trips: TripSummary[];
  selectedTripId: string | null;
  points: TelemetryPoint[];
  expenses: ExpenseRecord[];
  onSelectTrip: (tripId: string) => void;
  loadingPoints?: boolean;
  /** Home point from the phone. Drawn as a 150 m circle so the home-only rule is visible. */
  home?: { lat: number; lng: number } | null;
}

const HOME_RADIUS_M = 150;

function homeCircleGeoJson(lat: number, lng: number) {
  const coords: [number, number][] = [];
  const dLat = HOME_RADIUS_M / 111320;
  const dLng = HOME_RADIUS_M / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    coords.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return {
    type: "FeatureCollection" as const,
    features: [{ type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: [coords] } }],
  };
}

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-tiles",
      type: "raster",
      source: "osm",
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function buildSegmentGeoJson(points: TelemetryPoint[]) {
  const features = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    features.push({
      type: "Feature" as const,
      properties: {
        speed: (a.speed_kmph + b.speed_kmph) / 2,
      },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [a.lng, a.lat],
          [b.lng, b.lat],
        ],
      },
    });
  }
  return {
    type: "FeatureCollection" as const,
    features,
  };
}

function findNearestPointForTimestamp(
  points: TelemetryPoint[],
  targetIso: string
): TelemetryPoint | null {
  if (points.length === 0) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return points[Math.floor(points.length / 2)];

  let best = points[0];
  let bestDiff = Math.abs(Date.parse(best.timestamp) - targetMs);
  for (const pt of points) {
    const diff = Math.abs(Date.parse(pt.timestamp) - targetMs);
    if (diff < bestDiff) {
      best = pt;
      bestDiff = diff;
    }
  }
  return best;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function RouteReplayMap({
  trips,
  selectedTripId,
  points,
  expenses,
  onSelectTrip,
  loadingPoints = false,
  home = null,
}: RouteReplayMapProps) {
  const homeRef = useRef(home);
  homeRef.current = home;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapLoadedRef = useRef(false);
  const staticMarkersRef = useRef<maplibregl.Marker[]>([]);
  const carMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [replayIndex, setReplayIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 5>(1);

  const selectedTrip = useMemo(
    () => trips.find((t) => t.trip_id === selectedTripId) ?? null,
    [trips, selectedTripId]
  );

  const tripTolls = useMemo(() => {
    if (!selectedTripId) return [];
    return expenses.filter(
      (e) =>
        e.trip_id === selectedTripId &&
        (e.category === "TOLL_GPS" || e.category === "TOLL_FASTAG_SMS")
    );
  }, [expenses, selectedTripId]);

  const activePoint =
    points.length > 0
      ? points[Math.min(replayIndex, points.length - 1)]
      : null;

  // Reset replay cursor when trip or point list changes
  useEffect(() => {
    setIsPlaying(false);
    setReplayIndex(0);
  }, [selectedTripId, points.length]);

  // Replay timer loop
  useEffect(() => {
    if (!isPlaying || points.length <= 1) return;
    const intervalMs = Math.max(120, Math.round(700 / playbackSpeed));
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= points.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackSpeed, points.length]);

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OSM_STYLE,
      center: [85.84, 20.15],
      zoom: 9.5,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-right");

    map.on("load", () => {
      mapLoadedRef.current = true;
      const h = homeRef.current;
      if (h) {
        map.addSource("home-radius", { type: "geojson", data: homeCircleGeoJson(h.lat, h.lng) });
        map.addLayer({
          id: "home-radius-fill",
          type: "fill",
          source: "home-radius",
          paint: { "fill-color": "#0ea5e9", "fill-opacity": 0.12 },
        });
        map.addLayer({
          id: "home-radius-line",
          type: "line",
          source: "home-radius",
          paint: { "line-color": "#0284c7", "line-width": 1.5, "line-dasharray": [2, 2] },
        });
      }
      map.addSource("route-segments", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route-segments",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#0f172a",
          "line-width": 7,
          "line-opacity": 0.25,
        },
      });

      map.addLayer({
        id: "route-speed-line",
        type: "line",
        source: "route-segments",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-width": 4.5,
          "line-color": [
            "interpolate",
            ["linear"],
            ["get", "speed"],
            0,
            "#64748b",
            25,
            "#f59e0b",
            55,
            "#10b981",
            85,
            "#ef4444",
          ],
        },
      });
    });

    mapRef.current = map;

    return () => {
      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];
      carMarkerRef.current?.remove();
      carMarkerRef.current = null;
      mapLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update route geometry, static markers (start/end/tolls/harsh), and bounds when points change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyRouteToMap = () => {
      const source = map.getSource("route-segments") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (source) {
        source.setData(buildSegmentGeoJson(points));
      }

      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];

      if (points.length === 0) return;

      const bounds = new maplibregl.LngLatBounds();
      for (const p of points) {
        bounds.extend([p.lng, p.lat]);
      }
      map.fitBounds(bounds, { padding: 56, maxZoom: 14, duration: 500 });

      // Start pin
      const startPt = points[0];
      const startEl = document.createElement("div");
      startEl.className =
        "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-[11px] font-bold text-white shadow-md cursor-pointer";
      startEl.textContent = "S";
      const startMarker = new maplibregl.Marker({ element: startEl })
        .setLngLat([startPt.lng, startPt.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 14 }).setHTML(
            `<div><strong>Start:</strong> ${
              placeLabel(selectedTrip?.start_village || startPt.village_name, selectedTrip?.start_coords) || "Origin"
            }<br/><span style="color:#64748b">${formatTime(
              startPt.timestamp
            )}</span></div>`
          )
        )
        .addTo(map);
      staticMarkersRef.current.push(startMarker);

      // End pin
      const endPt = points[points.length - 1];
      const endEl = document.createElement("div");
      endEl.className =
        "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-900 text-[11px] font-bold text-white shadow-md cursor-pointer";
      endEl.textContent = "E";
      const endMarker = new maplibregl.Marker({ element: endEl })
        .setLngLat([endPt.lng, endPt.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 14 }).setHTML(
            `<div><strong>End:</strong> ${
              placeLabel(selectedTrip?.end_village || endPt.village_name, selectedTrip?.end_coords) || "Destination"
            }<br/><span style="color:#64748b">${formatTime(
              endPt.timestamp
            )}</span></div>`
          )
        )
        .addTo(map);
      staticMarkersRef.current.push(endMarker);

      // Harsh braking / cornering markers
      for (const pt of points) {
        if (!pt.is_harsh_event) continue;
        const harshEl = document.createElement("div");
        harshEl.className =
          "flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-rose-600 text-[11px] font-bold text-white shadow-md cursor-pointer";
        harshEl.textContent = "!";
        const harshMarker = new maplibregl.Marker({ element: harshEl })
          .setLngLat([pt.lng, pt.lat])
          .setPopup(
            new maplibregl.Popup({ offset: 12 }).setHTML(
              `<div><strong style="color:#e11d48">${
                pt.harsh_type || "HARSH_EVENT"
              }</strong><br/>Speed: ${pt.speed_kmph.toFixed(1)} km/h<br/>${
                pt.village_name || ""
              }</div>`
            )
          )
          .addTo(map);
        staticMarkersRef.current.push(harshMarker);
      }

      // Toll plaza markers (₹)
      for (const toll of tripTolls) {
        const pt = findNearestPointForTimestamp(points, toll.timestamp);
        if (!pt) continue;
        const tollEl = document.createElement("div");
        tollEl.className =
          "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-xs font-bold text-white shadow-md cursor-pointer";
        tollEl.textContent = "₹";
        const tollMarker = new maplibregl.Marker({ element: tollEl })
          .setLngLat([pt.lng, pt.lat])
          .setPopup(
            new maplibregl.Popup({ offset: 14 }).setHTML(
              `<div><strong>${toll.plaza_or_vendor}</strong><br/>₹${toll.amount_inr.toFixed(
                0
              )} (${toll.category})${
                toll.is_return_discount
                  ? '<br/><span style="color:#059669;font-weight:600">24h Return Discount Applied</span>'
                  : ""
              }</div>`
            )
          )
          .addTo(map);
        staticMarkersRef.current.push(tollMarker);
      }
    };

    if (mapLoadedRef.current) {
      applyRouteToMap();
    } else {
      map.once("load", applyRouteToMap);
    }
  }, [points, tripTolls, selectedTrip]);

  // Update animated vehicle replay marker on scrubber/playback tick
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activePoint) {
      carMarkerRef.current?.remove();
      carMarkerRef.current = null;
      return;
    }

    if (!carMarkerRef.current) {
      const carEl = document.createElement("div");
      carEl.className =
        "flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-lg ring-4 ring-blue-500/25";
      carEl.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L19 21L12 17L5 21L12 2Z"/></svg>`;
      carMarkerRef.current = new maplibregl.Marker({
        element: carEl,
        rotationAlignment: "map",
      })
        .setLngLat([activePoint.lng, activePoint.lat])
        .setRotation(activePoint.bearing || 0)
        .addTo(map);
    } else {
      carMarkerRef.current
        .setLngLat([activePoint.lng, activePoint.lat])
        .setRotation(activePoint.bearing || 0);
    }
  }, [activePoint]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Map Header & Trip Selector */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Interactive Route Replay
          </h2>
          <p className="text-xs text-slate-500">
            Speed-coded OpenStreetMap trace with toll plazas (₹) and harsh
            driving events (!)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="trip-selector" className="sr-only">
            Select Trip
          </label>
          <select
            id="trip-selector"
            value={selectedTripId ?? ""}
            onChange={(e) => onSelectTrip(e.target.value)}
            className="min-w-[260px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            {trips.length === 0 ? (
              <option value="">No trips logged yet</option>
            ) : (
              trips.map((trip) => (
                <option key={trip.trip_id} value={trip.trip_id}>
                  {trip.date} • {placeLabel(trip.start_village, trip.start_coords)} → {placeLabel(trip.end_village, trip.end_coords)} (
                  {trip.distance_km.toFixed(1)} km)
                </option>
              ))
            )}
          </select>

          {/* Speed Legend */}
          <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-slate-500" />
              Idle
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              &lt;35
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              35–75
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              85+ km/h
            </span>
          </div>
        </div>
      </div>

      {/* Map Canvas */}
      <div className="relative h-[420px] w-full bg-slate-100">
        <div ref={containerRef} className="h-full w-full" />

        {loadingPoints && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
            <span className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow">
              Loading GPS points…
            </span>
          </div>
        )}

        {/* Live Telemetry Overlay */}
        {activePoint && (
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs shadow-md backdrop-blur">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
              <Gauge className="h-3.5 w-3.5 text-blue-600" />
              {activePoint.speed_kmph.toFixed(1)} km/h
            </span>
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center gap-1 text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-emerald-600" />
              {activePoint.village_name ||
                `${activePoint.lat.toFixed(4)}, ${activePoint.lng.toFixed(4)}`}
            </span>
            <span className="text-slate-300">|</span>
            <span className="font-mono text-[11px] text-slate-500">
              {formatTime(activePoint.timestamp)}
            </span>
            {activePoint.is_harsh_event && (
              <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                {activePoint.harsh_type || "HARSH"}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Replay Scrubber Footer */}
      <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={points.length <= 1}
            onClick={() => {
              if (replayIndex >= points.length - 1) setReplayIndex(0);
              setIsPlaying((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Replay
              </>
            )}
          </button>

          <button
            type="button"
            disabled={points.length === 0}
            onClick={() => {
              setIsPlaying(false);
              setReplayIndex(0);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="Reset replay"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white text-xs">
            {([1, 2, 5] as const).map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackSpeed(rate)}
                className={`px-2 py-1 font-medium transition ${
                  playbackSpeed === rate
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-1 items-center gap-3">
          <input
            type="range"
            aria-label="Trip replay timeline"
            min={0}
            max={Math.max(0, points.length - 1)}
            value={Math.min(replayIndex, Math.max(0, points.length - 1))}
            disabled={points.length <= 1}
            onChange={(e) => {
              setIsPlaying(false);
              setReplayIndex(Number(e.target.value));
            }}
            className="h-1.5 w-full cursor-pointer accent-blue-600"
          />
          <span className="shrink-0 font-mono text-xs text-slate-500">
            {points.length > 0 ? `${replayIndex + 1}/${points.length}` : "0/0"}
          </span>
        </div>

        {selectedTrip && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="rounded bg-white px-2 py-1 font-medium shadow-sm ring-1 ring-slate-200">
              Avg {selectedTrip.avg_speed_kmph.toFixed(0)} / Max{" "}
              {selectedTrip.max_speed_kmph.toFixed(0)} km/h
            </span>
            <span className="rounded bg-white px-2 py-1 font-medium shadow-sm ring-1 ring-slate-200">
              {selectedTrip.duration_min}m ({selectedTrip.idle_min}m idle)
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
