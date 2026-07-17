/**
 * Probe public Notion funding database via unofficial API.
 * Usage: npx tsx scripts/probe-notion.ts
 */
import { NotionAPI } from "notion-client";

const PAGE_ID = "303101b874824f4c91fae9fc8ce6d450";
const WEEKLY_UPDATES_TITLE = "Weekly Funding Updates";

type SchemaProp = { name: string; type: string };

function getBlockValue(block: unknown): Record<string, unknown> | null {
  if (!block || typeof block !== "object") return null;
  const outer = block as { value?: { value?: Record<string, unknown> } & Record<string, unknown> };
  if (!outer.value) return null;
  const v = outer.value;
  return (v.value ?? v) as Record<string, unknown>;
}

function textFromNotionProperty(value: unknown): string | null {
  if (!Array.isArray(value) || !value.length) return null;
  const row = value[0];
  if (!Array.isArray(row) || typeof row[0] !== "string") return null;
  if (row[0] === "‣") return null;
  return row[0].trim() || null;
}

function flattenText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      if (typeof item === "string") parts.push(item);
      else if (Array.isArray(item)) {
        const t = flattenText(item);
        if (t) parts.push(t);
      } else if (item && typeof item === "object") {
        const o = item as Record<string, unknown>;
        if (typeof o.plain_text === "string") parts.push(o.plain_text);
        if (typeof o.start_date === "string") return o.start_date;
        if (typeof o.start === "string") return o.start;
      }
    }
    return parts.join("").trim() || null;
  }
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.plain_text === "string") return o.plain_text;
    if (typeof o.start_date === "string") return o.start_date;
    if (typeof o.start === "string") return o.start;
  }
  return null;
}

