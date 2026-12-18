import { NextResponse } from "next/server";
import { unauthorizedResponse, verifyBearerToken } from "@/lib/auth";
import { getDashboardTelemetry, ingestTelemetry } from "@/lib/db";
import type { TelemetryIngestPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const tripId = searchParams.get("trip_id") || undefined;
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;
    const vehicle = searchParams.get("vehicle") || undefined;
    const includeTest = searchParams.get("include_test") === "1";

    const data = await getDashboardTelemetry({ tripId, from, to, vehicle, includeTest });
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    console.error("GET /api/telemetry failed:", error);
    return NextResponse.json(
      { error: "Failed to load telemetry data" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!verifyBearerToken(request)) {
    return unauthorizedResponse();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Payload must be a JSON object" },
      { status: 400 }
    );
  }

  const payload = body as Partial<TelemetryIngestPayload>;
  if (!payload.device_id || typeof payload.device_id !== "string") {
    return NextResponse.json(
      { error: "Missing or invalid device_id" },
      { status: 400 }
    );
  }

  try {
    const result = await ingestTelemetry({
      device_id: payload.device_id,
      vehicle_reg_no: payload.vehicle_reg_no ?? null,
      home: payload.home ?? null,
      trips: Array.isArray(payload.trips) ? payload.trips : [],
      points: Array.isArray(payload.points) ? payload.points : [],
      tolls: Array.isArray(payload.tolls) ? payload.tolls : [],
    });

    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    console.error("POST /api/telemetry failed:", error);
    return NextResponse.json(
      { error: "Failed to persist telemetry batch" },
      { status: 500 }
    );
  }
}
