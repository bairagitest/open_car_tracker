import crypto from "crypto";
import { NextResponse } from "next/server";

export function verifyBearerToken(request: Request): boolean {
  const expectedSecret = process.env.API_SECRET;
  if (!expectedSecret || expectedSecret.trim().length === 0) {
    return false;
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader) {
    return false;
  }

  const spaceIdx = authHeader.indexOf(" ");
  if (spaceIdx === -1) {
    return false;
  }

  const scheme = authHeader.slice(0, spaceIdx);
  const token = authHeader.slice(spaceIdx + 1).trim();
  if (scheme.toLowerCase() !== "bearer" || token.length === 0) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedSecret, "utf8");
  const tokenBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== tokenBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, tokenBuf);
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: "Unauthorized: invalid or missing Bearer token" },
    { status: 401 }
  );
}
