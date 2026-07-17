import { NextRequest, NextResponse } from "next/server";
import { hashUrl, insertJob } from "@/lib/ingest";
import { isJSearchConfigured, searchJobs, type JSearchHit } from "@/lib/jsearch";
import { getJSearchQuotaStatus } from "@/lib/quota";
import { getSupabase } from "@/lib/supabase";

const DEFAULT_ROLES = ["AI intern", "ML intern"];
const DEFAULT_LOCATIONS = ["Bengaluru", "Remote"];

async function ingestHits(hits: JSearchHit[]) {
  let inserted = 0;
  for (const hit of hits) {
    const url = hit.job_apply_link;
    if (!url) continue;
    const ok = await insertJob({
      source: "search",
      source_ref: hit.job_id ?? null,
      source_url: url,
      source_url_hash: hashUrl(url),
      raw_content: JSON.stringify(hit),
    });
    if (ok) inserted++;
  }
  return inserted;
}

async function buildDefaultQuery(): Promise<string> {
  const supabase = getSupabase();
  const { data: profile } = await supabase
    .from("profile")
    .select("preferences")
    .eq("id", 1)
    .maybeSingle();

  const prefs = (profile?.preferences ?? {}) as {
    roles?: string[];
    locations?: string[];
  };
  const roles = prefs.roles?.length ? prefs.roles : DEFAULT_ROLES;
  const locations = prefs.locations?.length ? prefs.locations : DEFAULT_LOCATIONS;
  return `${roles[0]} ${locations[0]}`;
}

export async function GET() {
  if (!isJSearchConfigured()) {
    return NextResponse.json({ configured: false });
  }

  try {
    const quota = await getJSearchQuotaStatus();
    return NextResponse.json({ configured: true, ...quota });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isJSearchConfigured()) {
    return NextResponse.json({ error: "JSearch not configured" }, { status: 503 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const query =
      typeof body.query === "string" && body.query.trim()
        ? body.query.trim()
        : await buildDefaultQuery();

    const result = await searchJobs(query, "manual");

    if (!result.ok) {
      return NextResponse.json(
        {
          skipped: true,
          reason: result.reason,
          weekly_used: result.weekly_used,
          weekly_limit: result.weekly_limit,
          next_allowed_at: result.next_allowed_at,
        },
        { status: 429 }
      );
    }

    const jobs_inserted = await ingestHits(result.hits);

    return NextResponse.json({
      skipped: false,
      query,
      hits: result.hits.length,
      jobs_inserted,
      message: `${jobs_inserted} new jobs sent to processing`,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
