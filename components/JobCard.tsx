"use client";

import Link from "next/link";
import { ScoreMeter } from "@/components/ScoreMeter";
import { SourceBadge } from "@/components/SourceBadge";
import type { Job } from "@/lib/types";

export function jobScoreClass(score: number | null) {
  if (score == null) return "text-ink-muted";
  if (score >= 75) return "text-good";
  if (score >= 50) return "text-warn";
  return "text-bad";
}

export function scoreBarColor(score: number | null) {
  if (score == null) return "var(--rule)";
  if (score >= 75) return "var(--good)";
  if (score >= 50) return "var(--warn)";
  return "var(--bad)";
}

/** @deprecated use scoreBarColor */
export function scoreRingColor(score: number | null) {
  return scoreBarColor(score);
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

function eligibilityLabel(check: string | null) {
  if (check === "eligible") return { text: "Eligible", className: "text-good" };
  if (check === "not_eligible") return { text: "Not eligible", className: "text-bad" };
  return { text: "Unclear", className: "text-warn" };
}

/** Alias → ScoreMeter */
export function ScoreRing({
  score,
  size = 44,
}: {
  score: number | null;
  size?: number;
}) {
  return (
    <ScoreMeter
      score={score}
      size={size <= 28 ? "sm" : size >= 44 ? "lg" : "md"}
    />
  );
}

type Props = {
  job: Job;
  onApprove: (id: string) => void;
  onDecline: (id: string) => void;
  busy?: boolean;
  leaving?: boolean;
};

export function JobCard({ job, onApprove, onDecline, busy, leaving }: Props) {
  const eligibility = eligibilityLabel(job.eligibility_check);
  const reasons = Array.isArray(job.fit_reasons) ? job.fit_reasons : [];
  const flags = Array.isArray(job.flags) ? job.flags : [];
  const deadlineHot = isDeadlineSoon(job.deadline);

  return (
    <article
      className={`border border-rule bg-paper-raised p-5 ${
        leaving ? "animate-card-leave" : "animate-card-enter"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink">
            {job.company ?? "Unknown"} — {job.role ?? "Role TBD"}
          </h2>
          <div className="mt-2">
            <SourceBadge source={job.source} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ScoreMeter score={job.match_score} />
          <span className={`text-sm font-medium ${eligibility.className}`}>
            {eligibility.text}
          </span>
        </div>
      </div>

      {reasons.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm text-ink-muted">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}

      {flags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {flags.map((f) => (
            <span
              key={f}
              className="border border-rule px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-warn"
            >
              {f}
            </span>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs uppercase tracking-wide text-ink-muted">
        {job.location && <span>{job.location}</span>}
        {job.stipend_salary && <span>{job.stipend_salary}</span>}
        {job.deadline && (
          <span className={deadlineHot ? "font-medium text-bad" : undefined}>
            {job.deadline}
          </span>
        )}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onApprove(job.id)}
          className="btn-press bg-accent px-4 py-2 text-sm font-medium text-paper hover:bg-accent-hover disabled:opacity-50"
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecline(job.id)}
          className="btn-press border border-ink bg-transparent px-4 py-2 text-sm font-medium text-ink hover:border-bad hover:text-bad disabled:opacity-50"
        >
          Decline
        </button>
        <Link
          href={`/jobs/${job.id}`}
          className="px-4 py-2 text-sm font-medium text-accent underline-offset-2 hover:underline"
        >
          Details
        </Link>
      </div>
    </article>
  );
}
