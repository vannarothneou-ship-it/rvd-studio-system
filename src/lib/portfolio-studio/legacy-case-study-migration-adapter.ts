import type { CaseStudyDoc, DB } from "@/lib/domain/types";
import type { ShowcaseWorkItem } from "@/lib/store";
import {
  PortfolioDocumentsClient,
  type PortfolioDocumentRecord,
} from "@/lib/portfolio-documents";
import {
  PortfolioMetadataClient,
  type PortfolioAssetReadResult,
} from "@/lib/portfolio-metadata";
import {
  buildCaseStudyStudioSnapshot,
  prepareCloudCaseStudyDocument,
  snapshotToCaseStudyDoc,
} from "./case-study-adapter";
import type { LegacyCaseStudyMigrationEntry } from "./legacy-case-study-migration";

export type LegacyCaseStudyConflictState =
  | "already-migrated"
  | "safe-to-create"
  | "cloud-newer"
  | "local-newer"
  | "ownership-mismatch"
  | "asset-verification-failed"
  | "document-verification-failed"
  | "ambiguous-existing-record";

export class LegacyCaseStudyMigrationError extends Error {
  constructor(
    message: string,
    readonly state: Exclude<LegacyCaseStudyConflictState, "already-migrated" | "safe-to-create">,
  ) {
    super(message);
    this.name = "LegacyCaseStudyMigrationError";
  }
}

export type LegacyCaseStudyCloudMigrationResult = {
  state: "already-migrated" | "safe-to-create";
  cloudDocumentId: string;
  documentVersion: number;
  verified: true;
  verifiedAssetIds: string[];
};

type MigrationDependencies = {
  documents: Pick<
    PortfolioDocumentsClient,
    "findCaseStudyByItemKey" | "saveCaseStudy" | "getCaseStudy"
  >;
  metadata: Pick<PortfolioMetadataClient, "getAssetById">;
  fetcher?: typeof fetch;
};

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableSerialize).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map((key) =>
      JSON.stringify(key) + ":" + stableSerialize(record[key]),
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

function collectCloudAssetIds(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => collectCloudAssetIds(item, found));
  } else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record["cloudAssetId"] === "string") found.add(record["cloudAssetId"] as string);
    Object.values(record).forEach((item) => collectCloudAssetIds(item, found));
  }
  return found;
}

function assertDocumentIdentity(
  record: PortfolioDocumentRecord,
  ownerId: string,
  itemKey: string,
): void {
  if (record.user_id !== ownerId) {
    throw new LegacyCaseStudyMigrationError(
      "The existing cloud document is not owned by the signed-in account.",
      "ownership-mismatch",
    );
  }
  const data = record.document_data;
  if (
    !data ||
    data["itemKey"] !== itemKey ||
    typeof data["source"] !== "string" ||
    typeof data["itemId"] !== "string"
  ) {
    throw new LegacyCaseStudyMigrationError(
      "An existing document was found, but its stable source identity is ambiguous.",
      "ambiguous-existing-record",
    );
  }
}

function assertPersistedRelationships(
  record: PortfolioDocumentRecord,
  expected: Array<{ assetId: string; role?: string; caption?: string }>,
): void {
  const actual = record.assets ?? [];
  if (actual.length !== expected.length) {
    throw new LegacyCaseStudyMigrationError(
      "The persisted media relationship count does not match the prepared document.",
      "document-verification-failed",
    );
  }
  for (let index = 0; index < expected.length; index += 1) {
    const wanted = expected[index]!;
    const found = actual[index];
    if (
      !found ||
      found.asset_id !== wanted.assetId ||
      found.role !== (wanted.role || "gallery") ||
      found.caption !== (wanted.caption || "") ||
      found.sort_order !== index
    ) {
      throw new LegacyCaseStudyMigrationError(
        "A persisted media relationship does not match its asset, role, caption, or order.",
        "document-verification-failed",
      );
    }
  }
}

async function verifyCloudAsset(
  metadata: MigrationDependencies["metadata"],
  assetId: string,
  fetcher: typeof fetch,
): Promise<void> {
  try {
    const result: PortfolioAssetReadResult = await metadata.getAssetById(assetId, "original");
    if (
      result.asset.id !== assetId ||
      result.asset.processing_status !== "ready" ||
      !/^image\//i.test(result.asset.mime_type)
    ) {
      throw new Error("Asset metadata does not describe a ready image owned by this account.");
    }
    const response = await fetcher(result.signedUrl, { method: "GET", cache: "no-store" });
    if (!response.ok) throw new Error("R2 returned HTTP " + response.status + ".");
    const blob = await response.blob();
    const contentType = (response.headers.get("content-type") || blob.type || "").split(";")[0]!.trim();
    if (
      !blob.size ||
      blob.size !== result.asset.size_bytes ||
      !/^image\//i.test(contentType) ||
      contentType.toLowerCase() !== result.asset.mime_type.toLowerCase()
    ) {
      throw new Error("R2 verification mismatch (bytes: " + blob.size + "/" + result.asset.size_bytes + ", MIME: " + contentType + "/" + result.asset.mime_type + ").");
    }
  } catch (error) {
    throw new LegacyCaseStudyMigrationError(
      "Cloud asset " + assetId + " failed ownership, metadata, or read verification: " +
        (error instanceof Error ? error.message : "Unknown asset error"),
      "asset-verification-failed",
    );
  }
}

