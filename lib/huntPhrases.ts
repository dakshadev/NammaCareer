export type HuntStepLike = {
  action: string;
  detail: string;
};

function boardFromAts(detail: string): string | null {
  const m = detail.match(/^(greenhouse|lever|ashby)/i);
  return m ? m[1] : null;
}

function countFromHit(detail: string): number | null {
  const m = detail.match(/HIT\s+(\d+)/i) ?? detail.match(/→\s*(\d+)\s+postings/i);
  if (m) return Number(m[1]);
  const n = detail.match(/^(\d+)\s+jobs/);
  return n ? Number(n[1]) : null;
}

/** Map a single hunt step to a human narration line. */
export function phraseForStep(
  step: HuntStepLike,
  ctx?: { target?: string; jobsFound?: number; jobsInserted?: number }
): string {
  const target = ctx?.target?.trim() || "this company";
  const { action, detail } = step;
  const d = detail || "";

  switch (action) {
    case "start":
      return `Starting hunt for ${target}…`;
    case "ats_probe": {
      const board = boardFromAts(d);
      const hit = /HIT/i.test(d);
      const n = countFromHit(d);
      if (hit && board && n != null) {
        const nice =
          board === "lever"
            ? "Lever"
            : board === "greenhouse"
              ? "Greenhouse"
              : "Ashby";
        return `Found their ${nice} board — reading ${n} openings…`;
      }
      if (board) {
        return `Probing ${target}'s job boards…`;
      }
      return `Probing ${target}'s job boards…`;
    }
    case "search":
      if (/skipped/i.test(d)) return `Search skipped — ${d.replace(/^skipped:\s*/i, "")}`;
      return `Searching the web for ${target} openings…`;
    case "pick":
      return `Picking the most likely careers pages…`;
    case "fetch":
      if (/failed/i.test(d)) return `Couldn't reach a careers page — trying another…`;
      return `Reading careers pages…`;
    case "extract": {
      const n = countFromHit(d) ?? (d.match(/^(\d+)/) ? Number(d.match(/^(\d+)/)![1]) : null);
      if (n === 0) return `No open roles found on this page…`;
      if (n != null) return `Screening ${n} roles against your profile…`;
      return `Extracting roles from the page…`;
    }
    case "skip":
      return `Skipping a blocklisted board…`;
    case "escalate":
      return `No ATS board found — widening the search…`;
    case "cap":
      return `Wrapping up within time budget…`;
    case "error":
      return `Hit a snag — ${d.slice(0, 80)}`;
    case "screen":
      return d || `Screening roles against your profile…`;
    default:
      return d ? `${action}: ${d}` : `Working on ${target}…`;
  }
}

/** Latest human line from a step list (live hunt narration). */
export function phraseFromSteps(
  steps: HuntStepLike[],
  ctx?: {
    target?: string;
    jobsFound?: number;
    jobsInserted?: number;
    finished?: boolean;
    status?: string;
  }
): string {
  if (ctx?.finished) {
    const found = ctx.jobsFound ?? 0;
    const inserted = ctx.jobsInserted ?? 0;
    if (found === 0 && inserted === 0) {
      return "No open roles found right now";
    }
    const n = inserted || found;
    return `Done — ${n} ${n === 1 ? "match" : "matches"} sent to Review`;
  }

  if (!steps.length) return "Starting…";

  const last = steps[steps.length - 1];
  return phraseForStep(last, ctx);
}
