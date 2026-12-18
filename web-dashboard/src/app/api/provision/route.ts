import crypto from "crypto";
import { NextResponse } from "next/server";
import { normalizeRegNo } from "@/lib/vehicle";
import { registerVehicle } from "@/lib/db";

export const dynamic = "force-dynamic";

const DEFAULT_DIALER_CODE = "*#*#39473#*#*";
const DEFAULT_PUBLIC_ORIGIN = "https://opencartrack.vercel.app";

function pinMatches(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/** null = not provided; "invalid" = provided but out of range or not a number. */
function parseOptionalNumber(raw: string | null, min: number, max: number): number | null | "invalid" {
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) return "invalid";
  return Math.round(value * 100) / 100;
}

/**
 * Public origin for the install link. Uses the production URL on Vercel,
 * then the request origin, and finally the documented default.
 */
function resolvePublicOrigin(request: Request): string {
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }
  return new URL(request.url).origin || DEFAULT_PUBLIC_ORIGIN;
}

/**
 * Returns the install URL that the setup QR encodes:
 *   https://<domain>/install?config=<base64url({api_url, api_secret, dialer_code})>
 * If ADMIN_PIN is set, the caller must send it in the `x-admin-pin` header.
 */
export async function GET(request: Request) {
  const expectedPin = process.env.ADMIN_PIN?.trim();
  if (expectedPin) {
    const providedPin = request.headers.get("x-admin-pin")?.trim() ?? "";
    if (!providedPin || !pinMatches(providedPin, expectedPin)) {
      return NextResponse.json(
        { error: "Admin PIN required" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const apiSecret = process.env.API_SECRET?.trim();
  if (!apiSecret) {
    return NextResponse.json(
      { error: "API_SECRET is not configured on the server" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const origin = resolvePublicOrigin(request);
  const { searchParams } = new URL(request.url);
  const mileage = parseOptionalNumber(searchParams.get("mileage_kmpl"), 1, 60);
  const rate = parseOptionalNumber(searchParams.get("rate_per_km"), 0, 500);
  const rawRegNo = searchParams.get("reg_no");
  const regNo = rawRegNo && rawRegNo.trim() ? normalizeRegNo(rawRegNo) : null;
  if (mileage === "invalid" || rate === "invalid" || (rawRegNo?.trim() && !regNo)) {
    return NextResponse.json(
      {
        error:
          "mileage_kmpl must be 1–60 km/L, rate_per_km must be 0–500 ₹/km, and reg_no must be letters and digits",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (regNo) {
    // Generating the setup QR for a car marks it as set up in the dashboard.
    await registerVehicle(regNo, { rate, mileage }).catch((err) => console.error("registerVehicle failed:", err));
  }

  const config = {
    api_url: origin,
    api_secret: apiSecret,
    dialer_code: DEFAULT_DIALER_CODE,
    ...(mileage !== null ? { mileage_kmpl: mileage } : {}),
    ...(rate !== null ? { rate_per_km: rate } : {}),
    ...(regNo ? { vehicle_reg_no: regNo } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(config), "utf8").toString("base64url");
  const installUrl = `${origin}/install?config=${encoded}`;

  return NextResponse.json(
    { install_url: installUrl, api_url: origin },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