/**
 * Creates a case-study cloud document only when no document exists for the
 * authenticated owner's stable source/item key. Existing documents are never
 * overwritten by this migration path.
 *
 * All asset IDs are resolved through the owner-scoped metadata API and the
 * actual R2 object is fetched before the document is created. The saved row is
 * fetched back and compared before this function returns a checkpointable result.
 */
export async function migrateLegacyCaseStudyToCloud(options: {
  entry: LegacyCaseStudyMigrationEntry;
  item: ShowcaseWorkItem;
  localDoc: CaseStudyDoc;
  db: DB;
  ownerId: string;
  ownerName: string;
  dependencies: MigrationDependencies;
}): Promise<LegacyCaseStudyCloudMigrationResult> {
  const { entry, item, localDoc, db, ownerId, ownerName, dependencies } = options;
  if (entry.status !== "ready") {
    throw new LegacyCaseStudyMigrationError(
      "Only ready case studies can enter the cloud migration adapter.",
      "ambiguous-existing-record",
    );
  }
  const itemKey = [item.source, item.id].join(":");
  if (
    entry.key !== itemKey ||
    localDoc.source !== item.source ||
    localDoc.itemId !== item.id
  ) {
    throw new LegacyCaseStudyMigrationError(
      "The selected source item and local case-study record do not match.",
      "ambiguous-existing-record",
    );
  }
  if (!ownerId) {
    throw new LegacyCaseStudyMigrationError("A signed-in owner is required.", "ownership-mismatch");
  }

  const { snapshot } = await buildCaseStudyStudioSnapshot({
    item,
    existingDoc: localDoc,
    mediaList: item.media ?? [],
    db,
  });
  const preparedDoc = snapshotToCaseStudyDoc({
    snapshot,
    item,
    existingDoc: localDoc,
    mediaList: item.media ?? [],
    ownerName,
  });
  const prepared = prepareCloudCaseStudyDocument(snapshot, preparedDoc);
  if (!prepared) {
    throw new LegacyCaseStudyMigrationError(
      "The case study still contains local-only media or a local image background.",
      "asset-verification-failed",
    );
  }
  if (prepared.documentData["itemKey"] !== itemKey) {
    throw new LegacyCaseStudyMigrationError(
      "The prepared document has an invalid stable item key.",
      "document-verification-failed",
    );
  }

  const assetIds = Array.from(new Set(prepared.assets.map((asset) => asset.assetId))).sort();
  const fetcher = dependencies.fetcher ?? fetch;
  for (const assetId of assetIds) {
    await verifyCloudAsset(dependencies.metadata, assetId, fetcher);
  }

  const existingMatch = await dependencies.documents.findCaseStudyByItemKey(itemKey);
  if (existingMatch) {
    if (existingMatch.user_id !== ownerId) {
      throw new LegacyCaseStudyMigrationError(
        "The stable-key lookup returned a document owned by another account.",
        "ownership-mismatch",
      );
    }
    let existing: PortfolioDocumentRecord;
    try {
      existing = await dependencies.documents.getCaseStudy(existingMatch.id);
    } catch (error) {
      throw new LegacyCaseStudyMigrationError(
        "An existing case study was found but could not be reopened for relationship verification: " +
          (error instanceof Error ? error.message : "Unknown fetch-back error"),
        "document-verification-failed",
      );
    }
    assertDocumentIdentity(existing, ownerId, itemKey);
    assertPersistedRelationships(existing, prepared.assets);
    if (
      existing.document_data["source"] !== item.source ||
      existing.document_data["itemId"] !== item.id
    ) {
      throw new LegacyCaseStudyMigrationError(
        "The stable item key resolves to a document with different source identity.",
        "ambiguous-existing-record",
      );
    }
    if (localDoc.cloudDocumentId && localDoc.cloudDocumentId !== existing.id) {
      throw new LegacyCaseStudyMigrationError(
        "The local record and cloud lookup point to different document UUIDs.",
        "ambiguous-existing-record",
      );
    }
    const existingVersion = existing.document_version;
    if (!Number.isInteger(existingVersion) || existingVersion < 1) {
      throw new LegacyCaseStudyMigrationError(
        "The existing cloud document has an invalid version.",
        "ambiguous-existing-record",
      );
    }
    const existingAssetIds = collectCloudAssetIds(existing.document_data);
    const hasAllAssets = assetIds.every((id) => existingAssetIds.has(id));
    const equivalent =
      hasAllAssets &&
      stableSerialize(existing.document_data) === stableSerialize(prepared.documentData);
    if (equivalent) {
      if (
        localDoc.cloudDocumentVersion &&
        existingVersion !== localDoc.cloudDocumentVersion
      ) {
        throw new LegacyCaseStudyMigrationError(
          "The cloud document version differs from the version recorded locally.",
          existingVersion > localDoc.cloudDocumentVersion ? "cloud-newer" : "local-newer",
        );
      }
      return {
        state: "already-migrated",
        cloudDocumentId: existing.id,
        documentVersion: existingVersion,
        verified: true,
        verifiedAssetIds: assetIds,
      };
    }
    if (localDoc.cloudDocumentVersion && existingVersion > localDoc.cloudDocumentVersion) {
      throw new LegacyCaseStudyMigrationError(
        "The existing cloud document is newer than the local linked version.",
        "cloud-newer",
      );
    }
    if (localDoc.cloudDocumentVersion && existingVersion < localDoc.cloudDocumentVersion) {
      throw new LegacyCaseStudyMigrationError(
        "The local record references a newer version than the existing cloud document.",
        "local-newer",
      );
    }
    throw new LegacyCaseStudyMigrationError(
      "An existing document has different content. It was not overwritten.",
      "ambiguous-existing-record",
    );
  }

  if (localDoc.cloudDocumentId || localDoc.cloudDocumentVersion) {
    throw new LegacyCaseStudyMigrationError(
      "The local record contains a cloud link, but the stable-key lookup found no matching document.",
      "ambiguous-existing-record",
    );
  }

  const cloudDocumentId = await dependencies.documents.saveCaseStudy({
    id: null,
    slug: prepared.slug,
    title: prepared.title,
    description: prepared.description,
    summary: prepared.summary,
    featuredAssetId: prepared.featuredAssetId,
    documentVersion: prepared.documentVersion,
    documentData: prepared.documentData,
    assets: prepared.assets,
  });
  if (!cloudDocumentId) {
    throw new LegacyCaseStudyMigrationError(
      "The cloud save did not return a document UUID.",
      "document-verification-failed",
    );
  }

  let reopened: PortfolioDocumentRecord;
  try {
    reopened = await dependencies.documents.getCaseStudy(cloudDocumentId);
  } catch (error) {
    throw new LegacyCaseStudyMigrationError(
      "The cloud save returned an ID, but fetch-back failed: " +
        (error instanceof Error ? error.message : "Unknown fetch-back error"),
      "document-verification-failed",
    );
  }
  try {
    assertDocumentIdentity(reopened, ownerId, itemKey);
    assertPersistedRelationships(reopened, prepared.assets);
    const reopenedAssetIds = collectCloudAssetIds(reopened.document_data);
    const allRelationshipsPersisted = assetIds.every((id) => reopenedAssetIds.has(id));
    if (
      reopened.id !== cloudDocumentId ||
      reopened.document_version !== prepared.documentVersion ||
      reopened.document_data["source"] !== item.source ||
      reopened.document_data["itemId"] !== item.id ||
      stableSerialize(reopened.document_data) !== stableSerialize(prepared.documentData) ||
      !allRelationshipsPersisted
    ) {
      throw new Error("Fetched document identity, version, content, or media relationships do not match.");
    }
  } catch (error) {
    if (error instanceof LegacyCaseStudyMigrationError) throw error;
    throw new LegacyCaseStudyMigrationError(
      "Cloud document fetch-back verification failed: " +
        (error instanceof Error ? error.message : "Unknown verification error"),
      "document-verification-failed",
    );
  }

  return {
    state: "safe-to-create",
    cloudDocumentId,
    documentVersion: reopened.document_version,
    verified: true,
    verifiedAssetIds: assetIds,
  };
}


/** Build the runner callback from the current authenticated owner's local records. */
export function createLegacyCaseStudyMigrationHandler(options: {
  db: DB;
  items: ShowcaseWorkItem[];
  ownerId: string;
  ownerName: string;
  dependencies: MigrationDependencies;
}): (entry: LegacyCaseStudyMigrationEntry) => Promise<{
  verified: true;
  cloudDocumentId: string;
  documentVersion: number;
}> {
  return async (entry) => {
    const item = options.items.find(
      (candidate) => [candidate.source, candidate.id].join(":") === entry.key,
    );
    const localDoc = options.db.caseStudies?.[entry.key];
    if (!item || !localDoc) {
      throw new LegacyCaseStudyMigrationError(
        "The local source item or case-study record is no longer available.",
        "ambiguous-existing-record",
      );
    }
    const result = await migrateLegacyCaseStudyToCloud({
      entry,
      item,
      localDoc,
      db: options.db,
      ownerId: options.ownerId,
      ownerName: options.ownerName,
      dependencies: options.dependencies,
    });
    return {
      verified: true,
      cloudDocumentId: result.cloudDocumentId,
      documentVersion: result.documentVersion,
    };
  };
}
