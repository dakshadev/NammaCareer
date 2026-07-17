import { NotionAPI } from "notion-client";
import { randomUUID } from "crypto";
import { getSupabase } from "@/lib/supabase";

const PAGE_ID = "303101b874824f4c91fae9fc8ce6d450";
const WEEKLY_UPDATES_TITLE = "Weekly Funding Updates";
const MAX_WEEKLY_PAGES = 8;

export function isNotionConfigured(): boolean {
  return true;
}

export type NotionCompany = {
  notion_page_id: string;
  company: string;
  funded_date: string | null;
  funding_round: string | null;
};

export type FetchFundedResult = {
  companies: NotionCompany[];
  pages_fetched: number;
  pages_failed: number;
};

type SchemaProp = { name: string; type: string };
type RecordMap = Awaited<ReturnType<NotionAPI["getPage"]>>;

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

/** Sort key from weekly page titles like "W2 Q2 2027" or "W1 Q4 FY24". */
export function parseWeekTitleSortKey(title: string): number {
  const m = title.match(/W(\d+)\s+Q(\d+)\s+(?:FY)?(\d{2,4})/i);
  if (!m) return 0;
  let year = parseInt(m[3], 10);
  if (year < 100) year += 2000;
  const quarter = parseInt(m[2], 10);
  const week = parseInt(m[1], 10);
  return year * 1000 + quarter * 100 + week;
}

function fuzzyPick(schema: Record<string, SchemaProp>, patterns: RegExp[]): string | null {
  for (const [id, prop] of Object.entries(schema)) {
    const name = prop.name.toLowerCase();
    if (patterns.some((p) => p.test(name))) return id;
  }
  return null;
}

function getCollectionSchema(recordMap: RecordMap, collectionId: string): Record<string, SchemaProp> {
  const collection = recordMap.collection?.[collectionId];
  const raw = collection?.value as {
    value?: { schema?: Record<string, SchemaProp> };
    schema?: Record<string, SchemaProp>;
  };
  return (raw?.value?.schema ?? raw?.schema ?? {}) as Record<string, SchemaProp>;
}

function collectCollectionRows(recordMap: RecordMap, collectionId: string): string[] {
  return Object.keys(recordMap.block ?? {}).filter((id) => {
    const b = getBlockValue(recordMap.block[id]);
    return b?.parent_table === "collection" && b?.parent_id === collectionId;
  });
}

function mapSchemaProps(schema: Record<string, SchemaProp>) {
  return {
    companyProp: fuzzyPick(schema, [/^company$/, /^startup$/, /^name$/, /company/, /startup/, /^title$/]),
    dateProp: fuzzyPick(schema, [/funded/, /announced/, /^date$/, /funding date/]),
    roundProp: fuzzyPick(schema, [/round/, /stage/, /series/]),
  };
}

function rowToCompany(
  rowId: string,
  block: Record<string, unknown>,
  schema: Record<string, SchemaProp>
): NotionCompany | null {
  const props = (block.properties ?? {}) as Record<string, unknown>;
  const { companyProp, dateProp, roundProp } = mapSchemaProps(schema);

  const company =
    (companyProp ? textFromNotionProperty(props[companyProp]) : null) ??
    textFromNotionProperty(props.title);
  if (!company) return null;

  const created = block.created_time
    ? new Date(block.created_time as number).toISOString().slice(0, 10)
    : null;

  return {
    notion_page_id: rowId,
    company,
    funded_date: (dateProp ? dateFromNotionProperty(props[dateProp]) : null) ?? created,
    funding_round: roundProp ? textFromNotionProperty(props[roundProp]) : null,
  };
}

async function findWeeklyUpdatesPageId(api: NotionAPI): Promise<string> {
  const raw = await api.getPageRaw(PAGE_ID);
  for (const block of Object.values(raw.recordMap.block ?? {})) {
    const val = getBlockValue(block);
    const title = textFromNotionProperty(
      val?.properties ? (val.properties as Record<string, unknown>).title : null
    );
    if (title === WEEKLY_UPDATES_TITLE && typeof val?.id === "string") return val.id;
  }
  throw new Error("Weekly Funding Updates page not found");
}

