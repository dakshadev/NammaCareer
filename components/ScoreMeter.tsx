import { jobScoreClass, scoreBarColor } from "@/components/JobCard";

/** Serif score number + thin horizontal meter — no rings/pills. */
export function ScoreMeter({
  score,
  size = "md",
}: {
  score: number | null;
  size?: "sm" | "md" | "lg";
}) {
  const pct = Math.max(0, Math.min(100, score ?? 0));
  const numClass =
    size === "sm"
      ? "text-sm"
      : size === "lg"
        ? "text-2xl"
        : "text-lg";
  const barW = size === "sm" ? "w-8" : size === "lg" ? "w-14" : "w-10";

  return (
    <div className="flex shrink-0 flex-col items-end gap-0.5">
      <span
        className={`font-display font-medium tabular-nums leading-none ${numClass} ${jobScoreClass(score)}`}
      >
        {score != null ? score : "—"}
      </span>
      <span className={`block h-px ${barW} bg-rule`} aria-hidden>
        <span
          className="block h-px"
          style={{
            width: `${score != null ? pct : 0}%`,
            background: scoreBarColor(score),
          }}
        />
      </span>
    </div>
  );
}
