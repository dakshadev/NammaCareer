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
    <div className="grid grid-cols-2 divide-x divide-y divide-rule border border-rule lg:grid-cols-4 lg:divide-y-0">
      {CARDS.map(({ key, label }) => (
        <div key={key} className="bg-paper-raised px-3.5 py-3">
          <p className="font-display text-2xl tabular-nums leading-none text-ink sm:text-[28px]">
            {stats[key]}
          </p>
          <p className="mt-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            {label}
          </p>
        </div>
      ))}
    </div>
  );
}
