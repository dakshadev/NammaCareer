"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { isDeadlineSoon } from "@/components/JobCard";
import type { Job } from "@/lib/types";

export type UpNextItem = {
  id: string;
  dateLabel: string;
  sortAt: number;
  company: string | null;
  kind: "interview" | "deadline";
  urgent: boolean;
};

function parseDeadlineSort(deadline: string | null): number | null {
  if (!deadline) return null;
  const d = Date.parse(deadline);
  if (!Number.isNaN(d)) return d;
  // fuzzy: treat "in N days" / tomorrow as approximate
  const m = deadline.match(/within\s*(\d+)\s*day|in\s*(\d+)\s*day/i);
  if (m) {
    const n = Number(m[1] ?? m[2]);
    return Date.now() + n * 24 * 60 * 60 * 1000;
  }
  if (/tomorrow/i.test(deadline)) return Date.now() + 24 * 60 * 60 * 1000;
  return null;
}

function formatUpNextDate(ms: number, kind: "interview" | "deadline") {
  const d = new Date(ms);
  if (kind === "interview") {
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function isInterviewUrgent(iso: string) {
  const ms = Date.parse(iso) - Date.now();
  return ms >= 0 && ms <= 48 * 60 * 60 * 1000;
}

export function buildUpNextItems(jobs: Job[]): UpNextItem[] {
  const items: UpNextItem[] = [];

  for (const job of jobs) {
    if (job.interview_at && Date.parse(job.interview_at) >= Date.now() - 3600000) {
      const sortAt = Date.parse(job.interview_at);
      items.push({
        id: job.id,
        dateLabel: formatUpNextDate(sortAt, "interview"),
        sortAt,
        company: job.company,
        kind: "interview",
        urgent: isInterviewUrgent(job.interview_at),
      });
    }

    if (job.status === "approved" && job.deadline && isDeadlineSoon(job.deadline)) {
      const sortAt = parseDeadlineSort(job.deadline) ?? Date.now();
      items.push({
        id: job.id,
        dateLabel: job.deadline,
        sortAt,
        company: job.company,
        kind: "deadline",
        urgent: true,
      });
    }
  }

  return items.sort((a, b) => a.sortAt - b.sortAt);
}

type Props = {
  jobs: Job[];
};

export function UpNextRail({ jobs }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const items = useMemo(() => buildUpNextItems(jobs), [jobs]);

  if (!open) {
    return (
      <aside className="hidden w-10 shrink-0 flex-col lg:flex">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-control border border-border bg-surface px-2 py-3 font-mono text-[10px] uppercase tracking-wider text-ink-muted hover:text-accent"
          title="Show Up next"
        >
          ›
        </button>
      </aside>
    );
  }

  return (
    <aside className="hidden h-full w-[300px] shrink-0 flex-col overflow-hidden lg:flex">
      <div className="flex h-full min-h-0 flex-col border border-rule bg-surface">
        <header className="flex items-center justify-between border-b border-rule px-3 py-2">
          <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink">
            Up next
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="font-mono text-xs text-ink-muted hover:text-accent"
            title="Collapse"
          >
            ‹
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center font-mono text-xs text-ink-muted">
              Nothing urgent
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={`${item.kind}-${item.id}-${item.sortAt}`}>
                  <button
                    type="button"
                    onClick={() => router.push(`/jobs/${item.id}`)}
                    className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-surface-2"
                  >
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        item.urgent ? "font-medium text-bad" : "text-ink-muted"
                      }`}
                    >
                      {item.dateLabel}
                    </span>
                    <span className="truncate text-sm text-ink">
                      {item.company ?? "Unknown"}
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      {item.kind === "interview" ? "Interview" : "Apply by"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