type WeekPageRef = { id: string; title: string; sortKey: number; position: number };

export async function listWeeklyPages(api: NotionAPI): Promise<WeekPageRef[]> {
  const updatesPageId = await findWeeklyUpdatesPageId(api);
  const updatesRaw = await api.getPageRaw(updatesPageId);
  const updatesBlock = getBlockValue(updatesRaw.recordMap.block[updatesPageId]);
  const weekPageIds = (updatesBlock?.content as string[]) ?? [];

  const weeks: WeekPageRef[] = weekPageIds.map((weekId, position) => {
    const block = getBlockValue(updatesRaw.recordMap.block[weekId]);
    const title =
      textFromNotionProperty(
        block?.properties ? (block.properties as Record<string, unknown>).title : null
      ) ?? weekId;
    return {
      id: weekId,
      title,
      sortKey: parseWeekTitleSortKey(title),
      position,
    };
  });

  // Content array is chronological (oldest first); higher position = newer week.
  return weeks.sort((a, b) => b.position - a.position || b.sortKey - a.sortKey);
}

const PARALLEL_BATCH_SIZE = 4;
const PAGE_FETCH_TIMEOUT_MS = 20_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    ),
  ]);
}

async function fetchWeekPageCompanies(api: NotionAPI, weekId: string): Promise<NotionCompany[]> {
  const weekRecordMap = await withTimeout(
    api.getPage(weekId, {
      fetchCollections: true,
      collectionReducerLimit: 9999,
    }),
    PAGE_FETCH_TIMEOUT_MS,
    `week ${weekId}`
  );

  const collectionId = Object.keys(weekRecordMap.collection ?? {})[0];
  if (!collectionId) return [];

  const schema = getCollectionSchema(weekRecordMap, collectionId);
  const rowIds = collectCollectionRows(weekRecordMap, collectionId);
  const companies: NotionCompany[] = [];

  for (const rowId of rowIds) {
    const block = getBlockValue(weekRecordMap.block[rowId]);
    if (!block) continue;
    const company = rowToCompany(rowId, block, schema);
    if (company) companies.push(company);
  }

  return companies;
}

export async function fetchFundedCompanies(): Promise<FetchFundedResult> {
  const api = new NotionAPI();
  const newestWeeks = (await listWeeklyPages(api)).slice(0, MAX_WEEKLY_PAGES);

  const settled: PromiseSettledResult<NotionCompany[]>[] = [];
  for (let i = 0; i < newestWeeks.length; i += PARALLEL_BATCH_SIZE) {
    const batch = newestWeeks.slice(i, i + PARALLEL_BATCH_SIZE);
    const batchResults = await Promise.allSettled(
      batch.map((week) => fetchWeekPageCompanies(api, week.id))
    );
    settled.push(...batchResults);
  }

  const companies: NotionCompany[] = [];
  const seen = new Set<string>();
  let pages_failed = 0;

  for (let i = 0; i < settled.length; i++) {
    const result = settled[i];
    const week = newestWeeks[i];
    if (result.status === "rejected") {
      pages_failed++;
      console.warn(
        "Notion week page fetch failed",
        { weekId: week.id, title: week.title },
        result.reason
      );
      continue;
    }
    for (const company of result.value) {
      if (seen.has(company.notion_page_id)) continue;
      seen.add(company.notion_page_id);
      companies.push(company);
    }
  }

  return {
    companies,
    pages_fetched: newestWeeks.length - pages_failed,
    pages_failed,
  };
}

export async function addManualWatchlistCompany(input: {
  company: string;
  funded_date?: string | null;
}): Promise<{ notion_page_id: string }> {
  const supabase = getSupabase();
  const notion_page_id = `manual-${randomUUID()}`;
  const { error } = await supabase.from("watchlist_companies").insert({
    notion_page_id,
    company: input.company.trim(),
    funded_date: input.funded_date ?? null,
    funding_round: null,
  });
  if (error) throw error;
  return { notion_page_id };
}
