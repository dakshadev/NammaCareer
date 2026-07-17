import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { fetchFundedCompanies } from "@/lib/notion";
import { getSupabase } from "@/lib/supabase";

export const maxDuration = 60;

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  const started = Date.now();

  try {
    const { companies, pages_fetched, pages_failed } = await fetchFundedCompanies();
    const supabase = getSupabase();

    const { data: existing } = await supabase
      .from("watchlist_companies")
      .select("notion_page_id");
    const known = new Set((existing ?? []).map((r) => r.notion_page_id));

    let upserted = 0;
    for (const c of companies) {
      const isNew = !known.has(c.notion_page_id);
      const { error } = await supabase.from("watchlist_companies").upsert(
        {
          notion_page_id: c.notion_page_id,
          company: c.company,
          funded_date: c.funded_date,
          funding_round: c.funding_round,
        },
        { onConflict: "notion_page_id" }
      );
      if (error) throw error;
      if (isNew) upserted++;
    }

    const { count: active } = await supabase
      .from("watchlist_companies_active")
      .select("id", { count: "exact", head: true })
      .eq("active", true);

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 45);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const recent_in_sync = companies.filter(
      (c) => c.funded_date && c.funded_date >= cutoffStr
    ).length;

    return NextResponse.json({
      ok: true,
      fetched: companies.length,
      upserted,
      active: active ?? 0,
      recent_in_sync,
      pages_fetched,
      pages_failed,
      duration_ms: Date.now() - started,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: String(e), duration_ms: Date.now() - started },
      { status: 200 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
