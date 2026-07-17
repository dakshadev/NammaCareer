"use client";

import Link from "next/link";
import { SourceBadge } from "@/components/SourceBadge";
import type { Job } from "@/lib/types";

export function jobScoreClass(score: number | null) {
  if (score == null) return "bg-ink/10 text-ink-muted";
  if (score >= 75) return "bg-emerald-100 text-emerald-800";
  if (score >= 50) return "bg-amber-100 text-amber-800";
  return "bg-ink/10 text-ink-muted";
}

export function isDeadlineSoon(deadline: string | null) {
  if (!deadline) return false;
  const d = Date.parse(deadline);
  if (Number.isNaN(d)) {
    return /within\s*[123]\s*day|in\s*[123]\s*day|tomorrow/i.test(deadline);
  }
  const days = (d - Date.now()) / (1000 * 60 * 60 * 24);
  return days >= 0 && days <= 3;
}

function scoreClass(score: number | null) {
  return jobScoreClass(score);
}

function eligibilityLabel(check: string | null) {
  if (check === "eligible") return { text: "Eligible", className: "text-emerald-700" };
  if (check === "not_eligible") return { text: "Not eligible", className: "text-red-700" };
  return { text: "Unclear", className: "text-ink-muted" };
}

function isDeadlineSoonLocal(deadline: string | null) {
  return isDeadlineSoon(deadline);
}

type Props = {
  job: Job;
  onApprove: (id: string) => void;
  onDecline: (id: string) => void;
  busy?: boolean;
};

export function JobCard({ job, onApprove, onDecline, busy }: Props) {
  const eligibility = eligibilityLabel(job.eligibility_check);
  const reasons = Array.isArray(job.fit_reasons) ? job.fit_reasons : [];
  const flags = Array.isArray(job.flags) ? job.flags : [];
  const deadlineHot = isDeadlineSoonLocal(job.deadline);

  return (
    <article className="rounded-lg border border-ink/10 bg-white/70 p-5 shadow-sm backdrop-blur-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink">
            {job.company ?? "Unknown"} — {job.role ?? "Role TBD"}
          </h2>
          <div className="mt-2">
            <SourceBadge source={job.source} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-sm font-medium ${scoreClass(job.match_score)}`}
          >
            {job.match_score != null ? `${job.match_score}` : "—"}
          </span>
          <span className={`text-sm font-medium ${eligibility.className}`}>
            {eligibility.text}
          </span>
        </div>
      </div>

      {reasons.length > 0 && (
        <ul className="mt-4 list-inside list-disc space-y-1 text-sm text-ink-muted">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}

      {flags.length > 0 && (
        <div className="mt-3 space-y-1 text-sm text-amber-800">
          {flags.map((f) => (
            <p key={f}>{f}</p>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
        {job.location && <span>{job.location}</span>}
        {job.stipend_salary && <span>{job.stipend_salary}</span>}
        {job.deadline && (
          <span className={deadlineHot ? "font-medium text-red-700" : undefined}>
            Deadline: {job.deadline}
          </span>
        )}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onApprove(job.id)}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecline(job.id)}
          className="rounded-md border border-ink/20 bg-white px-4 py-2 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-50"
        >
          Decline
        </button>
        <Link
          href={`/jobs/${job.id}`}
          className="rounded-md px-4 py-2 text-sm font-medium text-accent hover:underline"
        >
          Details →
        </Link>
      </div>
    </article>
  );
}
