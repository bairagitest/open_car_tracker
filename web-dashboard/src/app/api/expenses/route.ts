import { NextResponse } from "next/server";
import { unauthorizedResponse, verifyBearerToken } from "@/lib/auth";
import { getExpenses, ingestExpenses } from "@/lib/db";
import type { ExpenseRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category") || undefined;
    const tripId = searchParams.get("trip_id") || undefined;
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;

    const data = await getExpenses({ category, tripId, from, to });
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    console.error("GET /api/expenses failed:", error);
    return NextResponse.json(
      { error: "Failed to load expenses" },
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

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Payload must be an expense object or { expenses: [...] }" },
      { status: 400 }
    );
  }

  let items: ExpenseRecord[];
  if ("expenses" in body && Array.isArray((body as { expenses: unknown }).expenses)) {
    items = (body as { expenses: ExpenseRecord[] }).expenses;
  } else if (!Array.isArray(body)) {
    items = [body as ExpenseRecord];
  } else {
    items = body as ExpenseRecord[];
  }

  if (items.length === 0) {
    return NextResponse.json(
      { ok: true, inserted: 0, auto_linked: 0 },
      { status: 200 }
    );
  }

  for (const item of items) {
    if (
      !item.event_id ||
      !item.timestamp ||
      !item.category ||
      !item.plaza_or_vendor ||
      typeof item.amount_inr !== "number"
    ) {
      return NextResponse.json(
        {
          error:
            "Each expense requires event_id, timestamp, category, plaza_or_vendor, and numeric amount_inr",
        },
        { status: 400 }
      );
    }
  }

  try {
    const result = await ingestExpenses(items);
    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    console.error("POST /api/expenses failed:", error);
    return NextResponse.json(
      { error: "Failed to persist expenses" },
      { status: 500 }
    );
  }
}
