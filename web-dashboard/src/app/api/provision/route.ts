import crypto from "crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_DIALER_CODE = "*#*#39473#*#*";
const DEFAULT_PUBLIC_ORIGIN = "https://opencartrack.vercel.app";

function pinMatches(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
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
  const config = {
    api_url: origin,
    api_secret: apiSecret,
    dialer_code: DEFAULT_DIALER_CODE,
  };
  const encoded = Buffer.from(JSON.stringify(config), "utf8").toString("base64url");
  const installUrl = `${origin}/install?config=${encoded}`;

  return NextResponse.json(
    { install_url: installUrl, api_url: origin },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