function normalizeDate(value: unknown): string | null {
  const text = flattenText(value);
  if (!text) return null;
  const m = text.match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

function fuzzyPick(
  schema: Record<string, SchemaProp>,
  patterns: RegExp[]
): string | null {
  for (const [id, prop] of Object.entries(schema)) {
    const name = prop.name.toLowerCase();
    if (patterns.some((p) => p.test(name))) return id;
  }
  return null;
}

function getCollectionSchema(
  recordMap: Awaited<ReturnType<NotionAPI["getPage"]>>,
  collectionId: string
): Record<string, SchemaProp> {
  const collection = recordMap.collection?.[collectionId];
  const raw = collection?.value as { value?: { schema?: Record<string, SchemaProp> }; schema?: Record<string, SchemaProp> };
  return (raw?.value?.schema ?? raw?.schema ?? {}) as Record<string, SchemaProp>;
}

function collectCollectionRows(
  recordMap: Awaited<ReturnType<NotionAPI["getPage"]>>,
  collectionId: string
): string[] {
  return Object.keys(recordMap.block ?? {}).filter((id) => {
    const b = getBlockValue(recordMap.block[id]);
    return b?.parent_table === "collection" && b?.parent_id === collectionId;
  });
}

async function findWeeklyUpdatesPageId(
  api: NotionAPI,
  mainRecordMap: Awaited<ReturnType<NotionAPI["getPage"]>>
): Promise<string | null> {
  const mainBlock =
    getBlockValue(mainRecordMap.block[PAGE_ID]) ??
    getBlockValue(mainRecordMap.block[Object.keys(mainRecordMap.block)[0]]);
  const content = (mainBlock?.content as string[]) ?? [];

  for (const childId of content) {
    const child = getBlockValue(mainRecordMap.block[childId]);
    const title = flattenText(child?.properties ? (child.properties as Record<string, unknown>).title : null);
    if (title === WEEKLY_UPDATES_TITLE) return childId;
  }

  const raw = await api.getPageRaw(PAGE_ID);
  const updatesBlock = Object.values(raw.recordMap.block ?? {}).find((b) => {
    const val = getBlockValue(b);
    const title = flattenText(
      val?.properties ? (val.properties as Record<string, unknown>).title : null
    );
    return title === WEEKLY_UPDATES_TITLE;
  });
  return (getBlockValue(updatesBlock)?.id as string) ?? null;
}

async function main() {
  const api = new NotionAPI();
  const mainRecordMap = await api.getPage(PAGE_ID, {
    fetchCollections: false,
    fetchMissingBlocks: true,
  });

  const updatesPageId = await findWeeklyUpdatesPageId(api, mainRecordMap);
  if (!updatesPageId) {
    console.error("Could not find Weekly Funding Updates child page");
    process.exit(1);
  }

  const updatesRaw = await api.getPageRaw(updatesPageId);
  const updatesBlock = getBlockValue(updatesRaw.recordMap.block[updatesPageId]);
  const weekPageIds = (updatesBlock?.content as string[]) ?? [];

  console.log("=== Notion public page probe ===");
  console.log("page_id:", PAGE_ID);
  console.log("weekly_updates_page_id:", updatesPageId);
  console.log("week_pages:", weekPageIds.length);

  const probeWeekId = weekPageIds[0];
  const weekRecordMap = await api.getPage(probeWeekId, {
    fetchCollections: true,
    collectionReducerLimit: 9999,
  });

  const collectionId = Object.keys(weekRecordMap.collection ?? {})[0];
  if (!collectionId) {
    console.error("No collection on first week page");
    process.exit(1);
  }

  const viewIds = Object.keys(weekRecordMap.collection_view ?? {});
  const viewId = viewIds[0];
  const schema = getCollectionSchema(weekRecordMap, collectionId);
  const weekTitle = flattenText(
    getBlockValue(weekRecordMap.block[probeWeekId])?.properties
      ? (getBlockValue(weekRecordMap.block[probeWeekId])!.properties as Record<string, unknown>).title
      : null
  );

  console.log("probe_week:", weekTitle);
  console.log("collection_id:", collectionId);
  console.log("view_ids:", viewIds);

  console.log("\n=== Schema (property id → name → type) ===");
  for (const [id, prop] of Object.entries(schema)) {
    console.log(`${id} → ${prop.name} → ${prop.type}`);
  }

  const rows = collectCollectionRows(weekRecordMap, collectionId);
  console.log("\nprobe_week_row_count:", rows.length);

  let totalRows = 0;
  for (const weekId of weekPageIds.slice(0, 3)) {
    const rm = await api.getPage(weekId, {
      fetchCollections: true,
      collectionReducerLimit: 9999,
    });
    const cid = Object.keys(rm.collection ?? {})[0];
    if (cid) totalRows += collectCollectionRows(rm, cid).length;
  }
  console.log("sample_total_rows_first_3_weeks:", totalRows);
  console.log("(full sync walks all", weekPageIds.length, "week pages)");

  const companyProp = fuzzyPick(schema, [
    /^company$/,
    /^startup$/,
    /^name$/,
    /company/,
    /startup/,
    /^title$/,
  ]);
  const dateProp = fuzzyPick(schema, [
    /funded/,
    /announced/,
    /^date$/,
    /funding date/,
  ]);
  const roundProp = fuzzyPick(schema, [/round/, /stage/, /series/]);

  console.log("\n=== Mapping guess ===");
  console.log("company_prop:", companyProp, companyProp ? schema[companyProp] : null);
  console.log("date_prop:", dateProp, dateProp ? schema[dateProp] : null);
  console.log("round_prop:", roundProp, roundProp ? schema[roundProp] : null);

  console.log("\n=== First 5 rows (from probe week) ===");
  for (const rowId of rows.slice(0, 5)) {
    const block = getBlockValue(weekRecordMap.block[rowId]);
    const props = (block?.properties ?? {}) as Record<string, unknown>;
    const created = block?.created_time
      ? new Date(block.created_time as number).toISOString().slice(0, 10)
      : null;

    const raw: Record<string, unknown> = {};
    for (const [pid, val] of Object.entries(props)) {
      const pname = schema[pid]?.name ?? pid;
      raw[pname] = val;
    }

    const company = companyProp
      ? textFromNotionProperty(props[companyProp])
      : textFromNotionProperty(props.title);
    const funded_date =
      (dateProp ? normalizeDate(props[dateProp]) : null) ?? created;
    const funding_round = roundProp ? flattenText(props[roundProp]) : null;

    console.log(
      JSON.stringify(
        { rowId, raw, normalized: { company, funded_date, funding_round } },
        null,
        2
      )
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
