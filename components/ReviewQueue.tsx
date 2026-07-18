"use client";

import { useCallback, useEffect, useState } from "react";
import { JobCard } from "@/components/JobCard";
import { SourceBadge } from "@/components/SourceBadge";
import type { Job } from "@/lib/types";

export function ReviewQueue() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [processing, setProcessing] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [draining, setDraining] = useState(false);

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
    load();
  }, [load]);

  useEffect(() => {
    if (processing <= 0) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [processing, load]);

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

  async function patchStatus(id: string, status: string) {
    setBusyId(id);
    setError(null);
    const prev = jobs;
    if (status === "approved" || status === "declined") {
      setLeavingId(id);
      await new Promise((r) => setTimeout(r, 150));
      setJobs((list) => list.filter((j) => j.id !== id));
      setLeavingId(null);
    } else if (status === "pending") {
      setJobs((list) =>
        list.map((j) => (j.id === id ? { ...j, status: "pending" as Job["status"] } : j))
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
  }

  const inReview = jobs.filter((j) => j.status === "in_review");
  const errors = jobs.filter((j) => j.status === "error");

  if (loading) {
    return (
      <div className="px-4 py-8 sm:px-10 sm:py-12">
        <p className="font-mono text-sm text-ink-muted">Loading review queue…</p>
      </div>
    );
  }

  return (
    <div className="px-4 py-8 sm:px-10 sm:py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border bg-surface px-3 py-2 font-mono text-xs text-ink-muted">
        <div className="flex items-center gap-3">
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
          className="btn-press rounded-control border border-border px-2.5 py-1 text-accent hover:border-accent disabled:opacity-50"
        >
          {draining ? "Processing…" : "Process now"}
        </button>
      </div>

      <h1 className="font-display text-2xl text-ink sm:text-3xl">
        Review Queue — {inReview.length} job{inReview.length === 1 ? "" : "s"} waiting
      </h1>
      <p className="mt-2 text-ink-muted">
        One decision per opportunity. Approve to pipeline, decline to archive.
      </p>

      {error && <p className="mt-4 text-sm text-bad">{error}</p>}

      <div className="mt-8 space-y-4">
        {inReview.length === 0 ? (
          <div className="px-1 py-10">
            <p className="font-mono text-sm uppercase tracking-wider text-ink">
              No jobs in queue
            </p>
            <p className="mt-2 text-sm text-ink-muted">
              New opportunities land here automatically.
            </p>
          </div>
        ) : (
          inReview.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              busy={busyId === job.id}
              leaving={leavingId === job.id}
              onApprove={(id) => patchStatus(id, "approved")}
              onDecline={(id) => patchStatus(id, "declined")}
            />
          ))
        )}
      </div>

      {errors.length > 0 && (
        <div className="mt-10">
          <button
            type="button"
            onClick={() => setAttentionOpen((v) => !v)}
            className="font-mono text-sm text-warn hover:underline"
          >
            Needs attention ({errors.length}) {attentionOpen ? "▾" : "▸"}
          </button>
          {attentionOpen && (
            <div className="mt-3 space-y-3">
              {errors.map((job) => (
                <div
                  key={job.id}
                  className="rounded-card border border-border bg-surface px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-display text-ink">
                        {job.company ?? "Unparsed job"} — {job.role ?? "—"}
                      </p>
                      <div className="mt-1">
                        <SourceBadge source={job.source} />
                      </div>
                      <p className="mt-2 text-sm text-bad">
                        {job.error_message ?? "Unknown error"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === job.id}
                      onClick={() => patchStatus(job.id, "pending")}
                      className="btn-press rounded-control border border-border px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-50"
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
    </div>
  );
}
