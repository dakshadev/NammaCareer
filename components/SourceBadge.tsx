import type { JobSource } from "@/lib/types";

const LABELS: Record<JobSource, { label: string; icon: string }> = {
  email: { label: "Email", icon: "📧" },
  notion_watchlist: { label: "Watchlist", icon: "🚀" },
  search: { label: "Search", icon: "🔍" },
  manual: { label: "Manual", icon: "✍️" },
};

export function SourceBadge({ source }: { source: JobSource }) {
  const meta = LABELS[source] ?? { label: source, icon: "•" };
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-muted">
      <span aria-hidden>{meta.icon}</span>
      {meta.label}
    </span>
  );
}
