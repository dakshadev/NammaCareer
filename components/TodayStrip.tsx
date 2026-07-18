"use client";

import Link from "next/link";
import {
  formatRelativeDays,
  formatRelativeTime,
  type TodayData,
} from "@/lib/today-types";

type Props = {
  data: TodayData;
};

export function TodayStrip({ data }: Props) {
  const segments: { key: string; href: string; label: string }[] = [];

  if (data.nextInterview) {
    segments.push({
      key: "interview",
      href: "/pipeline#interview",
      label: `📅 next interview: ${data.nextInterview.company ?? "Unknown"} in ${formatRelativeDays(data.nextInterview.interview_at)}`,
    });
  }

  if (data.deadlinesSoon > 0) {
    segments.push({
      key: "deadlines",
      href: "/review?sort=deadline",
      label: `⏰ ${data.deadlinesSoon} deadline${data.deadlinesSoon === 1 ? "" : "s"} ≤3d`,
    });
  }

  if (data.toReview > 0) {
    segments.push({
      key: "review",
      href: "/review",
      label: `📥 ${data.toReview} to review`,
    });
  }

  if (data.lastHunt) {
    segments.push({
      key: "hunt",
      href: "/sources",
      label: `🕵 last hunt: ${data.lastHunt.target} → ${data.lastHunt.jobs_found} found ${formatRelativeTime(data.lastHunt.started_at)}`,
    });
  }

  if (segments.length === 0) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-1 gap-y-1 overflow-x-auto rounded-control border border-border bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
      {segments.map((seg, i) => (
        <span key={seg.key} className="flex items-center gap-1">
          {i > 0 && (
            <span className="mx-1 text-border" aria-hidden>
              ·
            </span>
          )}
          <Link
            href={seg.href}
            className="whitespace-nowrap text-ink-muted transition-colors hover:text-accent"
          >
            {seg.label}
          </Link>
        </span>
      ))}
    </div>
  );
}
