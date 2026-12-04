import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CaseStudyDoc, DB } from "@/lib/domain/types";
import type { ShowcaseWorkItem } from "@/lib/store";
import type { PortfolioDocumentRecord } from "@/lib/portfolio-documents";
import type { PortfolioAssetReadResult } from "@/lib/portfolio-metadata";
import {
  LegacyCaseStudyMigrationError,
  migrateLegacyCaseStudyToCloud,
} from "./legacy-case-study-migration-adapter";
import {
  buildCaseStudyStudioSnapshot,
  prepareCloudCaseStudyDocument,
  snapshotToCaseStudyDoc,
} from "./case-study-adapter";

vi.mock("./case-study-adapter", () => ({
  buildCaseStudyStudioSnapshot: vi.fn(),
  prepareCloudCaseStudyDocument: vi.fn(),
  snapshotToCaseStudyDoc: vi.fn(),
}));

const assetId = "550e8400-e29b-41d4-a716-446655440000";
const documentId = "650e8400-e29b-41d4-a716-446655440000";
const ownerId = "750e8400-e29b-41d4-a716-446655440000";
const itemKey = "studio:project-1";
const documentData = {
  schemaVersion: 1,
  itemKey,
  source: "studio",
  itemId: "project-1",
  studioSnapshot: {
    lib: [{ id: "rv-image-1", cloudAssetId: assetId, src: "" }],
    pages: [{ blocks: [{ id: "image-1", k: "img", cloudAssetId: assetId }] }],
  },
};
const prepared = {
  id: null,
  documentVersion: 1,
  slug: "sample-case-study",
  title: "Sample case study",
  description: "",
  summary: "",
  featuredAssetId: assetId,
  documentData,
  assets: [{ assetId, role: "cover" as const, caption: "" }],
};

function cloudRecord(overrides: Partial<PortfolioDocumentRecord> = {}): PortfolioDocumentRecord {
  return {
    id: documentId,
    user_id: ownerId,
    title: prepared.title,
    description: "",
    project_id: null,
    client_id: null,
    document_version: 1,
    publication_status: "draft",
    created_at: "2026-12-04T00:00:00.000Z",
    updated_at: "2026-12-04T00:00:00.000Z",
    document_data: documentData,
    assets: [{ asset_id: assetId, role: "cover", caption: "", sort_order: 0 }],
    ...overrides,
  };
}

function setup() {
  const documents = {
    findCaseStudyByItemKey: vi.fn().mockResolvedValue(null),
    saveCaseStudy: vi.fn().mockResolvedValue(documentId),
    getCaseStudy: vi.fn().mockResolvedValue(cloudRecord()),
  };
  const metadata = {
    getAssetById: vi.fn().mockResolvedValue({
      asset: {
        id: assetId,
        title: "Image",
        original_name: "image.png",
        mime_type: "image/png",
        size_bytes: 5,
        width: 10,
        height: 10,
        processing_status: "ready",
      },
      signedUrl: "https://r2.example.test/image",
      requestedVariant: "original",
    } satisfies PortfolioAssetReadResult),
  };
  vi.mocked(buildCaseStudyStudioSnapshot).mockResolvedValue({
    snapshot: {} as never,
    resolvedUrlMap: new Map(),
  });
  vi.mocked(snapshotToCaseStudyDoc).mockReturnValue({} as CaseStudyDoc);
  vi.mocked(prepareCloudCaseStudyDocument).mockReturnValue(prepared);
  const entry = {
    key: itemKey,
    title: "Sample case study",
    itemId: "project-1",
    source: "studio",
    updatedAt: "2026-12-01",
    status: "ready",
    mediaCount: 1,
    cloudMediaCount: 1,
    localMediaCount: 0,
    reason: "test",
  } as const;
  const item = {
    id: "project-1",
    source: "studio",
    title: "Sample case study",
    projectGroup: "RothVan",
    designType: "Branding",
    media: [],
  } as unknown as ShowcaseWorkItem;
  return {
    entry,
    item,
    localDoc: {
      id: itemKey,
      itemId: "project-1",
      source: "studio",
      title: "Sample case study",
      cloudDocumentId: undefined,
      cloudDocumentVersion: undefined,
    } as unknown as CaseStudyDoc,
    db: {} as DB,
    documents,
    metadata,
    fetcher: vi.fn().mockResolvedValue(new Response("image", {
      status: 200,
      headers: { "content-type": "image/png" },
    })),
  };
}

