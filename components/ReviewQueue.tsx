"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  isDeadlineSoon,
  jobScoreClass,
} from "@/components/JobCard";
import { JobOverview } from "@/components/JobOverview";
import { PageShell } from "@/components/PageShell";
import { ScoreMeter } from "@/components/ScoreMeter";
import { SourceBadge } from "@/components/SourceBadge";
import { StatusLine } from "@/components/StatusLine";
import { TodayStrip } from "@/components/TodayStrip";
import type { TodayData } from "@/lib/today-types";
import type { Job } from "@/lib/types";

const LS_MIN = "nc.review.minScore";
const LS_SORT = "nc.review.sort";

type SortMode = "score" | "newest" | "deadline";
type MinScore = "" | "40" | "60" | "75";

function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest("input, textarea, select, [contenteditable=true]"));
}

function deadlineSortKey(deadline: string | null): number {
  if (!deadline) return Infinity;
  const d = Date.parse(deadline);
  if (!Number.isNaN(d)) return d;
  const m = deadline.match(/within\s*(\d+)\s*day|in\s*(\d+)\s*day/i);
  if (m) return Date.now() + Number(m[1] ?? m[2]) * 86400000;
  if (/tomorrow/i.test(deadline)) return Date.now() + 86400000;
  return Infinity;
}

type Props = {
  today: TodayData;
};

