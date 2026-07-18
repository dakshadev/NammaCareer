import type { JobSource } from "@/lib/types";

const LABELS: Record<JobSource, string> = {
  email: "EMAIL",
  notion_watchlist: "WATCHLIST",
  search: "SEARCH",
  manual: "MANUAL",
  hunter_ats: "HUNTER·ATS",
  hunter_web: "HUNTER·WEB",
  hunter_search: "HUNTER",
};

export function SourceBadge({ source }: { source: JobSource }) {
  const label = LABELS[source] ?? source.toUpperCase();
  return (
    <span className="inline-flex items-center border border-rule px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
      {label}
    </span>
  );
}
