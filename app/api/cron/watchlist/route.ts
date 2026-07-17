import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { fetchFundedCompanies } from "@/lib/notion";
import { getSupabase } from "@/lib/supabase";

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const companies = await fetchFundedCompanies();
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

    return NextResponse.json({
      fetched: companies.length,
      upserted,
      active: active ?? 0,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 200 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
