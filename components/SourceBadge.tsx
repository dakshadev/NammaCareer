import type { JobSource } from "@/lib/types";

const LABELS: Record<JobSource, string> = {
  email: "Email",
  notion_watchlist: "Watchlist",
  search: "Search",
  manual: "Manual",
};

export function SourceBadge({ source }: { source: JobSource }) {
  return (
    <span className="inline-flex items-center rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-muted">
      {LABELS[source] ?? source}
    </span>
  );
}
