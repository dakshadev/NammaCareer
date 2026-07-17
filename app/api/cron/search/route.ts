import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { hashUrl, insertJob } from "@/lib/ingest";
import { isJSearchConfigured, searchJobs, type JSearchHit } from "@/lib/jsearch";
import { getSupabase } from "@/lib/supabase";

const DEFAULT_ROLES = ["AI intern", "ML intern"];
const DEFAULT_LOCATIONS = ["Bengaluru", "Remote"];

type Prefs = {
  roles?: string[];
  locations?: string[];
  search_cursor?: number;
};

async function ingestHits(
  hits: JSearchHit[],
  source: "notion_watchlist" | "search",
  sourceRef: string
) {
  let inserted = 0;
  for (const hit of hits) {
    const url = hit.job_apply_link;
    if (!url) continue;
    const ok = await insertJob({
      source,
      source_ref: hit.job_id ? `${sourceRef}:${hit.job_id}` : null,
      source_url: url,
      source_url_hash: hashUrl(url),
      raw_content: JSON.stringify(hit),
    });
    if (ok) inserted++;
  }
  return inserted;
}

async function pickSearchPlan(supabase: ReturnType<typeof getSupabase>) {
  const { data: neverSearched } = await supabase
    .from("watchlist_companies_active")
    .select("id, company, notion_page_id")
    .eq("active", true)
    .is("last_checked_at", null)
    .order("funded_date", { ascending: true, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (neverSearched) {
    return {
      query: `"${neverSearched.company}" internship OR engineer India`,
      source: "notion_watchlist" as const,
      watchlistId: neverSearched.id,
      sourceRef: neverSearched.notion_page_id ?? neverSearched.id,
    };
  }

  const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const { data: stale } = await supabase
    .from("watchlist_companies_active")
    .select("id, company, notion_page_id, last_checked_at")
    .eq("active", true)
    .lt("last_checked_at", fiveDaysAgo)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(1)
    .maybeSingle();

  if (stale) {
    return {
      query: `"${stale.company}" internship OR engineer India`,
      source: "notion_watchlist" as const,
      watchlistId: stale.id,
      sourceRef: stale.notion_page_id ?? stale.id,
    };
  }

  const { data: profile } = await supabase
    .from("profile")
    .select("preferences")
    .eq("id", 1)
    .maybeSingle();

  const prefs = (profile?.preferences ?? {}) as Prefs;
  const roles = prefs.roles?.length ? prefs.roles : DEFAULT_ROLES;
  const locations = prefs.locations?.length ? prefs.locations : DEFAULT_LOCATIONS;
  const cursor = typeof prefs.search_cursor === "number" ? prefs.search_cursor : 0;
  const role = roles[cursor % roles.length];
  const location = locations[0];

  await supabase
    .from("profile")
    .update({
      preferences: { ...prefs, search_cursor: cursor + 1 },
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);

  return {
    query: `${role} ${location}`,
    source: "search" as const,
    watchlistId: null as string | null,
    sourceRef: `prefs:${cursor % roles.length}`,
  };
}

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  if (!isJSearchConfigured()) {
    return NextResponse.json({ skipped: true, reason: "JSearch not configured" });
  }

  try {
    const supabase = getSupabase();
    const plan = await pickSearchPlan(supabase);
    const result = await searchJobs(plan.query, "auto");

    if (!result.ok) {
      return NextResponse.json({
        skipped: true,
        reason: result.reason ?? "auto quota used",
        weekly_used: result.weekly_used,
        weekly_limit: result.weekly_limit,
        next_allowed_at: result.next_allowed_at,
      });
    }

    const jobs_inserted = await ingestHits(result.hits, plan.source, plan.sourceRef);

    if (plan.watchlistId) {
      await supabase
        .from("watchlist_companies")
        .update({ last_checked_at: new Date().toISOString() })
        .eq("id", plan.watchlistId);
    }

    return NextResponse.json({
      skipped: false,
      query: plan.query,
      source: plan.source,
      hits: result.hits.length,
      jobs_inserted,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
