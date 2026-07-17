import { NotionAPI } from "notion-client";
import { randomUUID } from "crypto";
import { getSupabase } from "@/lib/supabase";

const PAGE_ID = "303101b874824f4c91fae9fc8ce6d450";
const WEEKLY_UPDATES_TITLE = "Weekly Funding Updates";

export function isNotionConfigured(): boolean {
  return true;
}

export type NotionCompany = {
  notion_page_id: string;
  company: string;
  funded_date: string | null;
  funding_round: string | null;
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

export async function fetchFundedCompanies(): Promise<NotionCompany[]> {
  const api = new NotionAPI();
  const updatesPageId = await findWeeklyUpdatesPageId(api);
  const updatesRaw = await api.getPageRaw(updatesPageId);
  const updatesBlock = getBlockValue(updatesRaw.recordMap.block[updatesPageId]);
  const weekPageIds = [...((updatesBlock?.content as string[]) ?? [])].reverse();

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 45);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const companies: NotionCompany[] = [];
  const seen = new Set<string>();
  let stop = false;

  for (const weekId of weekPageIds) {
    if (stop) break;

    const weekRecordMap = await api.getPage(weekId, {
      fetchCollections: true,
      collectionReducerLimit: 9999,
    });

    const collectionId = Object.keys(weekRecordMap.collection ?? {})[0];
    if (!collectionId) continue;

    const schema = getCollectionSchema(weekRecordMap, collectionId);
    const rowIds = collectCollectionRows(weekRecordMap, collectionId);
    let weekHasRecent = false;

    for (const rowId of rowIds) {
      if (seen.has(rowId)) continue;
      const block = getBlockValue(weekRecordMap.block[rowId]);
      if (!block) continue;
      const company = rowToCompany(rowId, block, schema);
      if (!company) continue;
      seen.add(rowId);
      companies.push(company);
      if (company.funded_date && company.funded_date >= cutoffStr) {
        weekHasRecent = true;
      }
    }

    if (!weekHasRecent && rowIds.length > 0) stop = true;
  }

  return companies;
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
