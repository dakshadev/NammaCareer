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
  ScoreRing,
  jobScoreClass,
} from "@/components/JobCard";
import { JobOverview } from "@/components/JobOverview";
import { PageShell } from "@/components/PageShell";
import { SourceBadge } from "@/components/SourceBadge";
import { TodayStrip } from "@/components/TodayStrip";
import type { TodayData } from "@/lib/today-types";
import type { Job } from "@/lib/types";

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
  const sortDeadline = searchParams.get("sort") === "deadline";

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
    if (processing <= 0) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [processing, load]);

  const inReview = useMemo(() => {
    const list = jobs.filter((j) => j.status === "in_review");
    if (!sortDeadline) return list;
    return [...list].sort(
      (a, b) => deadlineSortKey(a.deadline) - deadlineSortKey(b.deadline)
    );
  }, [jobs, sortDeadline]);

  const errors = useMemo(
    () => jobs.filter((j) => j.status === "error"),
    [jobs]
  );

  // Keep selection valid; auto-select first on desktop when empty selection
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

  // Scroll selected row into view only on explicit nav (not approve-advance)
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

  const patchStatus = useCallback(
    async (id: string, status: string, opts?: { advance?: boolean }) => {
      setBusyId(id);
      setError(null);
      const prev = jobs;

      if (status === "approved" || status === "declined") {
        const list = jobs.filter((j) => j.status === "in_review");
        const sorted = sortDeadline
          ? [...list].sort(
              (a, b) =>
                deadlineSortKey(a.deadline) - deadlineSortKey(b.deadline)
            )
          : list;
        const idx = sorted.findIndex((j) => j.id === id);
        const next =
          sorted[idx + 1] ?? sorted[idx - 1] ?? null;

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
    [jobs, load, sortDeadline]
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
        // Reserved — do not steal focus / open browser find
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
      <PageShell dense>
        <p className="font-mono text-sm text-ink-muted">Loading review queue…</p>
      </PageShell>
    );
  }

  const processingBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
      <div className="flex items-center gap-2">
        {processing > 0 && (
          <span
            className="inline-block h-1.5 w-1.5 rounded-full bg-accent animate-pulse-dot"
            aria-hidden
          />
        )}
        <span>
          ⏳ {processing} processing · ⚠ {errorCount} need attention
        </span>
        {processing > 0 && (
          <span className="inline-block h-3 w-3 animate-spin rounded-full border border-border border-t-accent" />
        )}
      </div>
      <button
        type="button"
        onClick={() => void handleProcessNow()}
        disabled={draining}
        className="btn-press rounded-control border border-border px-2 py-0.5 text-accent hover:border-accent disabled:opacity-50"
      >
        {draining ? "Processing…" : "Process now"}
      </button>
    </div>
  );

  const listPane = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 border-b border-border pb-2">
        {processingBar}
        <div className="flex items-baseline justify-between gap-2 px-0.5">
          <h1 className="font-display text-lg text-ink">
            Review
            <span className="ml-2 font-mono text-sm text-ink-muted">
              {inReview.length}
            </span>
          </h1>
          {sortDeadline && (
            <Link
              href="/review"
              className="font-mono text-[10px] text-accent hover:text-accent-hover"
            >
              Clear sort
            </Link>
          )}
        </div>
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
          <ul className="divide-y divide-border">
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
                        ? "border-accent bg-surface-2"
                        : "border-transparent hover:bg-surface"
                    }`}
                    style={{ minHeight: 64, maxHeight: 72 }}
                  >
                    <span
                      className={`mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        selected ? "bg-transparent" : "bg-accent/70"
                      }`}
                      aria-hidden
                      title="Unreviewed"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-ink">
                        <span className="font-medium">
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
                    <ScoreRing score={job.match_score} size={28} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {errors.length > 0 && (
        <div className="shrink-0 border-t border-border pt-2">
          <button
            type="button"
            onClick={() => setAttentionOpen((v) => !v)}
            className="font-mono text-xs text-warn hover:underline"
          >
            Needs attention ({errors.length}) {attentionOpen ? "▾" : "▸"}
          </button>
          {attentionOpen && (
            <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
              {errors.map((job) => (
                <div
                  key={job.id}
                  className="rounded-control border border-border bg-surface px-2.5 py-2"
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
                      className="btn-press shrink-0 rounded-control border border-border px-2 py-1 text-xs text-ink hover:bg-surface-2 disabled:opacity-50"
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
          ⌨ j/k · a · d
        </p>
      )}
    </div>
  );

  const detailPane = selectedJob ? (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-bg pb-3 pt-0.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl text-ink">
              {selectedJob.company ?? "Unknown"} —{" "}
              {selectedJob.role ?? "Role TBD"}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <ScoreRing score={selectedJob.match_score} size={36} />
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
              className="btn-press rounded-control bg-accent px-3 py-1.5 text-sm font-medium text-bg hover:bg-accent-hover disabled:opacity-50"
            >
              ✓ Approve
            </button>
            <button
              type="button"
              disabled={busyId === selectedJob.id}
              onClick={() => void patchStatus(selectedJob.id, "declined")}
              className="btn-press rounded-control border border-border px-3 py-1.5 text-sm font-medium text-ink hover:border-bad hover:text-bad disabled:opacity-50"
            >
              ✗ Decline
            </button>
            <Link
              href={`/jobs/${selectedJob.id}`}
              className="rounded-control border border-border px-3 py-1.5 text-sm font-medium text-accent hover:border-accent"
            >
              Open full page ↗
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
      className="flex min-h-0 flex-1 flex-col lg:overflow-hidden"
    >
      <TodayStrip data={today} />

      {/* Desktop split-pane */}
      <div className="hidden min-h-0 flex-1 gap-0 overflow-hidden rounded-card border border-border lg:flex">
        <div className="flex w-[380px] shrink-0 flex-col border-r border-border bg-surface p-3">
          {listPane}
        </div>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg p-4">
          {detailPane}
        </div>
      </div>

      {/* Mobile: list only → row opens /jobs/[id] */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        {listPane}
      </div>
    </PageShell>
  );
}
