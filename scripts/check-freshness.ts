/**
 * Check freshness of the newest weekly Notion funding page.
 * Usage: npx tsx scripts/check-freshness.ts
 */
import { NotionAPI } from "notion-client";
import {
  listWeeklyPages,
  parseWeekTitleSortKey,
} from "../lib/notion";

const ACTIVE_WINDOW_DAYS = 45;

function getBlockValue(block: unknown): Record<string, unknown> | null {
  if (!block || typeof block !== "object") return null;
  const outer = block as { value?: { value?: Record<string, unknown> } & Record<string, unknown> };
  if (!outer.value) return null;
  const v = outer.value;
  return (v.value ?? v) as Record<string, unknown>;
}

function dateFromNotionProperty(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const row of value) {
    if (!Array.isArray(row) || row[0] !== "‣" || !Array.isArray(row[1])) continue;
    for (const inner of row[1]) {
      if (
        Array.isArray(inner) &&
        inner[0] === "d" &&
        inner[1] &&
        typeof inner[1] === "object" &&
        "start_date" in (inner[1] as object)
      ) {
        const start = (inner[1] as { start_date?: string }).start_date;
        if (start) return start.slice(0, 10);
      }
    }
  }
  return null;
}

function fuzzyPick(
  schema: Record<string, { name: string; type: string }>,
  patterns: RegExp[]
): string | null {
  for (const [id, prop] of Object.entries(schema)) {
    if (patterns.some((p) => p.test(prop.name.toLowerCase()))) return id;
  }
  return null;
}

async function main() {
  const api = new NotionAPI();
  const weeks = await listWeeklyPages(api);
  if (!weeks.length) {
    console.error("No weekly pages found");
    process.exit(1);
  }

  const newest = weeks[0];
  const recordMap = await api.getPage(newest.id, {
    fetchCollections: true,
    collectionReducerLimit: 9999,
  });

  const collectionId = Object.keys(recordMap.collection ?? {})[0];
  if (!collectionId) {
    console.error("No collection on newest week page");
    process.exit(1);
  }

  const collection = recordMap.collection?.[collectionId];
  const raw = collection?.value as {
    value?: { schema?: Record<string, { name: string; type: string }> };
    schema?: Record<string, { name: string; type: string }>;
  };
  const schema = (raw?.value?.schema ?? raw?.schema ?? {}) as Record<
    string,
    { name: string; type: string }
  >;
  const dateProp = fuzzyPick(schema, [/funded/, /announced/, /^date$/, /funding date/]);

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - ACTIVE_WINDOW_DAYS);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const rowIds = Object.keys(recordMap.block ?? {}).filter((id) => {
    const b = getBlockValue(recordMap.block[id]);
    return b?.parent_table === "collection" && b?.parent_id === collectionId;
  });

  let maxFundedDate: string | null = null;
  let activeCount = 0;

  for (const rowId of rowIds) {
    const block = getBlockValue(recordMap.block[rowId]);
    if (!block) continue;
    const props = (block.properties ?? {}) as Record<string, unknown>;
    const funded =
      (dateProp ? dateFromNotionProperty(props[dateProp]) : null) ??
      (block.created_time
        ? new Date(block.created_time as number).toISOString().slice(0, 10)
        : null);
    if (!funded) continue;
    if (!maxFundedDate || funded > maxFundedDate) maxFundedDate = funded;
    if (funded >= cutoffStr) activeCount++;
  }

  console.log("=== Notion funding data freshness ===");
  console.log("newest_week_title:", newest.title);
  console.log("newest_week_sort_key:", newest.sortKey || parseWeekTitleSortKey(newest.title));
  console.log("total_rows_on_page:", rowIds.length);
  console.log("max_funded_date:", maxFundedDate);
  console.log(`rows_within_${ACTIVE_WINDOW_DAYS}_days:`, activeCount);
  console.log("cutoff_date:", cutoffStr);
  console.log("");

  if (activeCount > 0) {
    console.log(
      "VERDICT: FRESH — watchlist sync will have active companies from Notion data."
    );
  } else {
    console.log(
      "VERDICT: DATABASE IS STALE — active will be 0 from Notion; use the manual company add on Sources as the demo path."
    );
    if (maxFundedDate) {
      console.log(`(newest funding date found: ${maxFundedDate})`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
