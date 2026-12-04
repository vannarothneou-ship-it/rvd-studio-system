import type { CaseStudyDoc, DB, DesignMedia } from "@/lib/domain/types";
import type { ShowcaseWorkItem } from "@/lib/store";

export type LegacyCaseStudyMigrationStatus = "already-synced" | "ready" | "local-media" | "missing-source";
export interface LegacyCaseStudyMigrationEntry { key: string; title: string; itemId: string; source: CaseStudyDoc["source"]; updatedAt: string; status: LegacyCaseStudyMigrationStatus; mediaCount: number; cloudMediaCount: number; localMediaCount: number; cloudDocumentId?: string; cloudDocumentVersion?: number; reason: string; }
export interface LegacyCaseStudyMigrationInventory { total: number; alreadySynced: number; ready: number; localMedia: number; missingSource: number; entries: LegacyCaseStudyMigrationEntry[]; }

/** Read-only inventory. It never writes to IndexedDB, localStorage, or cloud services. */
export function buildLegacyCaseStudyMigrationInventory(db: Pick<DB, "caseStudies">, items: ShowcaseWorkItem[]): LegacyCaseStudyMigrationInventory {
  const itemByKey = new Map(items.map((item) => [`${item.source}:${item.id}`, item]));
  const entries = Object.entries(db.caseStudies ?? {}).map(([key, doc]) => {
    const item = itemByKey.get(key);
    const images: DesignMedia[] = (item?.media ?? []).filter((asset) => asset.kind === "image");
    const cloudMediaCount = images.filter((asset) => Boolean(asset.cloudAssetId)).length;
    const localMediaCount = images.length - cloudMediaCount;
    let status: LegacyCaseStudyMigrationStatus;
    let reason: string;
    if (doc.cloudDocumentId) { status = "already-synced"; reason = "A cloud document UUID is already linked to this local record."; }
    else if (!item) { status = "missing-source"; reason = "The source project or work item is not present in the current portfolio index."; }
    else if (localMediaCount > 0) { status = "local-media"; reason = "One or more source images do not have a verified cloud asset ID."; }
    else { status = "ready"; reason = "Source item is available and all referenced source images have cloud asset IDs."; }
    return { key, title: doc.title || item?.title || key, itemId: doc.itemId, source: doc.source, updatedAt: doc.updatedAt, status, mediaCount: images.length, cloudMediaCount, localMediaCount, ...(doc.cloudDocumentId ? { cloudDocumentId: doc.cloudDocumentId } : {}), ...(doc.cloudDocumentVersion ? { cloudDocumentVersion: doc.cloudDocumentVersion } : {}), reason } satisfies LegacyCaseStudyMigrationEntry;
  }).sort((a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  return { total: entries.length, alreadySynced: entries.filter((entry) => entry.status === "already-synced").length, ready: entries.filter((entry) => entry.status === "ready").length, localMedia: entries.filter((entry) => entry.status === "local-media").length, missingSource: entries.filter((entry) => entry.status === "missing-source").length, entries };
}

export interface LegacyCaseStudyMigrationCheckpoint { version: 1; completedKeys: string[]; updatedAt: string; }
export function parseLegacyCaseStudyMigrationCheckpoint(value: unknown): LegacyCaseStudyMigrationCheckpoint {
  if (!value || typeof value !== "object") return { version: 1, completedKeys: [], updatedAt: "" };
  const record = value as Record<string, unknown>;
  const completedKeys = Array.isArray(record["completedKeys"]) ? Array.from(new Set(record["completedKeys"].filter((key): key is string => typeof key === "string" && key.length <= 240))) : [];
  return { version: 1, completedKeys, updatedAt: typeof record["updatedAt"] === "string" ? record["updatedAt"] : "" };
}