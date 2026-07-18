import { NextResponse } from "next/server";
import { isGmailConfigured } from "@/lib/gmail";
import { isTavilyConfigured } from "@/lib/hunter";
import { isNotionConfigured } from "@/lib/notion";
import { latestSourceRun } from "@/lib/source-runs";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function gmailPrereqs() {
  const client_id = Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
  const client_secret = Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim());
  const refresh_token = Boolean(process.env.GOOGLE_REFRESH_TOKEN?.trim());
  const missing: string[] = [];
  if (!client_id) missing.push("GOOGLE_CLIENT_ID");
  if (!client_secret) missing.push("GOOGLE_CLIENT_SECRET");
  if (!refresh_token) missing.push("GOOGLE_REFRESH_TOKEN");
  return { client_id, client_secret, refresh_token, missing };
}

function extractSubject(raw: string | null): string {
  if (!raw) return "(no subject)";
  const m = raw.match(/^Subject:\s*(.+)$/im);
  return m?.[1]?.trim() || "(no subject)";
}

function emailVerdict(job: {
  status: string;
  notes: string | null;
}): { placement: boolean; label: string } {
  if (
    job.status === "closed" &&
    (job.notes ?? "").toLowerCase().includes("not placement")
  ) {
    return { placement: false, label: "not placement ✗" };
  }
  if (job.status === "error") {
    return { placement: false, label: "error ✗" };
  }
  return { placement: true, label: "placement ✓" };
}

function nextCronEstimate(lastAt: string | null, intervalMinutes: number) {
  if (!lastAt) return null;
  const next = new Date(Date.parse(lastAt) + intervalMinutes * 60 * 1000);
  return next.toISOString();
}

function heartbeat(
  run: Awaited<ReturnType<typeof latestSourceRun>>,
  nextMinutes: number
) {
  if (!run) {
    return {
      last_run_at: null as string | null,
      last_result: null as string | null,
      next_run_at: null as string | null,
      ingested: 0,
      errors: 0,
      note: null as string | null,
    };
  }
  const passed = Math.max(0, run.ingested - run.errors);
  return {
    last_run_at: run.ran_at,
    last_result: `${run.ingested} ingested · ${passed} passed screening · ${run.errors} error`,
    next_run_at: nextMinutes > 0 ? nextCronEstimate(run.ran_at, nextMinutes) : null,
    ingested: run.ingested,
    errors: run.errors,
    note: run.note,
  };
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false });
  }

  try {
    const supabase = getSupabase();
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const { count: emailToday } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("source", "email")
      .gte("created_at", startOfDay.toISOString());

    const { count: activeCompanies } = await supabase
      .from("watchlist_companies_active")
      .select("id", { count: "exact", head: true })
      .eq("active", true);

    const { data: watchlistCompanies } = await supabase
      .from("watchlist_companies_active")
      .select("id, company, last_checked_at, active")
      .eq("active", true)
      .order("company", { ascending: true });

    const { data: profile } = await supabase
      .from("profile")
      .select("preferences")
      .eq("id", 1)
      .maybeSingle();

    const { data: lastEmail } = await supabase
      .from("jobs")
      .select("created_at")
      .eq("source", "email")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { count: searchJobsToday } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .in("source", ["search", "hunter_ats", "hunter_web", "hunter_search"])
      .gte("created_at", startOfDay.toISOString());

    const { data: lastSearchQuota, error: quotaError } = await supabase
      .from("api_quota")
      .select("called_at, kind, query")
      .order("called_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const [
      emailRun,
      searchRun,
      watchlistRun,
      manualRun,
      atsRun,
      webRun,
      huntSearchRun,
    ] = await Promise.all([
      latestSourceRun("email").catch(() => null),
      latestSourceRun("search").catch(() => null),
      latestSourceRun("notion_watchlist").catch(() => null),
      latestSourceRun("manual").catch(() => null),
      latestSourceRun("hunter_ats").catch(() => null),
      latestSourceRun("hunter_web").catch(() => null),
      latestSourceRun("hunter_search").catch(() => null),
    ]);

    const hunterRuns = [atsRun, webRun, huntSearchRun, searchRun].filter(Boolean);
    const latestHunter =
      hunterRuns.sort((a, b) => Date.parse(b!.ran_at) - Date.parse(a!.ran_at))[0] ??
      null;

    const { data: recentEmails } = await supabase
      .from("jobs")
      .select("id, status, notes, raw_content, created_at")
      .eq("source", "email")
      .in("status", [
        "in_review",
        "closed",
        "approved",
        "declined",
        "error",
        "applied",
        "interview",
        "offer",
        "parsed",
        "evaluated",
      ])
      .order("created_at", { ascending: false })
      .limit(3);

    const email_verdicts = (recentEmails ?? []).map((j) => {
      const v = emailVerdict(j);
      return {
        id: j.id,
        subject: extractSubject(j.raw_content),
        status: j.status,
        placement: v.placement,
        label: v.label,
        created_at: j.created_at,
      };
    });

    const prereqs = gmailPrereqs();

    return NextResponse.json({
      gmail: {
        configured: isGmailConfigured(),
        ingested_today: emailToday ?? 0,
        last_poll_at: lastEmail?.created_at ?? emailRun?.ran_at ?? null,
        prereqs,
        missing: prereqs.missing,
        setup_hints: {
          GOOGLE_CLIENT_ID:
            "Create an OAuth client in Google Cloud Console > APIs & Services > Credentials; add the Client ID to Vercel env.",
          GOOGLE_CLIENT_SECRET:
            "Copy the OAuth client secret from the same Google Cloud credential; add GOOGLE_CLIENT_SECRET to Vercel env.",
          GOOGLE_REFRESH_TOKEN:
            "Run `npm run gmail-token` locally, paste the refresh token into Vercel as GOOGLE_REFRESH_TOKEN, then redeploy.",
        },
        heartbeat: heartbeat(emailRun, 10),
        recent_verdicts: email_verdicts,
      },
      notion: {
        configured: isNotionConfigured(),
        active_companies: activeCompanies ?? 0,
        companies: watchlistCompanies ?? [],
        heartbeat: heartbeat(watchlistRun, 24 * 60),
      },
      search: {
        configured: isTavilyConfigured(),
        preferences: profile?.preferences ?? {
          roles: ["AI intern", "ML intern"],
          locations: ["Bengaluru", "Remote"],
        },
        jobs_ingested_today: searchJobsToday ?? 0,
        last_quota_call: lastSearchQuota ?? null,
        quota_table_error: quotaError?.message ?? null,
        heartbeat: heartbeat(latestHunter, 24 * 60),
      },
      manual: {
        heartbeat: heartbeat(manualRun, 0),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
