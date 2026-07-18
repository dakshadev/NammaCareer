import { hashUrl, insertJob } from "@/lib/ingest";
import { JUNK_REASON, junkReason } from "@/lib/junk";
import { zodComplete } from "@/lib/llm";
import { HUNT_EXTRACT_JOBS, HUNT_PICK_URLS } from "@/lib/prompts";
import {
  canCallTavily,
  reserveTavilyQuota,
  type QuotaKind,
} from "@/lib/quota";
import { HuntExtractJobs, HuntPickUrls } from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase";
import { fetchUrlText } from "@/lib/tools";

export const HUNT_MAX_FETCHES = 8;
export const HUNT_MAX_LLMS = 6;
export const HUNT_WALL_MS = 50_000;
const ATS_TIMEOUT_MS = 2_000;
const DESC_ATS_CAP = 6_000;
const DESC_EXTRACT_CAP = 1_500;

const SKIP_HOSTS = [
  "linkedin.com",
  "indeed.com",
  "naukri.com",
  "glassdoor.com",
  "instahyre",
];

const PREF_DOMAINS = [
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "wellfound.com",
  "ycombinator.com",
];

export type HuntStep = { t: string; action: string; detail: string };

export type HuntResult = {
  run_id: string;
  status: "ok" | "partial" | "failed";
  jobs_found: number;
  jobs_inserted: number;
  steps: HuntStep[];
  strategy?: "ats" | "web" | "search" | null;
};

export function isTavilyConfigured(): boolean {
  return Boolean(process.env.TAVILY_API_KEY?.trim());
}

function slugifyVariants(company: string): string[] {
  const clean = company.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, "");
  const hyphen = clean.replace(/\s+/g, "-").replace(/-+/g, "-");
  const nospace = clean.replace(/\s+/g, "");
  const first = clean.split(/\s+/)[0] ?? "";
  return Array.from(new Set([hyphen, nospace, first].filter(Boolean)));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isSkippedHost(url: string): string | null {
  const host = hostOf(url);
  for (const s of SKIP_HOSTS) {
    if (host === s || host.endsWith(`.${s}`) || host.includes(s)) return s;
  }
  return null;
}

function truncate(s: string, max: number) {
  if (s.length <= max) return s;
  return s.slice(0, max);
}

type Budget = {
  started: number;
  fetches: number;
  llms: number;
};

function budgetFresh(): Budget {
  return { started: Date.now(), fetches: 0, llms: 0 };
}

function budgetExpired(b: Budget) {
  return Date.now() - b.started >= HUNT_WALL_MS;
}

function budgetHitCap(b: Budget) {
  return (
    b.fetches >= HUNT_MAX_FETCHES ||
    b.llms >= HUNT_MAX_LLMS ||
    budgetExpired(b)
  );
}

function canFetch(b: Budget) {
  return b.fetches < HUNT_MAX_FETCHES && !budgetExpired(b);
}

function canLlm(b: Budget) {
  return b.llms < HUNT_MAX_LLMS && !budgetExpired(b);
}

