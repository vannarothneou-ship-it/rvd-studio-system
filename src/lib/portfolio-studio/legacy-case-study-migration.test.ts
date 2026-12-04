import { describe, expect, it } from "vitest";
import type { DB, DesignMedia } from "@/lib/domain/types";
import type { ShowcaseWorkItem } from "@/lib/store";
import { buildLegacyCaseStudyMigrationInventory, parseLegacyCaseStudyMigrationCheckpoint } from "./legacy-case-study-migration";

const media = (id: string, cloudAssetId?: string): DesignMedia => ({
  id, name: id + ".png", mimeType: "image/png", kind: "image", size: 100,
  ...(cloudAssetId ? { cloudAssetId } : {}), createdAt: "2026-12-01T00:00:00.000Z",
});
const item = (id: string, mediaList: DesignMedia[]): ShowcaseWorkItem => ({
  id, source: "studio", code: id, title: id, subtitle: "", projectGroup: "Client",
  designType: "Branding", status: "Completed", completed: true, featured: false,
  date: "2026-12-01", artworkCount: mediaList.length, notes: "", media: mediaList,
});

describe("legacy case-study migration inventory", () => {
  it("classifies records without mutating source data", () => {
    const db = { caseStudies: {
      "studio:ready": { id: "studio:ready", itemId: "ready", source: "studio", title: "Ready", subtitle: "", projectGroup: "", designType: "", theme: "obsidian", aspect: "sheet", blocks: [], updatedAt: "2026-12-01" },
      "studio:local": { id: "studio:local", itemId: "local", source: "studio", title: "Local", subtitle: "", projectGroup: "", designType: "", theme: "obsidian", aspect: "sheet", blocks: [], updatedAt: "2026-12-01" },
      "studio:missing": { id: "studio:missing", itemId: "missing", source: "studio", title: "Missing", subtitle: "", projectGroup: "", designType: "", theme: "obsidian", aspect: "sheet", blocks: [], updatedAt: "2026-12-01" },
      "studio:synced": { id: "studio:synced", itemId: "synced", source: "studio", title: "Synced", subtitle: "", projectGroup: "", designType: "", theme: "obsidian", aspect: "sheet", blocks: [], cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000", updatedAt: "2026-12-01" },
    } } as unknown as Pick<DB, "caseStudies">;
    const before = JSON.stringify(db);
    const inventory = buildLegacyCaseStudyMigrationInventory(db, [
      item("ready", [media("a", "550e8400-e29b-41d4-a716-446655440000")]),
      item("local", [media("b")]),
      item("synced", []),
    ]);
    expect(inventory).toMatchObject({ total: 4, ready: 1, localMedia: 1, missingSource: 1, alreadySynced: 1 });
    expect(JSON.stringify(db)).toBe(before);
  });
  it("handles malformed checkpoints and deduplicates valid keys", () => {
    expect(parseLegacyCaseStudyMigrationCheckpoint(null)).toEqual({ version: 1, completedKeys: [], updatedAt: "" });
    expect(parseLegacyCaseStudyMigrationCheckpoint({ version: 99, completedKeys: ["studio:a", "studio:a", 4, "x".repeat(241)], updatedAt: "now" }))
      .toEqual({ version: 1, completedKeys: ["studio:a"], updatedAt: "now" });
  });
});
