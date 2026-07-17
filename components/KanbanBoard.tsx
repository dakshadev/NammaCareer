"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { jobScoreClass } from "@/components/JobCard";
import { SourceBadge } from "@/components/SourceBadge";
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

function formatInterviewAt(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isInterviewSoon(interviewAt: string | null) {
  if (!interviewAt) return false;
  const ms = Date.parse(interviewAt) - Date.now();
  return ms >= 0 && ms <= 48 * 60 * 60 * 1000;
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

type Props = {
  initialJobs: Job[];
};

export function KanbanBoard({ initialJobs }: Props) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initialJobs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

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
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Update failed");
        setJobs((list) => {
          if (newStatus === "declined") {
            return list.filter((j) => j.id !== job.id);
          }
          return list.map((j) => (j.id === job.id ? data.job : j));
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
    <div className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-4">
      {COLUMNS.map((col) => {
        const colJobs = sortJobs(
          jobs.filter((j) => col.statuses.includes(j.status)),
          col.id
        );

        return (
          <section
            key={col.id}
            className="flex min-h-[200px] flex-col rounded-lg border border-ink/10 bg-white/40 p-3"
          >
            <header className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-ink">{col.title}</h2>
              <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs text-ink-muted">
                {colJobs.length}
              </span>
            </header>

            <div className="flex flex-1 flex-col gap-3">
              {colJobs.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-muted/60">—</p>
              ) : (
                colJobs.map((job) => (
                  <article
                    key={job.id}
                    className="cursor-pointer rounded-lg border border-ink/10 bg-white/80 p-3 shadow-sm backdrop-blur-sm transition hover:border-ink/20"
                    onClick={(e) => {
                      if (
                        (e.target as HTMLElement).closest("select, option")
                      ) {
                        return;
                      }
                      router.push(`/jobs/${job.id}`);
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink">
                          {job.company ?? "Unknown"}
                        </p>
                        <p className="truncate text-sm text-ink-muted">
                          {job.role ?? "Role TBD"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${jobScoreClass(job.match_score)}`}
                      >
                        {job.match_score ?? "—"}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <SourceBadge source={job.source} />
                      <span className="text-xs text-ink-muted">
                        {daysInStatus(job)}d here
                      </span>
                      {col.id === "offer_closed" && (
                        <span className="rounded bg-ink/10 px-1.5 py-0.5 text-xs capitalize text-ink-muted">
                          {job.status}
                        </span>
                      )}
                    </div>

                    {job.status === "interview" && job.interview_at && (
                      <p
                        className={`mt-2 text-xs ${
                          isInterviewSoon(job.interview_at)
                            ? "font-medium text-red-700"
                            : "text-ink-muted"
                        }`}
                      >
                        📅 {formatInterviewAt(job.interview_at)}
                      </p>
                    )}

                    <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                      <select
                        disabled={busyId === job.id}
                        value={job.status}
                        onChange={(e) =>
                          patchStatus(job, e.target.value as JobStatus)
                        }
                        className="w-full rounded border border-ink/15 bg-white px-2 py-1 text-xs text-ink disabled:opacity-50"
                      >
                        {PIPELINE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.charAt(0).toUpperCase() + s.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {errors[job.id] && (
                      <p className="mt-2 text-xs text-red-700">{errors[job.id]}</p>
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