describe("migrateLegacyCaseStudyToCloud", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates a document only after asset verification and verifies it by fetching it back", async () => {
    const state = setup();
    const result = await migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    });

    expect(state.metadata.getAssetById).toHaveBeenCalledWith(assetId, "original");
    expect(state.fetcher).toHaveBeenCalledWith("https://r2.example.test/image", {
      method: "GET",
      cache: "no-store",
    });
    expect(state.documents.saveCaseStudy).toHaveBeenCalledTimes(1);
    expect(state.documents.getCaseStudy).toHaveBeenCalledWith(documentId);
    expect(result).toMatchObject({
      state: "safe-to-create",
      cloudDocumentId: documentId,
      documentVersion: 1,
      verified: true,
      verifiedAssetIds: [assetId],
    });
  });

  it("does not save when an asset cannot be verified", async () => {
    const state = setup();
    state.metadata.getAssetById.mockRejectedValue(new Error("asset missing"));

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "asset-verification-failed" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("treats an equivalent existing document as idempotent without overwriting it", async () => {
    const state = setup();
    state.documents.findCaseStudyByItemKey.mockResolvedValue(cloudRecord());

    const result = await migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    });

    expect(result.state).toBe("already-migrated");
    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
    expect(state.documents.getCaseStudy).toHaveBeenCalledWith(documentId);
  });

  it("refuses a document owned by a different account", async () => {
    const state = setup();
    state.documents.findCaseStudyByItemKey.mockResolvedValue(
      cloudRecord({ user_id: "850e8400-e29b-41d4-a716-446655440000" }),
    );

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toBeInstanceOf(LegacyCaseStudyMigrationError);

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("does not checkpoint a document whose fetch-back content differs", async () => {
    const state = setup();
    state.documents.getCaseStudy.mockResolvedValue(
      cloudRecord({ document_data: { ...documentData, title: "Unexpected content" } }),
    );

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "document-verification-failed" });
  });

  it("classifies an existing cloud version newer than the local link without overwriting", async () => {
    const state = setup();
    state.documents.findCaseStudyByItemKey.mockResolvedValue(cloudRecord({ document_version: 3 }));
    state.documents.getCaseStudy.mockResolvedValue(cloudRecord({ document_version: 3 }));
    const localDoc = { ...state.localDoc, cloudDocumentVersion: 2 } as CaseStudyDoc;

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      localDoc,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "cloud-newer" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("classifies a local link newer than the existing cloud version without overwriting", async () => {
    const state = setup();
    state.documents.findCaseStudyByItemKey.mockResolvedValue(cloudRecord({ document_version: 1 }));
    const localDoc = { ...state.localDoc, cloudDocumentVersion: 2 } as CaseStudyDoc;

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      localDoc,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "local-newer" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("does not create a document when the R2 object byte count differs from metadata", async () => {
    const state = setup();
    state.fetcher.mockResolvedValue(new Response("longer image", {
      status: 200,
      headers: { "content-type": "image/png" },
    }));

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "asset-verification-failed" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("does not create a document when the R2 object is unavailable", async () => {
    const state = setup();
    state.fetcher.mockResolvedValue(new Response("not found", { status: 404 }));

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "asset-verification-failed" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });

  it("does not checkpoint a cloud save when fetching the saved document back fails", async () => {
    const state = setup();
    state.documents.getCaseStudy.mockRejectedValue(new Error("temporary read failure"));

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "document-verification-failed" });

    expect(state.documents.saveCaseStudy).toHaveBeenCalledTimes(1);
    expect(state.documents.getCaseStudy).toHaveBeenCalledWith(documentId);
  });

  it("refuses a cloud record whose stable key does not match the requested item", async () => {
    const state = setup();
    const mismatchedRecord = cloudRecord({ document_data: { ...documentData, itemKey: "studio:another-item" } });
    state.documents.findCaseStudyByItemKey.mockResolvedValue(mismatchedRecord);
    state.documents.getCaseStudy.mockResolvedValue(mismatchedRecord);

    await expect(migrateLegacyCaseStudyToCloud({
      ...state,
      ownerId,
      ownerName: "RothVan Design",
      dependencies: {
        documents: state.documents as never,
        metadata: state.metadata as never,
        fetcher: state.fetcher,
      },
    })).rejects.toMatchObject({ state: "ambiguous-existing-record" });

    expect(state.documents.saveCaseStudy).not.toHaveBeenCalled();
  });
});
