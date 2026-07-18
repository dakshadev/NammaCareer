"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ResumeParsedType } from "@/lib/schemas";

type IngestType = "email" | "jd" | "url";

type Heartbeat = {
  last_run_at: string | null;
  last_result: string | null;
  next_run_at: string | null;
  ingested: number;
  errors: number;
  note?: string | null;
};

type EmailVerdict = {
  id: string;
  subject: string;
  status: string;
  placement: boolean;
  label: string;
  created_at: string;
};

type WatchCompany = {
  id: string;
  company: string;
  last_checked_at: string | null;
};

type HuntStep = { t: string; action: string; detail: string };

type HuntRun = {
  id: string;
  started_at: string;
  finished_at: string | null;
  target: string;
  kind: string;
  steps: HuntStep[];
  jobs_found: number;
  jobs_inserted: number;
  status: string;
};

type SourceStatus = {
  gmail: {
    configured: boolean;
    ingested_today: number;
    last_poll_at: string | null;
    missing?: string[];
    setup_hints?: Record<string, string>;
    heartbeat?: Heartbeat;
    recent_verdicts?: EmailVerdict[];
  };
  notion: {
    configured: boolean;
    active_companies: number;
    companies?: WatchCompany[];
    heartbeat?: Heartbeat;
  };
  search: {
    configured: boolean;
    preferences: { roles: string[]; locations: string[] };
    jobs_ingested_today?: number;
    last_quota_call?: { called_at: string; kind: string; query: string | null } | null;
    quota_table_error?: string | null;
    heartbeat?: Heartbeat;
  };
};

function formatWhen(iso: string | null | undefined) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString();
}

function HeartbeatLine({ hb, fallbackNext }: { hb?: Heartbeat; fallbackNext?: string }) {
  return (
    <p className="mt-3 font-mono text-[10px] leading-relaxed text-ink-muted">
      Last: {formatWhen(hb?.last_run_at)}
      {hb?.last_result ? ` · ${hb.last_result}` : ""}
      <br />
      Next: {formatWhen(hb?.next_run_at ?? null)}
      {!hb?.next_run_at && fallbackNext ? ` (${fallbackNext})` : ""}
    </p>
  );
}

function HuntLog({ steps }: { steps: HuntStep[] }) {
  return (
    <pre className="max-h-56 overflow-auto rounded-control border border-border bg-[#0d1117] p-3 font-mono text-[11px] leading-relaxed text-[#7ee787]">
      {(steps ?? []).length === 0 ? (
        <span className="text-ink-muted">waiting for steps…</span>
      ) : (
        steps.map((s, i) => (
          <div key={`${s.t}-${i}`}>
            <span className="text-[#8b949e]">{s.t.slice(11, 19)}</span>{" "}
            <span className="text-[#79c0ff]">{s.action}</span>{" "}
            <span>{s.detail}</span>
          </div>
        ))
      )}
    </pre>
  );
}