export async function createHuntRun(
  target: string,
  kind: "company" | "preferences"
) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hunt_runs")
    .insert({ target, kind, steps: [], status: "ok" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

async function appendStep(runId: string, steps: HuntStep[], action: string, detail: string) {
  const step: HuntStep = { t: new Date().toISOString(), action, detail };
  steps.push(step);
  const supabase = getSupabase();
  await supabase.from("hunt_runs").update({ steps }).eq("id", runId);
  return step;
}

async function finishRun(
  runId: string,
  steps: HuntStep[],
  jobs_found: number,
  jobs_inserted: number,
  status: "ok" | "partial" | "failed"
) {
  const supabase = getSupabase();
  await supabase
    .from("hunt_runs")
    .update({
      steps,
      jobs_found,
      jobs_inserted,
      status,
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
}

type TavilyResult = { title: string; url: string; content?: string };

async function tavilySearch(
  query: string,
  kind: QuotaKind,
  opts?: { include_domains?: string[]; max_results?: number }
): Promise<{ results: TavilyResult[]; skipped?: string }> {
  const guard = await canCallTavily(kind);
  if (!guard.allowed) {
    return { results: [], skipped: guard.reason ?? "quota" };
  }

  const key = process.env.TAVILY_API_KEY;
  if (!key) return { results: [], skipped: "TAVILY_API_KEY missing" };

  await reserveTavilyQuota(kind, query);

  const body: Record<string, unknown> = {
    api_key: key,
    query,
    max_results: opts?.max_results ?? 8,
  };
  if (opts?.include_domains?.length) {
    body.include_domains = opts.include_domains;
  }

  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Tavily ${res.status}: ${text.slice(0, 300)}`);
  }

  const data = await res.json();
  const results = (data.results ?? []) as TavilyResult[];
  return { results };
}

type AtsJob = {
  title: string;
  location: string | null;
  url: string;
  description: string;
  id?: string;
};

async function probeAts(
  board: "greenhouse" | "lever" | "ashby",
  slug: string
): Promise<{ status: number; jobs: AtsJob[] }> {
  const urls: Record<typeof board, string> = {
    greenhouse: `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
    lever: `https://api.lever.co/v0/postings/${slug}?mode=json`,
    ashby: `https://api.ashbyhq.com/posting-api/job-board/${slug}`,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATS_TIMEOUT_MS);
  try {
    const res = await fetch(urls[board], {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { status: res.status, jobs: [] };
    const data = await res.json();

    if (board === "greenhouse") {
      const list = Array.isArray(data.jobs) ? data.jobs : [];
      return {
        status: 200,
        jobs: list.map((j: Record<string, unknown>) => ({
          id: j.id != null ? String(j.id) : undefined,
          title: String(j.title ?? "Untitled"),
          location:
            (j.location as { name?: string } | undefined)?.name ?? null,
          url: String(j.absolute_url ?? ""),
          description: truncate(
            String(j.content ?? j.description ?? "").replace(/<[^>]+>/g, " "),
            DESC_ATS_CAP
          ),
        })),
      };
    }

    if (board === "lever") {
      const list = Array.isArray(data) ? data : [];
      return {
        status: 200,
        jobs: list.map((j: Record<string, unknown>) => ({
          id: j.id != null ? String(j.id) : undefined,
          title: String(j.text ?? "Untitled"),
          location:
            (j.categories as { location?: string } | undefined)?.location ??
            null,
          url: String(j.hostedUrl ?? j.applyUrl ?? ""),
          description: truncate(
            String(j.descriptionPlain ?? j.description ?? ""),
            DESC_ATS_CAP
          ),
        })),
      };
    }

    // ashby
    const list = Array.isArray(data.jobs) ? data.jobs : [];
    return {
      status: 200,
      jobs: list.map((j: Record<string, unknown>) => ({
        id: j.id != null ? String(j.id) : undefined,
        title: String(j.title ?? "Untitled"),
        location:
          typeof j.location === "string"
            ? j.location
            : (j.location as { name?: string } | undefined)?.name ?? null,
        url: String(j.jobUrl ?? j.applyUrl ?? ""),
        description: truncate(
          String(j.descriptionPlain ?? j.descriptionHtml ?? ""),
          DESC_ATS_CAP
        ),
      })),
    };
  } catch {
    return { status: 0, jobs: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function insertAtsJobs(
  company: string,
  board: string,
  jobs: AtsJob[]
): Promise<{ found: number; inserted: number }> {
  let inserted = 0;
  const found = jobs.filter((j) => j.url).length;
  for (const j of jobs) {
    if (!j.url) continue;
    const summary = truncate(j.description || `${j.title} at ${company}`, 2000);
    const junk = junkReason({
      apply_url: j.url,
      source_url: j.url,
      company,
      role: j.title,
    });
    if (junk) {
      await insertJob({
        source: "hunter_ats",
        source_ref: j.id ? `${board}:${j.id}` : null,
        source_url: j.url,
        source_url_hash: hashUrl(j.url),
        raw_content: j.description || summary,
        status: "error",
        error_message: junk,
        company,
        role: j.title || null,
        location: j.location,
        apply_url: j.url,
        apply_method: "portal",
      });
      continue;
    }
    const ok = await insertJob({
      source: "hunter_ats",
      source_ref: j.id ? `${board}:${j.id}` : null,
      source_url: j.url,
      source_url_hash: hashUrl(j.url),
      raw_content: j.description || summary,
      status: "parsed",
      company,
      role: j.title,
      location: j.location,
      jd_summary: summary,
      apply_url: j.url,
      apply_method: "portal",
    });
    if (ok) inserted++;
  }
  return { found, inserted };
}

async function insertExtractedJobs(
  source: "hunter_web" | "hunter_search",
  companyHint: string | null,
  jobs: { role: string; location: string | null; apply_url: string | null; description: string }[]
): Promise<{ found: number; inserted: number }> {
  let inserted = 0;
  const found = jobs.length;
  for (const j of jobs) {
    const url = j.apply_url?.trim() || null;
    const desc = truncate(j.description || j.role || "", DESC_EXTRACT_CAP);
    const junk = junkReason({
      apply_url: url,
      source_url: url,
      company: companyHint,
      role: j.role,
    });
    if (junk || !url) {
      await insertJob({
        source,
        source_ref: null,
        source_url: url,
        source_url_hash: url ? hashUrl(url) : null,
        raw_content: JSON.stringify({
          company: companyHint,
          role: j.role,
          location: j.location,
          apply_url: url,
          description: desc,
        }),
        status: "error",
        error_message: junk ?? JUNK_REASON,
        company: companyHint,
        role: j.role || null,
        apply_url: url,
      });
      continue;
    }
    const ok = await insertJob({
      source,
      source_ref: null,
      source_url: url,
      source_url_hash: hashUrl(url),
      raw_content: JSON.stringify({
        company: companyHint,
        role: j.role,
        location: j.location,
        apply_url: url,
        description: desc,
      }),
      status: "pending",
    });
    if (ok) inserted++;
  }
  return { found, inserted };
}

async function pickAndFetchExtract(opts: {
  runId: string;
  steps: HuntStep[];
  budget: Budget;
  target: string;
  results: TavilyResult[];
  maxUrls: number;
  source: "hunter_web" | "hunter_search";
  companyHint: string | null;
}): Promise<{ found: number; inserted: number }> {
  const { runId, steps, budget, target, results, maxUrls, source, companyHint } =
    opts;

  let found = 0;
  let inserted = 0;

  if (!results.length) {
    await appendStep(runId, steps, "search", "tavily: 0 results");
    return { found, inserted };
  }

  await appendStep(runId, steps, "search", `tavily: ${results.length} results`);

  const filtered: TavilyResult[] = [];
  for (const r of results) {
    const skip = isSkippedHost(r.url);
    if (skip) {
      await appendStep(runId, steps, "skip", `${skip} (blocklist)`);
      continue;
    }
    filtered.push(r);
  }

  if (!filtered.length || !canLlm(budget)) {
    if (budgetHitCap(budget)) {
      await appendStep(runId, steps, "cap", "hit fetch/LLM/wall cap before pick");
    }
    return { found, inserted };
  }

  budget.llms++;
  const pick = await zodComplete({
    system: HUNT_PICK_URLS(target, maxUrls),
    user: JSON.stringify({
      skip_list: SKIP_HOSTS,
      max: maxUrls,
      results: filtered.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: (r.content ?? "").slice(0, 400),
      })),
    }),
    schema: HuntPickUrls,
    temperature: 0.1,
  });

  const urls = (pick.urls ?? [])
    .slice(0, maxUrls)
    .filter((u) => typeof u === "string" && u.startsWith("http"));

  await appendStep(
    runId,
    steps,
    "pick",
    `urls: ${urls.length}${pick.reasons?.[0] ? ` · ${pick.reasons[0]}` : ""}`
  );

  for (const url of urls) {
    const skip = isSkippedHost(url);
    if (skip) {
      await appendStep(runId, steps, "skip", `${skip} (blocklist)`);
      continue;
    }
    if (!canFetch(budget)) {
      await appendStep(runId, steps, "cap", "fetch cap reached");
      break;
    }

    budget.fetches++;
    const text = await fetchUrlText(url);
    if (text.startsWith("FETCH_FAILED")) {
      await appendStep(runId, steps, "fetch", `${hostOf(url) || url} → failed`);
      continue;
    }
    await appendStep(
      runId,
      steps,
      "fetch",
      `${hostOf(url) || url} → ${Math.round(text.length / 1024)}kb`
    );

    if (!canLlm(budget)) {
      await appendStep(runId, steps, "cap", "LLM cap reached");
      break;
    }

    budget.llms++;
    const extracted = await zodComplete({
      system: HUNT_EXTRACT_JOBS,
      user: `Page URL: ${url}\n\n${text}`,
      schema: HuntExtractJobs,
      temperature: 0.1,
    });

    const jobs = (extracted.jobs ?? []).map((j) => ({
      role: j.role,
      location: (j.location as string | null) ?? null,
      description: truncate(j.description ?? "", DESC_EXTRACT_CAP),
      apply_url: (j.apply_url as string | null) || url,
    }));

    await appendStep(runId, steps, "extract", `${jobs.length} jobs`);

    const ins = await insertExtractedJobs(source, companyHint, jobs);
    found += ins.found;
    inserted += ins.inserted;

    if (budgetHitCap(budget)) break;
  }

  return { found, inserted };
}

export async function huntCompany(
  company: string,
  kind: QuotaKind = "manual",
  existingRunId?: string
): Promise<HuntResult> {
  const target = company.trim();
  const runId = existingRunId ?? (await createHuntRun(target, "company"));
  const steps: HuntStep[] = [];
  const budget = budgetFresh();
  let jobs_found = 0;
  let jobs_inserted = 0;
  let strategy: HuntResult["strategy"] = null;

  try {
    const variants = slugifyVariants(target);
    await appendStep(
      runId,
      steps,
      "start",
      `company hunt · slugs: ${variants.join(", ")}`
    );

    const boards = ["greenhouse", "lever", "ashby"] as const;
    let atsHit = false;

    outer: for (const slug of variants) {
      for (const board of boards) {
        if (budgetExpired(budget)) break outer;
        const probe = await probeAts(board, slug);
        if (probe.status === 200 && probe.jobs.length > 0) {
          await appendStep(
            runId,
            steps,
            "ats_probe",
            `${board}:${slug} → HIT ${probe.jobs.length} postings`
          );
          const ins = await insertAtsJobs(target, board, probe.jobs);
          jobs_found += ins.found;
          jobs_inserted += ins.inserted;
          atsHit = true;
          strategy = "ats";
          break outer;
        }
        await appendStep(
          runId,
          steps,
          "ats_probe",
          `${board}:${slug} → ${probe.status === 0 ? "timeout" : probe.status || 404}`
        );
      }
    }

    if (!atsHit) {
      strategy = "web";
      await appendStep(runId, steps, "escalate", "ATS miss → web search");

      if (!isTavilyConfigured()) {
        await appendStep(runId, steps, "error", "TAVILY_API_KEY not configured");
        await finishRun(runId, steps, jobs_found, jobs_inserted, "failed");
        return {
          run_id: runId,
          status: "failed",
          jobs_found,
          jobs_inserted,
          steps,
          strategy,
        };
      }

      const { results, skipped } = await tavilySearch(
        `${target} careers jobs`,
        kind,
        { max_results: 8 }
      );
      if (skipped) {
        await appendStep(runId, steps, "search", `skipped: ${skipped}`);
      } else {
        const ins = await pickAndFetchExtract({
          runId,
          steps,
          budget,
          target,
          results,
          maxUrls: 2,
          source: "hunter_web",
          companyHint: target,
        });
        jobs_found += ins.found;
        jobs_inserted += ins.inserted;
      }
    }

    const status: HuntResult["status"] = budgetHitCap(budget)
      ? "partial"
      : "ok";
    if (status === "partial") {
      await appendStep(
        runId,
        steps,
        "cap",
        `partial · fetches=${budget.fetches}/${HUNT_MAX_FETCHES} llms=${budget.llms}/${HUNT_MAX_LLMS} wall=${Math.round((Date.now() - budget.started) / 1000)}s`
      );
    }
    await finishRun(runId, steps, jobs_found, jobs_inserted, status);
    return {
      run_id: runId,
      status,
      jobs_found,
      jobs_inserted,
      steps,
      strategy,
    };
  } catch (e) {
    await appendStep(runId, steps, "error", String(e).slice(0, 300));
    await finishRun(runId, steps, jobs_found, jobs_inserted, "failed");
    return {
      run_id: runId,
      status: "failed",
      jobs_found,
      jobs_inserted,
      steps,
      strategy,
    };
  }
}

export async function huntPreferences(
  role: string,
  location?: string | null,
  kind: QuotaKind = "manual",
  existingRunId?: string
): Promise<HuntResult> {
  const loc = location?.trim() || "remote";
  const target = `${role.trim()} · ${loc}`;
  const runId = existingRunId ?? (await createHuntRun(target, "preferences"));
  const steps: HuntStep[] = [];
  const budget = budgetFresh();
  let jobs_found = 0;
  let jobs_inserted = 0;

  try {
    await appendStep(runId, steps, "start", `preferences hunt · ${target}`);

    if (!isTavilyConfigured()) {
      await appendStep(runId, steps, "error", "TAVILY_API_KEY not configured");
      await finishRun(runId, steps, 0, 0, "failed");
      return {
        run_id: runId,
        status: "failed",
        jobs_found: 0,
        jobs_inserted: 0,
        steps,
        strategy: "search",
      };
    }

    const query = `${role.trim()} ${loc} apply 2026 -linkedin -indeed`;
    const { results, skipped } = await tavilySearch(query, kind, {
      max_results: 8,
      include_domains: PREF_DOMAINS,
    });

    if (skipped) {
      await appendStep(runId, steps, "search", `skipped: ${skipped}`);
    } else {
      const ins = await pickAndFetchExtract({
        runId,
        steps,
        budget,
        target,
        results,
        maxUrls: 3,
        source: "hunter_search",
        companyHint: null,
      });
      jobs_found += ins.found;
      jobs_inserted += ins.inserted;
    }

    const status: HuntResult["status"] = budgetHitCap(budget)
      ? "partial"
      : "ok";
    if (status === "partial") {
      await appendStep(
        runId,
        steps,
        "cap",
        `partial · fetches=${budget.fetches}/${HUNT_MAX_FETCHES} llms=${budget.llms}/${HUNT_MAX_LLMS}`
      );
    }
    await finishRun(runId, steps, jobs_found, jobs_inserted, status);
    return {
      run_id: runId,
      status,
      jobs_found,
      jobs_inserted,
      steps,
      strategy: "search",
    };
  } catch (e) {
    await appendStep(runId, steps, "error", String(e).slice(0, 300));
    await finishRun(runId, steps, jobs_found, jobs_inserted, "failed");
    return {
      run_id: runId,
      status: "failed",
      jobs_found,
      jobs_inserted,
      steps,
      strategy: "search",
    };
  }
}

/** Never-hunted first, then stalest active watchlist company. */
export async function pickWatchlistCompany(): Promise<{
  id: string;
  company: string;
} | null> {
  const supabase = getSupabase();

  const { data: never } = await supabase
    .from("watchlist_companies_active")
    .select("id, company")
    .eq("active", true)
    .is("last_checked_at", null)
    .order("funded_date", { ascending: true, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (never) return never;

  const { data: stale } = await supabase
    .from("watchlist_companies_active")
    .select("id, company, last_checked_at")
    .eq("active", true)
    .not("last_checked_at", "is", null)
    .order("last_checked_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return stale ? { id: stale.id, company: stale.company } : null;
}

export async function markWatchlistChecked(id: string) {
  const supabase = getSupabase();
  await supabase
    .from("watchlist_companies")
    .update({ last_checked_at: new Date().toISOString() })
    .eq("id", id);
}
