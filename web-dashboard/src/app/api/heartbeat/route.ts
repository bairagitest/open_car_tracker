import { NextResponse } from "next/server";
import { unauthorizedResponse, verifyBearerToken } from "@/lib/auth";
import { getHeartbeatStatus, ingestHeartbeat } from "@/lib/db";
import type { HeartbeatPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getHeartbeatStatus();
    return NextResponse.json(status, { status: 200 });
  } catch (error) {
    console.error("GET /api/heartbeat failed:", error);
    return NextResponse.json(
      { error: "Failed to load heartbeat status" },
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

  const payload = body as Partial<HeartbeatPayload>;
  if (!payload.device_id || !payload.timestamp) {
    return NextResponse.json(
      { error: "Missing required fields: device_id and timestamp" },
      { status: 400 }
    );
  }

  try {
    await ingestHeartbeat({
      device_id: String(payload.device_id),
      timestamp: String(payload.timestamp),
      battery_pct: Number(payload.battery_pct ?? 0),
      location_permission_ok: Boolean(payload.location_permission_ok),
      bt_enabled: Boolean(payload.bt_enabled),
      app_version: String(payload.app_version ?? "1.0.0"),
    });

    const status = await getHeartbeatStatus();
    return NextResponse.json({ ok: true, ...status }, { status: 200 });
  } catch (error) {
    console.error("POST /api/heartbeat failed:", error);
    return NextResponse.json(
      { error: "Failed to persist heartbeat" },
      { status: 500 }
    );
  }
}