export function ReviewQueue({ today }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSortDeadline = searchParams.get("sort") === "deadline";

  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [processing, setProcessing] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [draining, setDraining] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [showBelow, setShowBelow] = useState(false);

  const [minScore, setMinScore] = useState<MinScore>("");
  const [sortMode, setSortMode] = useState<SortMode>("score");
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [emailChecking, setEmailChecking] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailCooldownUntil, setEmailCooldownUntil] = useState(0);
  const [, setTick] = useState(0);

  const selectedIdRef = useRef<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const skipScrollRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => setIsDesktop(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // Load persisted filter/sort + profile default
  useEffect(() => {
    const storedMin = localStorage.getItem(LS_MIN) as MinScore | null;
    const storedSort = localStorage.getItem(LS_SORT) as SortMode | null;
    if (storedSort === "score" || storedSort === "newest" || storedSort === "deadline") {
      setSortMode(storedSort);
    } else if (urlSortDeadline) {
      setSortMode("deadline");
    }

    fetch("/api/profile")
      .then(async (res) => {
        const data = await res.json();
        const def = data.profile?.preferences?.min_score_default;
        if (storedMin === "" || storedMin === "40" || storedMin === "60" || storedMin === "75") {
          setMinScore(storedMin);
        } else if (def === 40 || def === 60 || def === 75) {
          setMinScore(String(def) as MinScore);
        }
      })
      .catch(() => undefined)
      .finally(() => setPrefsLoaded(true));
  }, [urlSortDeadline]);

  useEffect(() => {
    if (!prefsLoaded) return;
    localStorage.setItem(LS_MIN, minScore);
  }, [minScore, prefsLoaded]);

  useEffect(() => {
    if (!prefsLoaded) return;
    localStorage.setItem(LS_SORT, sortMode);
  }, [sortMode, prefsLoaded]);

  useEffect(() => {
    if (emailCooldownUntil <= Date.now()) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [emailCooldownUntil]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load jobs");
      setJobs(data.jobs ?? []);
      setProcessing(data.counts?.processing ?? 0);
      setErrorCount(data.counts?.errors ?? 0);
      setError(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handler = () => void load();
    window.addEventListener("nammacareer:jobs-updated", handler);
    return () => window.removeEventListener("nammacareer:jobs-updated", handler);
  }, [load]);

  useEffect(() => {
    if (processing <= 0) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [processing, load]);

  const allInReview = useMemo(
    () => jobs.filter((j) => j.status === "in_review"),
    [jobs]
  );

  const threshold = minScore ? Number(minScore) : 0;

  const filteredOut = useMemo(() => {
    if (!threshold) return [];
    return allInReview.filter(
      (j) => j.match_score == null || j.match_score < threshold
    );
  }, [allInReview, threshold]);

  const inReview = useMemo(() => {
    let list = showBelow || !threshold
      ? allInReview
      : allInReview.filter(
          (j) => j.match_score != null && j.match_score >= threshold
        );

    list = [...list];
    if (sortMode === "deadline") {
      list.sort(
        (a, b) => deadlineSortKey(a.deadline) - deadlineSortKey(b.deadline)
      );
    } else if (sortMode === "newest") {
      list.sort(
        (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
      );
    } else {
      list.sort(
        (a, b) => (b.match_score ?? -1) - (a.match_score ?? -1)
      );
    }
    return list;
  }, [allInReview, threshold, showBelow, sortMode]);

  const errors = useMemo(
    () => jobs.filter((j) => j.status === "error"),
    [jobs]
  );

  useEffect(() => {
    if (inReview.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId && inReview.some((j) => j.id === selectedId)) return;
    if (isDesktop) {
      setSelectedId(inReview[0].id);
    }
  }, [inReview, selectedId, isDesktop]);

  useEffect(() => {
    if (!selectedId || skipScrollRef.current) {
      skipScrollRef.current = false;
      return;
    }
    const el = rowRefs.current.get(selectedId);
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const selectedJob = inReview.find((j) => j.id === selectedId) ?? null;

  async function handleProcessNow() {
    setDraining(true);
    setError(null);
    try {
      const res = await fetch("/api/process/drain", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Drain failed");
      await load();
      window.dispatchEvent(new CustomEvent("nammacareer:jobs-updated"));
    } catch (e) {
      setError(String(e));
    } finally {
      setDraining(false);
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
          `Found ${data.new_emails} new placement mail — screening…${
            data.queued ? ` · ${data.queued} ready` : ""
          }`
        );
      }
      await load();
      window.dispatchEvent(new CustomEvent("nammacareer:jobs-updated"));
      setEmailCooldownUntil(Date.now() + 60_000);
    } catch (e) {
      setError(String(e));
      setEmailStatus(null);
    } finally {
      setEmailChecking(false);
    }
  }

  const patchStatus = useCallback(
    async (id: string, status: string, opts?: { advance?: boolean }) => {
      setBusyId(id);
      setError(null);
      const prev = jobs;

      if (status === "approved" || status === "declined") {
        const idx = inReview.findIndex((j) => j.id === id);
        const next = inReview[idx + 1] ?? inReview[idx - 1] ?? null;

        if (opts?.advance !== false) {
          skipScrollRef.current = true;
          setSelectedId(next?.id ?? null);
        }

        setJobs((curr) => curr.filter((j) => j.id !== id));
      } else if (status === "pending") {
        setJobs((list) =>
          list.map((j) =>
            j.id === id ? { ...j, status: "pending" as Job["status"] } : j
          )
        );
      }

      try {
        const res = await fetch(`/api/jobs/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        let data: { error?: string } = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }
        if (!res.ok) {
          throw new Error(
            `${res.status}: ${data.error ?? res.statusText ?? "Update failed"}`
          );
        }
        await load();
        window.dispatchEvent(new CustomEvent("nammacareer:jobs-updated"));
      } catch (e) {
        setJobs(prev);
        setError(String(e));
      } finally {
        setBusyId(null);
      }
    },
    [jobs, load, inReview]
  );

  const moveSelection = useCallback(
    (delta: number) => {
      if (inReview.length === 0) return;
      const idx = inReview.findIndex((j) => j.id === selectedIdRef.current);
      const nextIdx =
        idx < 0
          ? 0
          : Math.max(0, Math.min(inReview.length - 1, idx + delta));
      setSelectedId(inReview[nextIdx].id);
    },
    [inReview]
  );

  useEffect(() => {
    if (!isDesktop) return;

    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "j" || key === "arrowdown") {
        e.preventDefault();
        moveSelection(1);
      } else if (key === "k" || key === "arrowup") {
        e.preventDefault();
        moveSelection(-1);
      } else if (key === "a") {
        e.preventDefault();
        const id = selectedIdRef.current;
        if (id && busyId !== id) void patchStatus(id, "approved");
      } else if (key === "d") {
        e.preventDefault();
        const id = selectedIdRef.current;
        if (id && busyId !== id) void patchStatus(id, "declined");
      } else if (key === "enter") {
        e.preventDefault();
        const id = selectedIdRef.current;
        if (id) router.push(`/jobs/${id}`);
      } else if (key === "/") {
        e.preventDefault();
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDesktop, moveSelection, patchStatus, busyId, router]);

  function handleRowActivate(job: Job) {
    if (isDesktop) {
      setSelectedId(job.id);
    } else {
      router.push(`/jobs/${job.id}`);
    }
  }

  if (loading) {
    return (
      <PageShell dense className="flex h-full min-h-0 flex-col">
        <p className="font-mono text-sm text-ink-muted">Loading review queue…</p>
      </PageShell>
    );
  }

  const emailCooldownLeft = Math.max(
    0,
    Math.ceil((emailCooldownUntil - Date.now()) / 1000)
  );

  const processingLine =
    processing > 0
      ? `Screening ${processing} ${processing === 1 ? "job" : "jobs"} against your profile…`
      : errorCount > 0
        ? `${errorCount} need attention`
        : "Queue idle";

  const processingBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-rule bg-paper-raised px-2.5 py-1.5">
      <StatusLine
        line={emailStatus ?? processingLine}
        running={processing > 0 || draining || emailChecking}
        details={
          <span>
            {processing} processing · {errorCount} errors
            {emailStatus ? ` · ${emailStatus}` : ""}
          </span>
        }
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCheckEmail()}
          disabled={emailChecking || emailCooldownLeft > 0}
          title="Check email now"
          className="btn-press border border-rule px-2 py-0.5 font-mono text-[11px] text-ink hover:border-accent hover:text-accent disabled:opacity-50"
        >
          {emailChecking
            ? "…"
            : emailCooldownLeft > 0
              ? `${emailCooldownLeft}s`
              : "Mail"}
        </button>
        <button
          type="button"
          onClick={() => void handleProcessNow()}
          disabled={draining}
          className="btn-press border border-rule px-2 py-0.5 font-mono text-[11px] text-accent hover:border-accent disabled:opacity-50"
        >
          {draining ? "Processing…" : "Process now"}
        </button>
      </div>
    </div>
  );

  const listPane = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 border-b border-rule pb-2">
        {processingBar}
        <div className="flex flex-wrap items-end justify-between gap-2 px-0.5">
          <h1 className="font-display text-xl text-ink">
            Review
            <span className="ml-2 font-mono text-sm text-ink-muted">
              {inReview.length}
            </span>
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Min
              <select
                value={minScore}
                onChange={(e) => {
                  setMinScore(e.target.value as MinScore);
                  setShowBelow(false);
                }}
                className="border border-rule bg-paper px-1 py-0.5 text-[11px] normal-case tracking-normal text-ink"
              >
                <option value="">All</option>
                <option value="40">40+</option>
                <option value="60">60+</option>
                <option value="75">75+</option>
              </select>
            </label>
            <label className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Sort
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="border border-rule bg-paper px-1 py-0.5 text-[11px] normal-case tracking-normal text-ink"
              >
                <option value="score">Score ↓</option>
                <option value="newest">Newest</option>
                <option value="deadline">Deadline soonest</option>
              </select>
            </label>
          </div>
        </div>
        {!showBelow && filteredOut.length > 0 && (
          <button
            type="button"
            onClick={() => setShowBelow(true)}
            className="font-mono text-[10px] text-ink-muted underline-offset-2 hover:text-accent hover:underline"
          >
            {filteredOut.length} below threshold — show
          </button>
        )}
      </div>

      {error && <p className="mt-2 text-sm text-bad">{error}</p>}

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {inReview.length === 0 ? (
          <div className="px-1 py-8">
            <p className="font-mono text-sm uppercase tracking-wider text-ink">
              No jobs in queue
            </p>
            <p className="mt-1.5 text-sm text-ink-muted">
              New opportunities land here automatically.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {inReview.map((job) => {
              const selected = job.id === selectedId;
              const hot = isDeadlineSoon(job.deadline);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    ref={(el) => {
                      if (el) rowRefs.current.set(job.id, el);
                      else rowRefs.current.delete(job.id);
                    }}
                    onClick={() => handleRowActivate(job)}
                    className={`flex w-full items-center gap-2 border-l-2 px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? "border-accent bg-paper"
                        : "border-transparent hover:bg-paper"
                    }`}
                    style={{ minHeight: 64, maxHeight: 72 }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-ink">
                        <span className="font-display font-medium">
                          {job.company ?? "Unknown"}
                        </span>
                        <span className="text-ink-muted"> — </span>
                        <span className="text-ink-muted">
                          {job.role ?? "Role TBD"}
                        </span>
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-ink-muted">
                        <SourceBadge source={job.source} />
                        {job.location && (
                          <span className="truncate">{job.location}</span>
                        )}
                        {job.deadline && (
                          <span
                            className={
                              hot ? "font-medium text-bad" : undefined
                            }
                          >
                            {job.deadline}
                          </span>
                        )}
                      </div>
                    </div>
                    <ScoreMeter score={job.match_score} size="sm" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {errors.length > 0 && (
        <div className="shrink-0 border-t border-rule pt-2">
          <button
            type="button"
            onClick={() => setAttentionOpen((v) => !v)}
            className="font-mono text-xs text-warn hover:underline"
          >
            Needs attention ({errors.length}) {attentionOpen ? "[-]" : "[+]"}
          </button>
          {attentionOpen && (
            <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
              {errors.map((job) => (
                <div
                  key={job.id}
                  className="border border-rule bg-paper-raised px-2.5 py-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">
                        {job.company ?? "Unparsed"} — {job.role ?? "—"}
                      </p>
                      <p className="mt-0.5 text-xs text-bad">
                        {job.error_message ?? "Unknown error"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === job.id}
                      onClick={() => void patchStatus(job.id, "pending")}
                      className="btn-press shrink-0 border border-rule px-2 py-1 text-xs text-ink hover:border-accent disabled:opacity-50"
                    >
                      Retry
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isDesktop && (
        <p className="mt-2 shrink-0 font-mono text-[10px] text-ink-muted">
          j/k · a · d
        </p>
      )}
    </div>
  );

  const detailPane = selectedJob ? (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sticky top-0 z-10 shrink-0 border-b border-rule bg-paper pb-3 pt-0.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl text-ink">
              {selectedJob.company ?? "Unknown"} —{" "}
              {selectedJob.role ?? "Role TBD"}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <ScoreMeter score={selectedJob.match_score} size="md" />
              <span
                className={`font-mono text-sm font-medium tabular-nums ${jobScoreClass(selectedJob.match_score)}`}
              >
                {selectedJob.match_score != null
                  ? `Match ${selectedJob.match_score}`
                  : "No score"}
              </span>
              <SourceBadge source={selectedJob.source} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyId === selectedJob.id}
              onClick={() => void patchStatus(selectedJob.id, "approved")}
              className="btn-press bg-accent px-4 py-1.5 text-sm font-medium text-paper hover:bg-accent-hover disabled:opacity-50"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busyId === selectedJob.id}
              onClick={() => void patchStatus(selectedJob.id, "declined")}
              className="btn-press border border-ink px-4 py-1.5 text-sm font-medium text-ink hover:border-bad hover:text-bad disabled:opacity-50"
            >
              Decline
            </button>
            <Link
              href={`/jobs/${selectedJob.id}?tab=chat`}
              className="border border-rule px-3 py-1.5 text-sm font-medium text-ink hover:border-accent hover:text-accent"
            >
              Chat
            </Link>
            <Link
              href={`/jobs/${selectedJob.id}?tab=apply`}
              className="border border-rule px-3 py-1.5 text-sm font-medium text-ink hover:border-accent hover:text-accent"
            >
              Apply
            </Link>
            <Link
              href={`/jobs/${selectedJob.id}`}
              className="border border-rule px-3 py-1.5 text-sm font-medium text-accent hover:underline"
            >
              Open
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
        <JobOverview job={selectedJob} compact />
      </div>
    </div>
  ) : (
    <div className="flex flex-1 flex-col items-start justify-center px-2 py-10">
      <p className="font-display text-lg text-ink">Select a job</p>
      <p className="mt-2 font-mono text-sm text-ink-muted">
        {inReview.length} waiting · {processing} processing · {errorCount}{" "}
        need attention
      </p>
      <p className="mt-4 text-sm text-ink-muted">
        Use j/k to move, a to approve, d to decline.
      </p>
    </div>
  );

  return (
    <PageShell
      dense
      className="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div className="shrink-0">
        <TodayStrip data={today} />
      </div>

      <div className="hidden min-h-0 flex-1 gap-0 overflow-hidden border border-rule lg:flex">
        <div className="flex h-full w-[380px] shrink-0 flex-col overflow-hidden border-r border-rule bg-surface p-3">
          {listPane}
        </div>
        <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-bg p-4">
          {detailPane}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:hidden">
        {listPane}
      </div>
    </PageShell>
  );
}
