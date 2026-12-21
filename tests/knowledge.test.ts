import { describe, expect, it } from "vitest";
import { KNOWLEDGE, eligibleRecords, validatePublicKnowledge } from "../src/knowledge.js";

describe("public knowledge", () => {
  it("has unique IDs, safe source links, and valid source references", () => {
    const sourceIds = new Set(KNOWLEDGE.sources.map(({ id }) => id));
    const recordIds = new Set(KNOWLEDGE.records.map(({ id }) => id));
    expect(sourceIds.size).toBe(KNOWLEDGE.sources.length);
    expect(recordIds.size).toBe(KNOWLEDGE.records.length);
    for (const source of KNOWLEDGE.sources) {
      expect(["https:", "mailto:"]).toContain(new URL(source.url).protocol);
      expect(typeof source.manualReview).toBe("boolean");
    }
    for (const record of KNOWLEDGE.records) {
      expect(record.sourceIds.every((id) => sourceIds.has(id))).toBe(true);
      if (record.contentStatus !== "published") expect(record.visible).toBe(false);
    }
  });

  it("rejects unsafe URLs, duplicate IDs, and missing source IDs", () => {
    const base = structuredClone(KNOWLEDGE);
    expect(() => validatePublicKnowledge({
      ...base,
      sources: [...base.sources, { ...base.sources[0] }]
    })).toThrow(/duplicate source ID/);
    expect(() => validatePublicKnowledge({
      ...base,
      sources: [{ ...base.sources[0], url: "javascript:alert(1)" }, ...base.sources.slice(1)]
    })).toThrow();
    expect(() => validatePublicKnowledge({
      ...base,
      records: [{ ...base.records[0], sourceIds: ["unknown-source"] }, ...base.records.slice(1)]
    })).toThrow(/Invalid public record/);
  });

  it("keeps Nagarik Shield hidden and shares only its confirmed public status", () => {
    const record = KNOWLEDGE.records.find(({ id }) => id === "nagarik-shield-pending");
    expect(record).toMatchObject({
      contentStatus: "pending-owner-confirmation",
      visible: false,
      summary: "No public artifact is listed yet.",
      sourceIds: []
    });
    expect(eligibleRecords("What is Nagarik Shield?").map(({ id }) => id)).toEqual(["nagarik-shield-pending"]);
    expect(eligibleRecords("tell me about OpinionBridge").map(({ id }) => id)).toContain("opinionbridge");
  });
});
