"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { StatusLine } from "@/components/StatusLine";
import { phraseFromSteps } from "@/lib/huntPhrases";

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

function StepDetails({ steps }: { steps: HuntStep[] }) {
  if (!steps.length) return <span className="text-ink-muted">waiting for steps…</span>;
  return (
    <>
      {steps.map((s, i) => (
        <div key={`${s.t}-${i}`}>
          <span className="text-ink-muted">{s.t.slice(11, 19)}</span>{" "}
          <span className="text-accent">{s.action}</span> {s.detail}
        </div>
      ))}
    </>
  );
}

export default function SourcesPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const [ingestType, setIngestType] = useState<IngestType>("email");
  const [ingestContent, setIngestContent] = useState("");
  const [ingestLoading, setIngestLoading] = useState(false);
  const [ingestMsg, setIngestMsg] = useState<string | null>(null);

  const [sourceStatus, setSourceStatus] = useState<SourceStatus | null>(null);

  const [manualCompany, setManualCompany] = useState("");
  const [manualFundedDate, setManualFundedDate] = useState("");
  const [manualCompanyLoading, setManualCompanyLoading] = useState(false);
  const [manualCompanyMsg, setManualCompanyMsg] = useState<string | null>(null);

  const [huntOpen, setHuntOpen] = useState(false);
  const [huntLoading, setHuntLoading] = useState(false);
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

  const [emailChecking, setEmailChecking] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailCooldownUntil, setEmailCooldownUntil] = useState(0);
  const [, setTick] = useState(0);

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
      })
      .catch((e) => setError(String(e)));

    fetch("/api/sources/status")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load source status");
        setSourceStatus(data);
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

  useEffect(() => {
    if (emailCooldownUntil <= Date.now()) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [emailCooldownUntil]);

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

      const finalRes = await fetch(`/api/search/manual?run_id=${runId}`);
      const finalData = await finalRes.json();
      if (finalRes.ok && finalData.run) setLiveRun(finalData.run);

      await refreshHuntMeta();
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
      setIngestMsg(
        ingestType === "url"
          ? "Fetching page and screening…"
          : "Ingesting and screening against your profile…"
      );
      const res = await fetch("/api/ingest/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: ingestType, content: ingestContent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ingest failed");

      setIngestMsg(
        data.company
          ? `Done — ${data.company}${data.role ? ` · ${data.role}` : ""}${
              data.match_score != null ? ` · score ${data.match_score}` : ""
            } → Review`
          : `Done — landed in ${data.status}`
      );
      setIngestContent("");
      router.push("/review");
    } catch (e) {
      setError(String(e));
      setIngestMsg(null);
    } finally {
      setIngestLoading(false);
    }
  }

  async function handleCheckEmail() {
    if (emailChecking || Date.now() < emailCooldownUntil) return;
    setEmailChecking(true);
    setEmailStatus("Checking inbox…");
    setError(null);
    try {
      const res = await fetch("/api/email/check", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Email check failed");

      if (data.skipped) {
        setEmailStatus(data.reason ?? "Gmail not configured");
      } else if (data.new_emails === 0) {
        setEmailStatus("Inbox checked — no new mail");
      } else {
        setEmailStatus(
          `Found ${data.new_emails} new ${
            data.new_emails === 1 ? "mail" : "mails"
          }${
            data.placement_related
              ? ` — ${data.placement_related} placement-related, screening…`
              : ""
          }${data.queued ? ` · ${data.queued} in Review` : ""}`
        );
      }

      const statusRes = await fetch("/api/sources/status");
      const statusData = await statusRes.json();
      if (statusRes.ok) setSourceStatus(statusData);

      window.dispatchEvent(new CustomEvent("nammacareer:jobs-updated"));
      setEmailCooldownUntil(Date.now() + 60_000);
    } catch (e) {
      setError(String(e));
      setEmailStatus(null);
    } finally {
      setEmailChecking(false);
    }
  }

  const prefs = sourceStatus?.search.preferences;
  const prefRole = prefs?.roles?.[0] ?? "AI intern";
  const prefLoc = prefs?.locations?.[0] ?? "Bengaluru";
  const emailCooldownLeft = Math.max(
    0,
    Math.ceil((emailCooldownUntil - Date.now()) / 1000)
  );

  const huntLine = liveRun
    ? phraseFromSteps(liveRun.steps ?? [], {
        target: liveRun.target,
        jobsFound: liveRun.jobs_found,
        jobsInserted: liveRun.jobs_inserted,
        finished: Boolean(liveRun.finished_at) && !huntLoading,
        status: liveRun.status,
      })
    : huntLoading
      ? "Starting…"
      : null;

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="font-display text-3xl text-ink">Activity</h1>
      <p className="mt-2 max-w-xl text-sm text-ink-muted">
        Hunter, heartbeats, manual ingest, and run history.
      </p>

      {configured === false && (
        <p className="mt-4 border border-rule bg-paper-raised px-3 py-2.5 text-sm text-ink">
          Supabase is not configured yet. Add keys in Settings, then restart.
        </p>
      )}

      {/* Hunter */}
      <section className="mt-6 max-w-2xl">
        <h2 className="section-label">Hunter</h2>
        <p className="mt-3 text-sm text-ink-muted">
          Autonomous job hunt: ATS probe first, then web search. Soft cap{" "}
          {quota?.daily_limit ?? 30} Tavily calls/day.
        </p>

        <div className="relative mt-3 inline-block">
          <button
            type="button"
            onClick={() => setHuntOpen((o) => !o)}
            disabled={huntLoading}
            className="btn-press bg-accent px-5 py-2 text-sm font-medium text-paper hover:bg-accent-hover disabled:opacity-50"
          >
            {huntLoading ? "Hunting…" : "Hunt now"}
          </button>
          {huntOpen && (
            <div className="absolute left-0 z-20 mt-1 min-w-[240px] border border-rule bg-paper-raised">
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-paper"
                onClick={() =>
                  runHunt({ mode: "preferences", role: prefRole, location: prefLoc })
                }
              >
                Preferences · {prefRole} / {prefLoc}
              </button>
              <div className="border-t border-rule px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Watchlist
              </div>
              {watchCompanies.length === 0 ? (
                <p className="px-3 py-2 text-xs text-ink-muted">No active companies</p>
              ) : (
                watchCompanies.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-paper"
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
            Quota table error: {sourceStatus.search.quota_table_error}.
          </p>
        )}

        {(huntLine || huntLoading) && (
          <StatusLine
            className="mt-3"
            line={huntLine ?? "Starting…"}
            running={huntLoading || Boolean(liveRun && !liveRun.finished_at)}
            details={
              liveRun ? <StepDetails steps={liveRun.steps ?? []} /> : undefined
            }
          />
        )}

        {recentRuns.length > 0 && (
          <div className="mt-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Last 5 runs
            </p>
            <ul className="mt-1.5 divide-y divide-rule border border-rule bg-paper-raised">
              {recentRuns.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-ink"
                    onClick={() =>
                      setExpandedRun((id) => (id === r.id ? null : r.id))
                    }
                  >
                    <span className="truncate">
                      <span className="font-mono text-ink-muted">{r.kind}</span> ·{" "}
                      {r.target}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                      {r.status} · {r.jobs_inserted}/{r.jobs_found} ·{" "}
                      {formatWhen(r.started_at)}
                    </span>
                  </button>
                  {expandedRun === r.id && (
                    <div className="border-t border-rule px-2.5 py-2">
                      <StatusLine
                        line={phraseFromSteps(r.steps as HuntStep[], {
                          target: r.target,
                          jobsFound: r.jobs_found,
                          jobsInserted: r.jobs_inserted,
                          finished: true,
                        })}
                        details={<StepDetails steps={(r.steps as HuntStep[]) ?? []} />}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Heartbeats */}
      <section className="mt-8">
        <h2 className="section-label">Heartbeats</h2>
        <div className="mt-3 grid gap-0 border border-rule sm:grid-cols-2">
          <div className="border-b border-rule bg-paper-raised p-3 sm:border-b-0 sm:border-r">
            <p className="font-display text-base text-ink">Gmail</p>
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
                        "Add it in Vercel env, then redeploy."}
                    </li>
                  ))}
                </ul>
              )}
            <p className="mt-2 text-sm text-ink-muted">
              Today: {sourceStatus?.gmail.ingested_today ?? 0} emails
            </p>
            <HeartbeatLine hb={sourceStatus?.gmail.heartbeat} fallbackNext="every ~10 min" />
            <button
              type="button"
              onClick={() => void handleCheckEmail()}
              disabled={
                emailChecking ||
                emailCooldownLeft > 0 ||
                !sourceStatus?.gmail.configured
              }
              className="btn-press mt-3 border border-ink px-3 py-1.5 text-xs font-medium text-ink hover:border-accent hover:text-accent disabled:opacity-50"
            >
              {emailChecking
                ? "Checking…"
                : emailCooldownLeft > 0
                  ? `Check email (${emailCooldownLeft}s)`
                  : "Check email now"}
            </button>
            {emailStatus && (
              <StatusLine className="mt-2" line={emailStatus} running={emailChecking} />
            )}
            {(sourceStatus?.gmail.recent_verdicts?.length ?? 0) > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-rule pt-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Last emails
                </p>
                {sourceStatus!.gmail.recent_verdicts!.map((v) => (
                  <p key={v.id} className="truncate text-xs text-ink">
                    <span className={v.placement ? "text-good" : "text-bad"}>
                      {v.label.replace(/[✓✗]/g, "").trim()}
                    </span>{" "}
                    <span className="text-ink-muted">{v.subject}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="bg-paper-raised p-3">
            <p className="font-display text-base text-ink">Notion watchlist</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {sourceStatus?.notion.configured ? "Public page sync" : "Not configured"}
            </p>
            <p className="mt-2 text-sm text-ink-muted">
              Active: {sourceStatus?.notion.active_companies ?? 0} companies
            </p>
            <HeartbeatLine hb={sourceStatus?.notion.heartbeat} fallbackNext="daily 03:00 UTC" />
            {(watchCompanies.length > 0 ||
              (sourceStatus?.notion.companies?.length ?? 0) > 0) && (
              <div className="mt-3 max-h-40 space-y-1.5 overflow-auto border-t border-rule pt-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Companies
                </p>
                {(watchCompanies.length
                  ? watchCompanies
                  : sourceStatus?.notion.companies ?? []
                ).map((c) => (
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
                      className="shrink-0 text-[10px] font-medium text-accent underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      Hunt
                    </button>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Add company manually
            </p>
            <input
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder="Company name"
              className="mt-1 w-full border border-rule bg-paper px-2 py-1 text-xs text-ink"
            />
            <input
              type="date"
              value={manualFundedDate}
              onChange={(e) => setManualFundedDate(e.target.value)}
              className="mt-2 w-full border border-rule bg-paper px-2 py-1 text-xs text-ink"
            />
            <button
              type="button"
              onClick={handleAddManualCompany}
              disabled={manualCompanyLoading || !manualCompany.trim()}
              className="mt-2 text-xs font-medium text-accent underline-offset-2 hover:underline disabled:opacity-50"
            >
              {manualCompanyLoading ? "Adding…" : "Add to watchlist"}
            </button>
            {manualCompanyMsg && (
              <p className="mt-1 text-xs text-good">{manualCompanyMsg}</p>
            )}
          </div>
        </div>
      </section>

      {/* Manual ingest */}
      <section className="mt-8 max-w-2xl">
        <h2 className="section-label">Manual ingest</h2>
        <p className="mt-3 text-sm text-ink-muted">
          Paste a placement email, JD text, or a public Google Doc / page URL.
        </p>
        <div className="mt-3 flex gap-2">
          {(["email", "jd", "url"] as IngestType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setIngestType(t)}
              className={`border px-3 py-1.5 text-sm font-medium capitalize ${
                ingestType === t
                  ? "border-accent text-accent"
                  : "border-rule text-ink-muted hover:text-ink"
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
          className="mt-3 w-full resize-y border border-rule bg-paper-raised px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
        <button
          type="button"
          onClick={handleIngest}
          disabled={ingestLoading || !ingestContent.trim()}
          className="btn-press mt-3 bg-ink px-5 py-2 text-sm font-medium text-paper hover:bg-accent disabled:opacity-50"
        >
          {ingestLoading ? "Ingesting…" : "Ingest"}
        </button>
        {ingestMsg && (
          <StatusLine
            className="mt-2"
            line={ingestMsg}
            running={ingestLoading}
          />
        )}
      </section>

      {error && <p className="mt-4 text-sm text-bad">{error}</p>}
    </div>
  );
}
