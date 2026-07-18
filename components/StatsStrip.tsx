export type PipelineStats = {
  approved: number;
  applied: number;
  interview: number;
  appliedThisWeek: number;
};

const CARDS: { key: keyof PipelineStats; label: string }[] = [
  { key: "approved", label: "Approved" },
  { key: "applied", label: "Applied" },
  { key: "interview", label: "In interview" },
  { key: "appliedThisWeek", label: "Applied this week" },
];

export function StatsStrip({ stats }: { stats: PipelineStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {CARDS.map(({ key, label }) => (
        <div
          key={key}
          className="rounded-card border border-border bg-surface px-5 py-4"
        >
          <p className="font-display text-[28px] tabular-nums leading-none text-ink sm:text-[32px]">
            {stats[key]}
          </p>
          <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            {label}
          </p>
        </div>
      ))}
    </div>
  );
}
