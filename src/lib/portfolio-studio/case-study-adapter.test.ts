import { describe, expect, it } from "vitest";
import {
  buildCaseStudyStudioSnapshot,
  buildSocialCaptionFromSnapshot,
  snapshotToCaseStudyDoc,
} from "./case-study-adapter";
import type { DB, DesignMedia } from "@/lib/domain/types";
import { migrateAndValidateDB, type ShowcaseWorkItem } from "@/lib/store";

const sampleMedia: DesignMedia[] = [
  {
    id: "m1",
    name: "poster-hero.png",
    mimeType: "image/png",
    kind: "image",
    size: 12400,
    dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

const sampleItem: ShowcaseWorkItem = {
  id: "proj-1",
  source: "studio",
  code: "PRJ-01",
  title: "APLE Booth Signage",
  subtitle: "Exhibition Graphics",
  projectGroup: "APLE Cambodia",
  designType: "Environmental & Print",
  status: "Completed",
  completed: true,
  featured: true,
  date: "2026-12-01",
  artworkCount: 1,
  notes: "Large-format exhibition panels",
  media: sampleMedia,
};

describe("case-study-adapter", () => {
  it("hydrates a ShowcaseWorkItem into PortfolioProjectSnapshot and roundtrips to CaseStudyDoc", async () => {
    const db: DB = migrateAndValidateDB({});
    const { snapshot, resolvedUrlMap } = await buildCaseStudyStudioSnapshot({
      item: sampleItem,
      mediaList: sampleMedia,
      db,
    });

    expect(resolvedUrlMap.get("m1")).toBeTruthy();
    expect(snapshot.lib.length).toBe(1);
    expect(snapshot.lib[0]?.id).toBe("rv-m1");
    expect(snapshot.pages.length).toBeGreaterThan(0);

    const doc = snapshotToCaseStudyDoc({
      snapshot,
      item: sampleItem,
      mediaList: sampleMedia,
      ownerName: "RothVan",
    });

    expect(doc.itemId).toBe("proj-1");
    expect(doc.source).toBe("studio");
    expect(doc.title).toContain("APLE Booth Signage");
    expect(doc.studioSnapshot).toBeTruthy();

    // Hydrating again from saved doc preserves pages cleanly
    const second = await buildCaseStudyStudioSnapshot({
      item: sampleItem,
      existingDoc: doc,
      mediaList: sampleMedia,
      db,
    });
    expect(second.snapshot.pages.length).toBe(snapshot.pages.length);
  });

  it("generates social captions cleanly from snapshot blocks", async () => {
    const db: DB = migrateAndValidateDB({});
    const { snapshot } = await buildCaseStudyStudioSnapshot({
      item: sampleItem,
      mediaList: sampleMedia,
      db,
    });
    const caption = buildSocialCaptionFromSnapshot(snapshot);
    expect(caption).toContain("APLE");
    expect(caption).toContain("#DesignPortfolio");
  });
});
