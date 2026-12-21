import rawKnowledge from "../public/assets/knowledge.json";

export interface PublicSource {
  id: string;
  label: string;
  url: string;
  kind: string;
  manualReview: boolean;
}

export interface PublicRecord {
  id: string;
  title: string;
  summary: string;
  keywords: string[];
  sourceIds: string[];
  contentStatus: "published" | "pending-owner-confirmation";
  visible: boolean;
}

interface KnowledgeData {
  sources: PublicSource[];
  records: PublicRecord[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertUniqueIds(values: Array<{ id: string }>, kind: string): void {
  const ids = new Set<string>();
  for (const value of values) {
    if (!value.id.trim() || ids.has(value.id)) throw new Error(`Invalid or duplicate ${kind} ID`);
    ids.add(value.id);
  }
}

export function validatePublicKnowledge(input: unknown): KnowledgeData {
  if (!isRecord(input) || !Array.isArray(input.sources) || !Array.isArray(input.records)) {
    throw new Error("Knowledge base must contain source and record arrays");
  }
  const sources = input.sources as PublicSource[];
  const records = input.records as PublicRecord[];
  assertUniqueIds(sources, "source");
  assertUniqueIds(records, "record");
  const sourceIds = new Set(sources.map((source) => source.id));
  for (const source of sources) {
    if (
      typeof source.label !== "string" ||
      typeof source.url !== "string" ||
      typeof source.kind !== "string" ||
      typeof source.manualReview !== "boolean"
    ) {
      throw new Error(`Invalid source record: ${source.id}`);
    }
    const url = new URL(source.url);
    if (url.protocol !== "https:" && url.protocol !== "mailto:") {
      throw new Error(`Disallowed source URL protocol: ${source.id}`);
    }
  }
  for (const record of records) {
    if (
      typeof record.title !== "string" ||
      typeof record.summary !== "string" ||
      !Array.isArray(record.keywords) ||
      !record.keywords.every((keyword) => typeof keyword === "string") ||
      !Array.isArray(record.sourceIds) ||
      !record.sourceIds.every((id) => typeof id === "string" && sourceIds.has(id)) ||
      !["published", "pending-owner-confirmation"].includes(record.contentStatus) ||
      typeof record.visible !== "boolean"
    ) {
      throw new Error(`Invalid public record: ${record.id}`);
    }
    if (record.contentStatus !== "published" && record.visible) {
      throw new Error(`Unconfirmed record must remain hidden: ${record.id}`);
    }
  }
  return { sources, records };
}

export const KNOWLEDGE = validatePublicKnowledge(rawKnowledge);

export function eligibleRecords(message: string, limit = 3): PublicRecord[] {
  const query = message.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
  if (!query) return [];
  return KNOWLEDGE.records
    .filter((record) =>
      (record.contentStatus === "published" && record.visible) ||
      (record.id === "nagarik-shield-pending" && record.contentStatus === "pending-owner-confirmation" && query.includes("nagarik"))
    )
    .map((record) => {
      const terms = [record.title, ...record.keywords].map((term) =>
        term.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").trim()
      );
      const score = terms.reduce(
        (sum, term) => sum + (term && query.includes(term) ? Math.max(2, term.split(/\s+/).length) : 0),
        0
      );
      return { record, score };
    })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(({ record }) => record);
}
