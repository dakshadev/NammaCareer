"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { jobScoreClass, scoreRingColor } from "@/components/JobCard";
import type { Job, JobStatus } from "@/lib/types";

const PIPELINE_STATUSES: JobStatus[] = [
  "approved",
  "applied",
  "interview",
  "offer",
  "closed",
  "declined",
];

const COLUMNS = [
  { id: "approved", title: "Approved", statuses: ["approved"] as JobStatus[] },
  { id: "applied", title: "Applied", statuses: ["applied"] as JobStatus[] },
  { id: "interview", title: "Interview", statuses: ["interview"] as JobStatus[] },
  {
    id: "offer_closed",
    title: "Offer · Closed",
    statuses: ["offer", "closed"] as JobStatus[],
  },
] as const;

function daysInStatus(job: Job): number {
  const anchor =
    job.status === "applied" && job.applied_at
      ? job.applied_at
      : job.created_at;
  const ms = Date.now() - Date.parse(anchor);
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

function sortJobs(jobs: Job[], columnId: string) {
  if (columnId === "interview") {
    return [...jobs].sort((a, b) => {
      const ta = a.interview_at ? Date.parse(a.interview_at) : Infinity;
      const tb = b.interview_at ? Date.parse(b.interview_at) : Infinity;
      return ta - tb;
    });
  }
  return [...jobs].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}

function MiniScore({ score }: { score: number | null }) {
  const value = score ?? 0;
  const r = 10;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value)) / 100;
  const color = scoreRingColor(score);
  return (
    <div className="relative h-6 w-6 shrink-0">
      <svg viewBox="0 0 28 28" className="h-6 w-6 -rotate-90">
        <circle cx="14" cy="14" r={r} fill="none" stroke="var(--border)" strokeWidth="1.5" />
        <circle
          cx="14"
          cy="14"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray={`${c * pct} ${c * (1 - pct)}`}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-mono text-[9px] tabular-nums ${jobScoreClass(score)}`}
      >
        {score ?? "—"}
      </span>
    </div>
  );
}

type Props = {
  initialJobs: Job[];
};

export function KanbanBoard({ initialJobs }: Props) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initialJobs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [focusInterview, setFocusInterview] = useState(false);

  useEffect(() => {
    const apply = () => setFocusInterview(window.location.hash === "#interview");
    apply();
    window.addEventListener("hashchange", apply);
    if (window.location.hash === "#interview") {
      document.getElementById("col-interview")?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  const patchStatus = useCallback(
    async (job: Job, newStatus: JobStatus) => {
      const prev = jobs;
      setBusyId(job.id);
      setErrors((e) => {
        const next = { ...e };
        delete next[job.id];
        return next;
      });

      const optimistic: Job = {
        ...job,
        status: newStatus,
        applied_at:
          newStatus === "applied" && !job.applied_at
            ? new Date().toISOString()
            : job.applied_at,
      };

      if (newStatus === "declined") {
        setJobs((list) => list.filter((j) => j.id !== job.id));
      } else {
        setJobs((list) =>
          list.map((j) => (j.id === job.id ? optimistic : j))
        );
      }

      try {
        const res = await fetch(`/api/jobs/${job.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        });
        let data: { error?: string; job?: Job } = {};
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
        setJobs((list) => {
          if (newStatus === "declined") {
            return list.filter((j) => j.id !== job.id);
          }
          return list.map((j) => (j.id === job.id ? (data.job as Job) : j));
        });
      } catch (e) {
        setJobs(prev);
        setErrors((err) => ({ ...err, [job.id]: String(e) }));
      } finally {
        setBusyId(null);
      }
    },
    [jobs]
  );

  return (
    <div className="grid grid-cols-1 gap-2 xl:grid-cols-4">
      {COLUMNS.map((col) => {
        const colJobs = sortJobs(
          jobs.filter((j) => col.statuses.includes(j.status)),
          col.id
        );
        const highlighted = focusInterview && col.id === "interview";

        return (
          <section
            key={col.id}
            id={`col-${col.id}`}
            className={`flex min-h-[160px] flex-col rounded-card border bg-bg p-2 ${
              highlighted
                ? "border-accent ring-1 ring-accent/40"
                : "border-border"
            }`}
          >
            <header className="mb-2 flex items-center justify-between px-1">
              <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                {col.title}
              </h2>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {colJobs.length}
              </span>
            </header>

            <div className="flex flex-1 flex-col gap-1.5">
              {colJobs.length === 0 ? (
                <p className="py-4 text-center font-mono text-xs text-ink-muted">—</p>
              ) : (
                colJobs.map((job) => (
                  <article
                    key={job.id}
                    className="flex cursor-pointer items-center gap-2 rounded-control border border-border bg-surface px-2 py-1.5 transition-colors hover:bg-surface-2"
                    style={{ minHeight: 48, maxHeight: 56 }}
                    onClick={(e) => {
                      if (
                        (e.target as HTMLElement).closest("select, option")
                      ) {
                        return;
                      }
                      router.push(`/jobs/${job.id}`);
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-ink">
                        <span className="font-medium">
                          {job.company ?? "Unknown"}
                        </span>
                        <span className="text-ink-muted"> · </span>
                        <span className="text-ink-muted">
                          {job.role ?? "Role TBD"}
                        </span>
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-ink-muted">
                        <MiniScore score={job.match_score} />
                        <span>{daysInStatus(job)}d</span>
                        {col.id === "offer_closed" && (
                          <span className="uppercase">{job.status}</span>
                        )}
                      </div>
                    </div>

                    <div
                      className="shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        disabled={busyId === job.id}
                        value={job.status}
                        onChange={(e) =>
                          patchStatus(job, e.target.value as JobStatus)
                        }
                        className="max-w-[88px] rounded-control border border-border bg-surface-2 px-1 py-0.5 text-[10px] text-ink disabled:opacity-50"
                      >
                        {PIPELINE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.charAt(0).toUpperCase() + s.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {errors[job.id] && (
                      <p className="sr-only text-xs text-bad">{errors[job.id]}</p>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
