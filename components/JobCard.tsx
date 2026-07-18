"use client";

import Link from "next/link";
import { SourceBadge } from "@/components/SourceBadge";
import type { Job } from "@/lib/types";

export function jobScoreClass(score: number | null) {
  if (score == null) return "text-ink-muted";
  if (score >= 75) return "text-good";
  if (score >= 50) return "text-warn";
  return "text-bad";
}

export function scoreRingColor(score: number | null) {
  if (score == null) return "var(--text-muted)";
  if (score >= 75) return "var(--good)";
  if (score >= 50) return "var(--warn)";
  return "var(--bad)";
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

export function ScoreRing({
  score,
  size = 44,
}: {
  score: number | null;
  size?: number;
}) {
  const value = score ?? 0;
  const vb = 40;
  const r = 16;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value)) / 100;
  const color = scoreRingColor(score);
  const textClass =
    size <= 28
      ? "text-[9px]"
      : size <= 36
        ? "text-[10px]"
        : "text-sm";

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${vb} ${vb}`} className="h-full w-full -rotate-90">
        <circle
          cx={vb / 2}
          cy={vb / 2}
          r={r}
          fill="none"
          stroke="var(--border)"
          strokeWidth="2"
        />
        <circle
          cx={vb / 2}
          cy={vb / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeDasharray={`${c * pct} ${c * (1 - pct)}`}
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-mono font-medium tabular-nums ${textClass} ${jobScoreClass(score)}`}
      >
        {score != null ? score : "—"}
      </span>
    </div>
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
      className={`rounded-card border border-border bg-surface p-5 ${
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
          <ScoreRing score={job.match_score} />
          <span className={`text-sm font-medium ${eligibility.className}`}>
            {eligibility.text}
          </span>
        </div>
      </div>

      {reasons.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm text-ink-muted">
          {reasons.map((r) => (
            <li key={r}>
              <span className="mr-1.5 text-accent">▸</span>
              {r}
            </li>
          ))}
        </ul>
      )}

      {flags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {flags.map((f) => (
            <span
              key={f}
              className="rounded-control border border-border bg-surface-2 px-2 py-0.5 text-xs text-warn"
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
            {deadlineHot ? "⏰ " : ""}
            {job.deadline}
          </span>
        )}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onApprove(job.id)}
          className="btn-press rounded-control bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:opacity-50"
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecline(job.id)}
          className="btn-press rounded-control border border-border bg-transparent px-4 py-2 text-sm font-medium text-ink hover:border-bad hover:text-bad disabled:opacity-50"
        >
          Decline
        </button>
        <Link
          href={`/jobs/${job.id}`}
          className="rounded-control px-4 py-2 text-sm font-medium text-accent hover:text-accent-hover"
        >
          Details →
        </Link>
      </div>
    </article>
  );
}
