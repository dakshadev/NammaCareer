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
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {CARDS.map(({ key, label }) => (
        <div
          key={key}
          className="rounded-lg border border-ink/10 bg-white/70 px-5 py-4 shadow-sm backdrop-blur-sm"
        >
          <p className="font-display text-3xl text-ink">{stats[key]}</p>
          <p className="mt-1 text-sm text-ink-muted">{label}</p>
        </div>
      ))}
    </div>
  );
}
