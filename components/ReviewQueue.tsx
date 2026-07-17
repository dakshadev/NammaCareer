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
  const [attentionOpen, setAttentionOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load jobs");
      setJobs(data.jobs ?? []);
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

  async function patchStatus(id: string, status: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/jobs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Update failed");
      await load();
      window.dispatchEvent(new CustomEvent("nammacareer:jobs-updated"));
    } catch (e) {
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
        <p className="text-ink-muted">Loading review queue…</p>
      </div>
    );
  }

  return (
    <div className="px-4 py-8 sm:px-10 sm:py-12">
      <h1 className="font-display text-2xl text-ink sm:text-3xl">
        Review Queue — {inReview.length} job{inReview.length === 1 ? "" : "s"} waiting
      </h1>
      <p className="mt-2 text-ink-muted">
        One decision per opportunity. Approve to pipeline, decline to archive.
      </p>

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}

      <div className="mt-8 space-y-4">
        {inReview.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ink/20 bg-white/40 px-6 py-10 text-center text-ink-muted">
            Inbox zero — new opportunities appear here automatically.
          </p>
        ) : (
          inReview.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              busy={busyId === job.id}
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
            className="text-sm font-medium text-amber-800 hover:underline"
          >
            Needs attention ({errors.length}) {attentionOpen ? "▾" : "▸"}
          </button>
          {attentionOpen && (
            <div className="mt-3 space-y-3">
              {errors.map((job) => (
                <div
                  key={job.id}
                  className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-ink">
                        {job.company ?? "Unparsed job"} — {job.role ?? "—"}
                      </p>
                      <div className="mt-1">
                        <SourceBadge source={job.source} />
                      </div>
                      <p className="mt-2 text-sm text-red-700">
                        {job.error_message ?? "Unknown error"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === job.id}
                      onClick={() => patchStatus(job.id, "pending")}
                      className="rounded-md border border-ink/20 bg-white px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-50"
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
