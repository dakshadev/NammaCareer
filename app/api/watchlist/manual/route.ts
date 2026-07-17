import { NextRequest, NextResponse } from "next/server";
import { addManualWatchlistCompany } from "@/lib/notion";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const company = typeof body.company === "string" ? body.company.trim() : "";
    if (!company) {
      return NextResponse.json({ error: "company is required" }, { status: 400 });
    }

    const funded_date =
      typeof body.funded_date === "string" && body.funded_date
        ? body.funded_date.slice(0, 10)
        : null;

    const result = await addManualWatchlistCompany({ company, funded_date });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