export default function SourcesPage() {
  const router = useRouter();
  const [resumeRaw, setResumeRaw] = useState("");
  const [parsed, setParsed] = useState<ResumeParsedType | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const [ingestType, setIngestType] = useState<IngestType>("email");
  const [ingestContent, setIngestContent] = useState("");
  const [ingestLoading, setIngestLoading] = useState(false);
  const [ingestMsg, setIngestMsg] = useState<string | null>(null);

  const [sourceStatus, setSourceStatus] = useState<SourceStatus | null>(null);
  const [rolesText, setRolesText] = useState("AI intern, ML intern");
  const [locationsText, setLocationsText] = useState("Bengaluru, Remote");
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  const [manualCompany, setManualCompany] = useState("");
  const [manualFundedDate, setManualFundedDate] = useState("");
  const [manualCompanyLoading, setManualCompanyLoading] = useState(false);
  const [manualCompanyMsg, setManualCompanyMsg] = useState<string | null>(null);

  const [huntOpen, setHuntOpen] = useState(false);
  const [huntLoading, setHuntLoading] = useState(false);
  const [huntMsg, setHuntMsg] = useState<string | null>(null);
  const [liveRun, setLiveRun] = useState<HuntRun | null>(null);
  const [recentRuns, setRecentRuns] = useState<HuntRun[]>([]);
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const [watchCompanies, setWatchCompanies] = useState<WatchCompany[]>([]);
  const [quota, setQuota] = useState<{
    daily_used: number;
    daily_limit: number;
    allowed: boolean;
    next_allowed_at?: string;
  } | null>(null);

  const huntPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopHuntPoll() {
    if (huntPollRef.current) clearInterval(huntPollRef.current);
    huntPollRef.current = null;
  }

  function startHuntPoll(runId: string) {
    stopHuntPoll();
    huntPollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/search/manual?run_id=${runId}`);
        const data = await res.json();
        if (!res.ok || !data.run) return;
        setLiveRun(data.run);
        if (data.run.finished_at) {
          stopHuntPoll();
          refreshHuntMeta();
        }
      } catch {
        /* ignore */
      }
    }, 800);
  }

  async function refreshHuntMeta() {
    try {
      const res = await fetch("/api/search/manual");
      const data = await res.json();
      if (!res.ok) return;
      if (data.configured != null) {
        setQuota({
          daily_used: data.daily_used ?? data.weekly_used ?? 0,
          daily_limit: data.daily_limit ?? data.weekly_limit ?? 30,
          allowed: data.allowed ?? data.manual_allowed ?? true,
          next_allowed_at: data.next_allowed_at ?? data.manual_next_allowed_at,
        });
      }
      if (Array.isArray(data.runs)) setRecentRuns(data.runs);
      if (Array.isArray(data.companies)) setWatchCompanies(data.companies);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    fetch("/api/profile")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load profile");
        setConfigured(data.configured);
        if (data.profile?.resume_raw) setResumeRaw(data.profile.resume_raw);
        if (data.profile?.resume_parsed) setParsed(data.profile.resume_parsed);
      })
      .catch((e) => setError(String(e)));

    fetch("/api/sources/status")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load source status");
        setSourceStatus(data);
        const roles = data.search?.preferences?.roles ?? ["AI intern", "ML intern"];
        const locs = data.search?.preferences?.locations ?? ["Bengaluru", "Remote"];
        setRolesText(roles.join(", "));
        setLocationsText(locs.join(", "));
        if (Array.isArray(data.notion?.companies)) {
          setWatchCompanies(data.notion.companies);
        }
      })
      .catch((e) => setError(String(e)));

    refreshHuntMeta();

    return () => {
      stopHuntPoll();
    };
  }, []);

  async function handleParse() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume_raw: resumeRaw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Parse failed");
      setParsed(data.resume_parsed);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleSavePreferences() {
    setPrefsSaving(true);
    setPrefsMsg(null);
    setError(null);
    try {
      const roles = rolesText.split(",").map((s) => s.trim()).filter(Boolean);
      const locations = locationsText.split(",").map((s) => s.trim()).filter(Boolean);
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: { roles, locations } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      setPrefsMsg("Search preferences saved.");
    } catch (e) {
      setError(String(e));
    } finally {
      setPrefsSaving(false);
    }
  }

  async function handleAddManualCompany() {
    setManualCompanyLoading(true);
    setManualCompanyMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/watchlist/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: manualCompany,
          funded_date: manualFundedDate || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Add failed");
      setManualCompanyMsg(`Added ${manualCompany} to watchlist.`);
      setManualCompany("");
      setManualFundedDate("");
      const statusRes = await fetch("/api/sources/status");
      const statusData = await statusRes.json();
      if (statusRes.ok) {
        setSourceStatus(statusData);
        if (Array.isArray(statusData.notion?.companies)) {
          setWatchCompanies(statusData.notion.companies);
        }
      }
      refreshHuntMeta();
    } catch (e) {
      setError(String(e));
    } finally {
      setManualCompanyLoading(false);
    }
  }

  function formatQuotaTime(iso?: string) {
    if (!iso) return "soon";
    return new Date(iso).toLocaleString();
  }

  async function runHunt(opts: {
    mode: "company" | "preferences";
    company?: string;
    watchlist_id?: string;
    role?: string;
    location?: string;
  }) {
    setHuntOpen(false);
    setHuntLoading(true);
    setHuntMsg(null);
    setError(null);
    setLiveRun(null);

    try {
      const startRes = await fetch("/api/search/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase: "start", ...opts }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) throw new Error(startData.error ?? "Failed to start hunt");

      const runId = startData.run_id as string;
      setLiveRun({
        id: runId,
        started_at: new Date().toISOString(),
        finished_at: null,
        target: startData.target,
        kind: opts.mode,
        steps: [],
        jobs_found: 0,
        jobs_inserted: 0,
        status: "ok",
      });
      startHuntPoll(runId);
      setHuntMsg(`Hunting ${startData.target}…`);

      const res = await fetch("/api/search/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...opts, run_id: runId }),
      });
      const data = await res.json();

      if (res.status === 429) {
        setQuota((q) =>
          q
            ? {
                ...q,
                allowed: false,
                next_allowed_at: data.next_allowed_at,
                daily_used: data.daily_used ?? q.daily_used,
              }
            : q
        );
        throw new Error(data.reason ?? "Tavily daily quota spent");
      }
      if (!res.ok) throw new Error(data.error ?? "Hunt failed");

      setHuntMsg(
        data.message ??
          `Found ${data.jobs_found ?? 0} · inserted ${data.jobs_inserted ?? 0} → screening…`
      );

      // Final poll refresh
      const finalRes = await fetch(`/api/search/manual?run_id=${runId}`);
      const finalData = await finalRes.json();
      if (finalRes.ok && finalData.run) setLiveRun(finalData.run);

      await refreshHuntMeta();

      if (data.drain_mode === "awaited") {
        setHuntMsg(
          `Done · found ${data.jobs_found ?? 0} · inserted ${data.jobs_inserted ?? 0} · screened`
        );
      } else {
        setHuntMsg(
          `Done · found ${data.jobs_found ?? 0} · inserted ${data.jobs_inserted ?? 0} · screening in background`
        );
      }
    } catch (e) {
      setError(String(e));
    } finally {
      stopHuntPoll();
      setHuntLoading(false);
    }
  }

  async function handleIngest() {
    setIngestLoading(true);
    setIngestMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/ingest/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: ingestType, content: ingestContent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ingest failed");

      setIngestMsg(
        `Ingested → ${data.status}${data.company ? ` (${data.company} — ${data.role})` : ""}${
          data.match_score != null ? ` · score ${data.match_score}` : ""
        }`
      );
      setIngestContent("");
      router.push("/review");
    } catch (e) {
      setError(String(e));
    } finally {
      setIngestLoading(false);
    }
  }

  const cardClass = "rounded-card border border-border bg-surface p-3";
  const prefs = sourceStatus?.search.preferences;
  const prefRole = prefs?.roles?.[0] ?? "AI intern";
  const prefLoc = prefs?.locations?.[0] ?? "Bengaluru";

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="font-display text-2xl text-ink sm:text-3xl">
        Activity & Sources
      </h1>
      <p className="mt-2 max-w-xl text-sm text-ink-muted">
        Hunt, heartbeats, and ingest — ops surface for every source.
      </p>

      {configured === false && (
        <p className="mt-4 rounded-control border border-border bg-chip px-3 py-2.5 text-sm text-ink">
          Supabase is not configured yet. Add your project URL and service role key
          to <code className="font-mono text-xs">.env.local</code>, run{" "}
          <code className="font-mono text-xs">supabase/schema.sql</code> in the SQL editor, then
          restart the dev server.
        </p>
      )}

      {/* 1. Hunter first — most-watched */}
      <section className="mt-6 max-w-2xl">
        <h2 className="font-display text-lg text-ink">Hunter</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Autonomous job hunt: ATS probe first, then web search. Soft cap{" "}
          {quota?.daily_limit ?? 30} Tavily calls/day (no manual lockout).
        </p>

        <div className="relative mt-3 inline-block">
          <button
            type="button"
            onClick={() => setHuntOpen((o) => !o)}
            disabled={huntLoading}
            className="btn-press rounded-control bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {huntLoading ? "Hunting…" : "Hunt now ▾"}
          </button>
          {huntOpen && (
            <div className="absolute left-0 z-20 mt-1 min-w-[240px] rounded-control border border-border bg-surface shadow-lg">
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-surface-2"
                onClick={() =>
                  runHunt({ mode: "preferences", role: prefRole, location: prefLoc })
                }
              >
                Preferences · {prefRole} / {prefLoc}
              </button>
              <div className="border-t border-border px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Watchlist
              </div>
              {(watchCompanies.length ? watchCompanies : []).length === 0 ? (
                <p className="px-3 py-2 text-xs text-ink-muted">No active companies</p>
              ) : (
                (watchCompanies.length ? watchCompanies : []).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-surface-2"
                    onClick={() =>
                      runHunt({
                        mode: "company",
                        company: c.company,
                        watchlist_id: c.id,
                      })
                    }
                  >
                    {c.company}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <p className="mt-2 font-mono text-[10px] text-ink-muted">
          Tavily today: {quota?.daily_used ?? 0}/{quota?.daily_limit ?? 30}
          {quota && !quota.allowed
            ? ` · quota resets ${formatQuotaTime(quota.next_allowed_at)}`
            : " · manual hunts allowed"}
        </p>
        {sourceStatus?.search.quota_table_error && (
          <p className="mt-2 text-xs text-bad">
            Quota table error: {sourceStatus.search.quota_table_error}. Run the
            `api_quota` section of supabase/schema.sql in the Supabase SQL editor.
          </p>
        )}

        {huntMsg && <p className="mt-2 font-mono text-sm text-accent">{huntMsg}</p>}

        {(liveRun || huntLoading) && (
          <div className="mt-3">
            <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Live hunt log
              {liveRun ? ` · ${liveRun.target}` : ""}
            </p>
            <HuntLog steps={liveRun?.steps ?? []} />
          </div>
        )}

        {recentRuns.length > 0 && (
          <div className="mt-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Last 5 runs
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {recentRuns.map((r) => (
                <li key={r.id} className="rounded-control border border-border bg-surface">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-ink"
                    onClick={() =>
                      setExpandedRun((id) => (id === r.id ? null : r.id))
                    }
                  >
                    <span className="truncate">
                      <span className="font-mono text-ink-muted">{r.kind}</span> · {r.target}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                      {r.status} · {r.jobs_inserted}/{r.jobs_found} ·{" "}
                      {formatWhen(r.started_at)}
                    </span>
                  </button>
                  {expandedRun === r.id && (
                    <div className="border-t border-border p-2">
                      <HuntLog steps={(r.steps as HuntStep[]) ?? []} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Heartbeats — 2-up */}
      <section className="mt-8">
        <h2 className="font-display text-lg text-ink">Heartbeats</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className={cardClass}>
            <p className="font-display text-sm text-ink">Gmail</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {sourceStatus?.gmail.configured ? "Connected" : "Not configured"}
            </p>
            {!sourceStatus?.gmail.configured &&
              (sourceStatus?.gmail.missing?.length ?? 0) > 0 && (
                <ul className="mt-2 space-y-2 text-xs text-warn">
                  {sourceStatus!.gmail.missing!.map((key) => (
                    <li key={key}>
                      <span className="font-medium">Missing {key}.</span>{" "}
                      {sourceStatus!.gmail.setup_hints?.[key] ??
                        "Add it in Vercel → Settings → Environment Variables, then redeploy."}
                    </li>
                  ))}
                </ul>
              )}
            <p className="mt-2 text-sm text-ink-muted">
              Today: {sourceStatus?.gmail.ingested_today ?? 0} emails
            </p>
            <HeartbeatLine hb={sourceStatus?.gmail.heartbeat} fallbackNext="every ~10 min" />
            {(sourceStatus?.gmail.recent_verdicts?.length ?? 0) > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Last emails
                </p>
                {sourceStatus!.gmail.recent_verdicts!.map((v) => (
                  <p key={v.id} className="truncate text-xs text-ink">
                    <span className={v.placement ? "text-good" : "text-bad"}>
                      {v.label}
                    </span>{" "}
                    <span className="text-ink-muted">{v.subject}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className={cardClass}>
            <p className="font-display text-sm text-ink">Notion watchlist</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {sourceStatus?.notion.configured ? "Public page sync" : "Not configured"}
            </p>
            <p className="mt-2 text-sm text-ink-muted">
              Active: {sourceStatus?.notion.active_companies ?? 0} companies
            </p>
            <HeartbeatLine hb={sourceStatus?.notion.heartbeat} fallbackNext="daily 03:00 UTC" />
            {(watchCompanies.length > 0 || (sourceStatus?.notion.companies?.length ?? 0) > 0) && (
              <div className="mt-3 max-h-40 space-y-1.5 overflow-auto border-t border-border pt-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Companies
                </p>
                {(watchCompanies.length ? watchCompanies : sourceStatus?.notion.companies ?? []).map(
                  (c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-ink">{c.company}</span>
                      <button
                        type="button"
                        disabled={huntLoading}
                        onClick={() =>
                          runHunt({
                            mode: "company",
                            company: c.company,
                            watchlist_id: c.id,
                          })
                        }
                        className="shrink-0 text-[10px] font-medium text-accent hover:text-accent-hover disabled:opacity-50"
                      >
                        Hunt
                      </button>
                    </div>
                  )
                )}
              </div>
            )}
            <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink">
              Add company manually
            </p>
            <input
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder="Company name"
              className="mt-1 w-full rounded-control border border-border bg-surface-2 px-2 py-1 text-xs text-ink"
            />
            <input
              type="date"
              value={manualFundedDate}
              onChange={(e) => setManualFundedDate(e.target.value)}
              className="mt-2 w-full rounded-control border border-border bg-surface-2 px-2 py-1 text-xs text-ink"
            />
            <button
              type="button"
              onClick={handleAddManualCompany}
              disabled={manualCompanyLoading || !manualCompany.trim()}
              className="mt-2 text-xs font-medium text-accent hover:text-accent-hover disabled:opacity-50"
            >
              {manualCompanyLoading ? "Adding…" : "Add to watchlist"}
            </button>
            {manualCompanyMsg && (
              <p className="mt-1 text-xs text-good">{manualCompanyMsg}</p>
            )}
          </div>
        </div>
      </section>

      {/* 3. Manual ingest */}
      <section className="mt-8 max-w-2xl">
        <h2 className="font-display text-lg text-ink">Manual ingest</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Paste a placement email, JD text, or a public Google Doc / page URL.
        </p>
        <div className="mt-3 flex gap-2">
          {(["email", "jd", "url"] as IngestType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setIngestType(t)}
              className={`rounded-control px-3 py-1.5 text-sm font-medium capitalize ${
                ingestType === t
                  ? "bg-chip text-accent"
                  : "bg-surface-2 text-ink-muted hover:text-ink"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <textarea
          rows={8}
          value={ingestContent}
          onChange={(e) => setIngestContent(e.target.value)}
          placeholder={
            ingestType === "url"
              ? "https://docs.google.com/document/d/..."
              : "Paste email body or job description..."
          }
          className="mt-3 w-full resize-y rounded-control border border-border bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
        />
        <button
          type="button"
          onClick={handleIngest}
          disabled={ingestLoading || !ingestContent.trim()}
          className="btn-press mt-3 rounded-control bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ingestLoading ? "Ingesting & scoring…" : "Ingest"}
        </button>
        {ingestMsg && <p className="mt-2 text-sm text-good">{ingestMsg}</p>}
      </section>

      {/* 4. Settings — preferences + resume */}
      <details className="mt-8 max-w-2xl rounded-card border border-border bg-surface">
        <summary className="cursor-pointer px-3 py-2.5 font-display text-lg text-ink">
          Settings
        </summary>
        <div className="space-y-8 border-t border-border px-3 py-4">
          <div>
            <h3 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Search preferences
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              {sourceStatus?.search.configured
                ? "ATS + Tavily ready"
                : "ATS ready · add TAVILY_API_KEY for web"}
              {" · "}
              Jobs today: {sourceStatus?.search.jobs_ingested_today ?? 0}
            </p>
            <HeartbeatLine hb={sourceStatus?.search.heartbeat} fallbackNext="daily 03:00 UTC" />
            <label className="mt-3 block font-mono text-[10px] uppercase tracking-wider text-ink">
              Roles
            </label>
            <input
              value={rolesText}
              onChange={(e) => setRolesText(e.target.value)}
              className="mt-1 w-full rounded-control border border-border bg-surface-2 px-2 py-1.5 text-sm text-ink"
            />
            <label className="mt-2 block font-mono text-[10px] uppercase tracking-wider text-ink">
              Locations
            </label>
            <input
              value={locationsText}
              onChange={(e) => setLocationsText(e.target.value)}
              className="mt-1 w-full rounded-control border border-border bg-surface-2 px-2 py-1.5 text-sm text-ink"
            />
            <button
              type="button"
              onClick={handleSavePreferences}
              disabled={prefsSaving}
              className="mt-2 text-sm font-medium text-accent hover:text-accent-hover disabled:opacity-50"
            >
              {prefsSaving ? "Saving…" : "Save preferences"}
            </button>
            {prefsMsg && <p className="mt-1 text-xs text-good">{prefsMsg}</p>}
          </div>

          <div>
            <h3 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Resume profile
            </h3>
            <p className="mt-1 text-sm text-ink-muted">
              Paste once — every job evaluation uses this profile.
            </p>
            <label htmlFor="resume" className="mt-3 block font-mono text-[10px] uppercase tracking-wider text-ink">
              Resume text
            </label>
            <textarea
              id="resume"
              rows={12}
              value={resumeRaw}
              onChange={(e) => setResumeRaw(e.target.value)}
              placeholder="Paste your full resume here..."
              className="mt-1.5 w-full resize-y rounded-control border border-border bg-surface-2 px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <button
              type="button"
              onClick={handleParse}
              disabled={loading || !resumeRaw.trim()}
              className="btn-press mt-3 rounded-control bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "Parsing…" : "Parse & save"}
            </button>

            {parsed && (
              <div className="mt-6">
                <h4 className="font-display text-lg text-ink">{parsed.name}</h4>
                <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink">Skills</p>
                <p className="mt-1 text-sm text-ink-muted">{parsed.skills.join(" · ")}</p>
                <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink">Education</p>
                <ul className="mt-1 space-y-1 text-sm text-ink-muted">
                  {parsed.education.map((e) => (
                    <li key={`${e.institute}-${e.degree}`}>
                      <span className="mr-1.5 text-accent">▸</span>
                      {e.degree}, {e.institute}
                      {e.cgpa ? ` — CGPA ${e.cgpa}` : ""}
                    </li>
                  ))}
                </ul>
                {parsed.projects.length > 0 && (
                  <>
                    <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink">
                      Projects
                    </p>
                    <ul className="mt-1 space-y-2 text-sm text-ink-muted">
                      {parsed.projects.map((p) => (
                        <li key={p.name}>
                          <span className="font-medium text-ink">{p.name}</span> — {p.summary}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </details>

      {error && <p className="mt-4 text-sm text-bad">{error}</p>}
    </div>
  );
}
