import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import {
  huntCompany,
  huntPreferences,
  isTavilyConfigured,
  markWatchlistChecked,
  pickWatchlistCompany,
} from "@/lib/hunter";
import { recordSourceRun } from "@/lib/source-runs";
import { getSupabase } from "@/lib/supabase";
import { drainJobs } from "@/lib/worker";

export const maxDuration = 60;

const DEFAULT_ROLES = ["AI intern", "ML intern"];
const DEFAULT_LOCATIONS = ["Bengaluru", "Remote"];

type Prefs = {
  roles?: string[];
  locations?: string[];
  search_cursor?: number;
};

async function prefsHuntTarget(supabase: ReturnType<typeof getSupabase>) {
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

  return { role, location };
}

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  const slot =
    req.nextUrl.searchParams.get("slot") ??
    req.nextUrl.searchParams.get("kind") ??
    "company";

  try {
    const supabase = getSupabase();

    if (slot === "preferences" || slot === "prefs") {
      if (!isTavilyConfigured()) {
        return NextResponse.json({
          skipped: true,
          reason: "Tavily not configured",
          slot: "preferences",
        });
      }

      const { role, location } = await prefsHuntTarget(supabase);
      const result = await huntPreferences(role, location, "auto");
      const drain = await drainJobs(8);

      await recordSourceRun({
        source: "hunter_search",
        ingested: result.jobs_inserted,
        errors: drain.results.filter((r) => !r.idle && r.status === "error").length,
        note: `auto prefs: ${role} ${location} · found ${result.jobs_found} · ${result.status}`,
      });

      return NextResponse.json({
        skipped: false,
        slot: "preferences",
        role,
        location,
        ...result,
        drain,
      });
    }

    // default: company
    const company = await pickWatchlistCompany();
    if (!company) {
      // Fall through to preferences if no watchlist target
      if (!isTavilyConfigured()) {
        return NextResponse.json({
          skipped: true,
          reason: "no watchlist company and Tavily not configured",
        });
      }
      const { role, location } = await prefsHuntTarget(supabase);
      const result = await huntPreferences(role, location, "auto");
      const drain = await drainJobs(8);
      await recordSourceRun({
        source: "hunter_search",
        ingested: result.jobs_inserted,
        errors: drain.results.filter((r) => !r.idle && r.status === "error").length,
        note: `auto prefs (no watchlist): ${role} ${location}`,
      });
      return NextResponse.json({
        skipped: false,
        slot: "preferences",
        role,
        location,
        ...result,
        drain,
      });
    }

    const result = await huntCompany(company.company, "auto");
    await markWatchlistChecked(company.id);
    const drain = await drainJobs(8);

    await recordSourceRun({
      source: result.strategy === "ats" ? "hunter_ats" : "hunter_web",
      ingested: result.jobs_inserted,
      errors: drain.results.filter((r) => !r.idle && r.status === "error").length,
      note: `auto company: ${company.company} · ${result.strategy} · ${result.status}`,
    });

    return NextResponse.json({
      skipped: false,
      slot: "company",
      company: company.company,
      watchlist_id: company.id,
      ...result,
      drain,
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
