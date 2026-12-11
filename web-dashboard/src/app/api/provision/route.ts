import crypto from "crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_DIALER_CODE = "*#*#39473#*#*";

function pinMatches(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Permanent production URL when deployed on Vercel, otherwise the request origin.
 * VERCEL_PROJECT_PRODUCTION_URL is a bare host (no scheme), so we add https://.
 */
function resolveApiUrl(request: Request): string {
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }
  return new URL(request.url).origin;
}

/**
 * Returns the values the Android app needs to provision itself from a QR code.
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

  return NextResponse.json(
    {
      api_url: resolveApiUrl(request),
      api_secret: apiSecret,
      dialer_code: DEFAULT_DIALER_CODE,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
