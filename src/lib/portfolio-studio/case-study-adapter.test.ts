import { describe, expect, it } from "vitest";
import {
  buildCaseStudyStudioSnapshot,
  buildSocialCaptionFromSnapshot,
  snapshotToCaseStudyDoc,
  prepareCloudCaseStudyDocument,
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

  it("serializes case studies with stable cloud asset IDs and defers local-only media", async () => {
    const cloudAssetId = "550e8400-e29b-41d4-a716-446655440000";
    const cloudMedia = sampleMedia.map((media) => ({ ...media, cloudAssetId }));
    const cloudItem = { ...sampleItem, media: cloudMedia };
    const db: DB = migrateAndValidateDB({});
    const { snapshot } = await buildCaseStudyStudioSnapshot({
      item: cloudItem,
      mediaList: cloudMedia,
      db,
    });
    expect(snapshot.lib[0]?.cloudAssetId).toBe(cloudAssetId);

    const withImage = {
      ...snapshot,
      pages: snapshot.pages.map((page, index) => index === 0 ? {
        ...page,
        blocks: [...page.blocks, {
          id: "cloud-image",
          k: "img" as const,
          g: { L: [0, 0, 4, 4] as [number, number, number, number] },
          src: snapshot.lib[0]!.src,
          cloudAssetId,
        }],
      } : page),
    };
    const doc = snapshotToCaseStudyDoc({
      snapshot: withImage,
      item: cloudItem,
      mediaList: cloudMedia,
      ownerName: "RothVan",
    });
    const prepared = prepareCloudCaseStudyDocument(withImage, doc);
    expect(prepared).not.toBeNull();
    expect(prepared?.assets).toEqual([
      expect.objectContaining({ assetId: cloudAssetId, role: "cover" }),
    ]);
    expect(prepared?.documentVersion).toBe(1);
    expect(prepareCloudCaseStudyDocument(withImage, {
      ...doc,
      cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
      cloudDocumentVersion: 4,
    })?.documentVersion).toBe(5);
    const serialized = JSON.stringify(prepared?.documentData);
    expect(serialized).not.toContain("data:image");
    expect(serialized).not.toContain("blob:");
    expect(serialized).toContain(cloudAssetId);

    const localOnly = await buildCaseStudyStudioSnapshot({
      item: sampleItem,
      mediaList: sampleMedia,
      db,
    });
    const localDoc = snapshotToCaseStudyDoc({
      snapshot: localOnly.snapshot,
      item: sampleItem,
      mediaList: sampleMedia,
      ownerName: "RothVan",
    });
    expect(prepareCloudCaseStudyDocument(localOnly.snapshot, localDoc)).toBeNull();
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
