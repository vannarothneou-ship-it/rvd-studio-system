import type { DB, DesignMedia } from "@/lib/domain/types";
import { PortfolioMetadataClient, type CreatePortfolioAssetInput } from "./portfolio-metadata";
import { getSupabaseSession } from "./supabase-adapter";
import { getPortfolioFileSha256, retryPortfolioMetadataSave, uploadFileToPortfolioLibrary, type MultipartUploadCheckpoint, type PortfolioUploadProgress } from "./portfolio-upload";
import { CloudflareR2Storage } from "./r2-client";
import { getDB, setDB } from "./store";
import { hydrateProjectSnapshot, loadPortfolioStudioState, savePortfolioStudioState } from "./portfolio-studio/persistence";
import type { PortfolioProjectSnapshot } from "@/lib/portfolio-studio/types";

const MEDIA_DB = "rv-design-media-v1";
const MEDIA_STORE = "blobs";
const STUDIO_DB = "pfstudio";
const STUDIO_STORE = "s";
const STUDIO_KEY = "p";
const JOURNAL_DB = "rv-portfolio-migration-v1";
const JOURNAL_STORE = "checkpoints";

export type LocalMigrationSource = "studio-media" | "portfolio-studio";
export type LocalMigrationItem = {
  key: string;
  source: LocalMigrationSource;
  sourceId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  references: string[];
};

export type LocalMigrationCheckpoint = {
  key: string;
  source: LocalMigrationSource;
  sourceId: string;
  status: "pending" | "uploading" | "uploaded" | "metadata-pending" | "verified" | "failed";
  assetId?: string;
  sha256?: string;
  sizeBytes: number;
  updatedAt: string;
  error?: string;
  metadata?: CreatePortfolioAssetInput;
  objectKey?: string;
  multipart?: MultipartUploadCheckpoint;
};

export type LocalMigrationInventory = {
  scannedAt: string;
  items: LocalMigrationItem[];
  missingMediaBlobIds: string[];
  orphanMediaBlobIds: string[];
  unreadableMediaBlobIds: string[];
  studioSnapshotFound: boolean;
  scanSupported: boolean;
  totalBytes: number;
};

type MediaReference = { media: DesignMedia; reference: string };

function estimateDataUrlBytes(value: string): number {
  const comma = value.indexOf(",");
  if (comma < 0) return value.length;
  const header = value.slice(0, comma);
  const payload = value.slice(comma + 1);
  if (/;base64/i.test(header)) return Math.max(0, Math.floor(payload.length * 0.75) - (payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0));
  try {
    return new TextEncoder().encode(decodeURIComponent(payload)).byteLength;
  } catch {
    return payload.length;
  }
}

function parseDataUrl(value: unknown): { mimeType: string; sizeBytes: number } | null {
  if (typeof value !== "string" || !value.startsWith("data:")) return null;
  const match = /^data:([^;,]+)?((?:;[^,]*)*),(.*)$/s.exec(value);
  if (!match) return null;
  return {
    mimeType: (match[1] || "application/octet-stream").toLowerCase(),
    sizeBytes: estimateDataUrlBytes(value),
  };
}

function mediaReferences(db: DB): Map<string, MediaReference[]> {
  const refs = new Map<string, MediaReference[]>();
  const add = (media: DesignMedia | undefined, reference: string) => {
    if (!media || media.cloudAssetId || typeof media.id !== "string" || !media.id) return;
    const current = refs.get(media.id) ?? [];
    current.push({ media, reference });
    refs.set(media.id, current);
  };

  for (const project of db.projects ?? []) {
    for (const media of project.media ?? []) add(media, "project:" + project.id);
  }
  for (const task of db.workTasks ?? []) {
    for (const media of task.media ?? []) add(media, "work-task:" + task.id);
  }
  for (const reminder of db.reminders ?? []) {
    for (const media of reminder.media ?? []) add(media, "reminder:" + reminder.id);
  }
  return refs;
}

async function openDatabase(name: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return null;
  let existing: IDBDatabaseInfo[];
  try {
    existing = await indexedDB.databases();
  } catch {
    return null;
  }
  // indexedDB.open(name) creates a database when it does not exist. Enumerate first
  // so this inventory remains strictly read-only.
  if (!existing.some((database) => database.name === name)) return null;
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(name);
    } catch {
      resolve(null);
      return;
    }
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function listMediaBlobIds(db: IDBDatabase): Promise<string[] | null> {
  if (!db.objectStoreNames.contains(MEDIA_STORE)) return [];
  return new Promise((resolve) => {
    try {
      const request = db.transaction(MEDIA_STORE, "readonly").objectStore(MEDIA_STORE).getAllKeys();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result.map(String).filter(Boolean) : []);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readMediaBlobValue(db: IDBDatabase, id: string): Promise<{ ok: boolean; value?: unknown }> {
  return new Promise((resolve) => {
    try {
      const request = db.transaction(MEDIA_STORE, "readonly").objectStore(MEDIA_STORE).get(id);
      request.onsuccess = () => resolve({ ok: true, value: request.result });
      request.onerror = () => resolve({ ok: false });
    } catch {
      resolve({ ok: false });
    }
  });
}
async function readStudioSnapshot(): Promise<Partial<PortfolioProjectSnapshot> | null> {
  const db = await openDatabase(STUDIO_DB);
  if (!db) return null;
  if (!db.objectStoreNames.contains(STUDIO_STORE)) {
    db.close();
    return null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STUDIO_STORE, "readonly");
      const request = tx.objectStore(STUDIO_STORE).get(STUDIO_KEY);
      request.onsuccess = () => {
        const value = request.result;
        resolve(value && typeof value === "object" ? value as Partial<PortfolioProjectSnapshot> : null);
      };
      request.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

function collectStudioDataUrls(snapshot: Partial<PortfolioProjectSnapshot>): LocalMigrationItem[] {
  const items: LocalMigrationItem[] = [];
  const seen = new Set<string>();
  const add = (id: string, label: string, value: unknown) => {
    const parsed = parseDataUrl(value);
    if (!parsed || seen.has(id)) return;
    seen.add(id);
    items.push({
      key: "portfolio-studio:" + id,
      source: "portfolio-studio",
      sourceId: id,
      name: label.slice(0, 512) || "Portfolio Studio image",
      mimeType: parsed.mimeType,
      sizeBytes: parsed.sizeBytes,
      references: ["portfolio-studio:" + id],
    });
  };

  for (const asset of snapshot.lib ?? []) {
    if (!asset.cloudAssetId) add("library:" + asset.id, asset.label || "Portfolio library image", asset.src);
  }
  for (const page of snapshot.pages ?? []) {
    for (const block of page.blocks ?? []) {
      if (block.k === "img" && !block.cloudAssetId && block.src) {
        add("block:" + block.id, "Portfolio page image", block.src);
      }
    }
  }
  return items;
}

/**
 * Read-only inventory of both legacy IndexedDB databases.
 * This function never writes to or deletes from either source database.
 */
export async function inventoryLocalPortfolioMedia(db: DB): Promise<LocalMigrationInventory> {
  const refs = mediaReferences(db);
  const missingMediaBlobIds: string[] = [];
  const orphanMediaBlobIds: string[] = [];
  const unreadableMediaBlobIds: string[] = [];
  const items: LocalMigrationItem[] = [];
  const mediaDb = await openDatabase(MEDIA_DB);
  const blobIds = mediaDb ? await listMediaBlobIds(mediaDb) : null;
  const blobIdSet = new Set(blobIds ?? []);

  if (mediaDb && blobIds) {
    try {
      for (const [id, references] of refs) {
        const stored = blobIdSet.has(id) ? await readMediaBlobValue(mediaDb, id) : { ok: true, value: undefined };
        const inline = references.find((entry) => entry.media.dataUrl)?.media.dataUrl;
        const value = typeof stored.value === "string" ? stored.value : inline;
        const parsed = parseDataUrl(value);
        if (!parsed) {
          if (!stored.ok || blobIdSet.has(id)) unreadableMediaBlobIds.push(id);
          else missingMediaBlobIds.push(id);
          continue;
        }
        const media = references[0]!.media;
        items.push({
          key: "studio-media:" + id,
          source: "studio-media",
          sourceId: id,
          name: media.name || id,
          mimeType: media.mimeType || parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
          references: references.map((entry) => entry.reference),
        });
      }
      for (const id of blobIdSet) {
        if (!refs.has(id)) orphanMediaBlobIds.push(id);
      }
    } finally {
      mediaDb.close();
    }
  } else {
    mediaDb?.close();
    for (const [id, references] of refs) {
      const inline = references.find((entry) => entry.media.dataUrl)?.media.dataUrl;
      const parsed = parseDataUrl(inline);
      if (!parsed) {
        missingMediaBlobIds.push(id);
        continue;
      }
      const media = references[0]!.media;
      items.push({
        key: "studio-media:" + id,
        source: "studio-media",
        sourceId: id,
        name: media.name || id,
        mimeType: media.mimeType || parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
        references: references.map((entry) => entry.reference),
      });
    }
  }

  const studioSnapshot = await readStudioSnapshot();
  const studioItems = studioSnapshot ? collectStudioDataUrls(studioSnapshot) : [];
  const deduplicated = new Map<string, LocalMigrationItem>();
  for (const item of [...items, ...studioItems]) deduplicated.set(item.key, item);
  const allItems = [...deduplicated.values()];

  return {
    scannedAt: new Date().toISOString(),
    items: allItems,
    missingMediaBlobIds,
    orphanMediaBlobIds,
    unreadableMediaBlobIds,
    studioSnapshotFound: studioSnapshot !== null,
    scanSupported: typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function",
    totalBytes: allItems.reduce((sum, item) => sum + item.sizeBytes, 0),
  };
}
function openJournal(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(JOURNAL_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(JOURNAL_STORE)) {
        db.createObjectStore(JOURNAL_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open migration journal."));
    request.onblocked = () => reject(new Error("Migration journal is blocked by another tab."));
  });
}

/** Store migration progress separately; never mutate either source database. */
export async function saveLocalMigrationCheckpoint(
  checkpoint: Omit<LocalMigrationCheckpoint, "updatedAt">,
): Promise<void> {
  const db = await openJournal();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(JOURNAL_STORE, "readwrite");
      tx.objectStore(JOURNAL_STORE).put({ ...checkpoint, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { const error = tx.error; db.close(); reject(error ?? new Error("Checkpoint save failed.")); };
      tx.onabort = () => { const error = tx.error; db.close(); reject(error ?? new Error("Checkpoint save aborted.")); };
    } catch (error) {
      db.close();
      reject(error instanceof Error ? error : new Error("Checkpoint save failed."));
    }
  });
}

export async function listLocalMigrationCheckpoints(): Promise<LocalMigrationCheckpoint[]> {
  const db = await openJournal();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(JOURNAL_STORE, "readonly");
      const request = tx.objectStore(JOURNAL_STORE).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result as LocalMigrationCheckpoint[] : []);
      request.onerror = () => reject(request.error ?? new Error("Checkpoint read failed."));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch (error) {
      db.close();
      reject(error instanceof Error ? error : new Error("Checkpoint read failed."));
    }
  });
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  if (!parseDataUrl(dataUrl)) throw new Error("The local migration source is not a valid data URL.");
  const comma = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  const decoded = /;base64/i.test(header)
    ? Uint8Array.from(atob(payload), (character) => character.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(payload));
  const bytes = new Uint8Array(decoded.byteLength);
  bytes.set(decoded);
  return bytes;
}

export function dataUrlToFile(dataUrl: string, name: string): File {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) throw new Error("The local migration source is not a valid data URL.");
  const bytes = dataUrlToBytes(dataUrl);
  return new File([bytes.buffer as ArrayBuffer], name, { type: parsed.mimeType });
}


export async function linkLocalPortfolioMigrationAsset(item: LocalMigrationItem, assetId: string): Promise<void> {
  if (item.source === "studio-media") {
    setDB((current) => ({
      ...current,
      projects: current.projects.map((project) => ({
        ...project,
        media: (project.media ?? []).map((media) => media.id === item.sourceId ? { ...media, cloudAssetId: assetId } : media),
      })),
      workTasks: (current.workTasks ?? []).map((task) => ({
        ...task,
        media: (task.media ?? []).map((media) => media.id === item.sourceId ? { ...media, cloudAssetId: assetId } : media),
      })),
      reminders: (current.reminders ?? []).map((reminder) => ({
        ...reminder,
        media: (reminder.media ?? []).map((media) => media.id === item.sourceId ? { ...media, cloudAssetId: assetId } : media),
      })),
    }));
    return;
  }

  const raw = await loadPortfolioStudioState();
  if (!raw) return;
  const snapshot = hydrateProjectSnapshot(raw, getDB());
  const [kind, ...idParts] = item.sourceId.split(":");
  const sourceId = idParts.join(":");
  if (kind === "library") {
    snapshot.lib = snapshot.lib.map((asset) => asset.id === sourceId ? { ...asset, cloudAssetId: assetId } : asset);
  } else if (kind === "block") {
    snapshot.pages = snapshot.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => block.id === sourceId && block.k === "img" ? { ...block, cloudAssetId: assetId } : block),
    }));
  }
  await savePortfolioStudioState(snapshot);
}

export type LocalMigrationProgress = {
  index: number;
  total: number;
  item: LocalMigrationItem;
  stage: "checking" | "uploading" | "saving" | "verified" | "failed" | "skipped" | "metadata-pending";
  upload?: PortfolioUploadProgress;
};

export type LocalMigrationResult = {
  verified: number;
  skipped: number;
  failed: number;
  metadataPending: number;
  stopped: boolean;
};

/**
 * Upload a read-only inventory sequentially. Each completed item is checkpointed
 * in a separate IndexedDB database, so reloads and retries never alter source data.
 */
async function loadLocalMigrationDataUrl(item: LocalMigrationItem): Promise<string> {
  if (item.source === "studio-media") {
    const mediaDb = await openDatabase(MEDIA_DB);
    if (mediaDb) {
      try {
        const result = await readMediaBlobValue(mediaDb, item.sourceId);
        if (typeof result.value === "string" && parseDataUrl(result.value)) return result.value;
      } finally {
        mediaDb.close();
      }
    }
    const current = getDB();
    const media = [
      ...current.projects.flatMap((project) => project.media ?? []),
      ...(current.workTasks ?? []).flatMap((task) => task.media ?? []),
      ...(current.reminders ?? []).flatMap((reminder) => reminder.media ?? []),
    ].find((entry) => entry.id === item.sourceId);
    if (media?.dataUrl && parseDataUrl(media.dataUrl)) return media.dataUrl;
    throw new Error("The original local media blob is no longer available. Rescan the local library.");
  }

  const snapshot = await readStudioSnapshot();
  if (!snapshot) throw new Error("The Portfolio Studio snapshot is no longer available. Rescan the local library.");
  const [kind, ...idParts] = item.sourceId.split(":");
  const sourceId = idParts.join(":");
  const value = kind === "library"
    ? snapshot.lib?.find((asset) => asset.id === sourceId)?.src
    : kind === "block"
      ? snapshot.pages?.flatMap((page) => page.blocks ?? []).find((block) => block.id === sourceId && block.k === "img")?.src
      : undefined;
  if (typeof value !== "string" || !parseDataUrl(value)) {
    throw new Error("The original Portfolio Studio image is no longer available. Rescan the local library.");
  }
  return value;
}

export async function verifyLocalMigrationAsset(
  metadata: PortfolioMetadataClient,
  assetId: string,
  expected: { sizeBytes: number; name: string; sha256?: string },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const result = await metadata.getAssetById(assetId, "original");
  if (
    result.asset.id !== assetId ||
    result.asset.processing_status !== "ready" ||
    result.asset.size_bytes !== expected.sizeBytes ||
    !result.asset.mime_type
  ) {
    throw new Error("Uploaded asset metadata is not ready or does not match the expected size.");
  }
  const response = await fetcher(result.signedUrl, { method: "GET", cache: "no-store" });
  if (!response.ok) throw new Error("Uploaded R2 object is not readable (HTTP " + response.status + ").");
  const blob = await response.blob();
  const contentType = (response.headers.get("content-type") || blob.type || "").split(";")[0]!.trim().toLowerCase();
  if (
    blob.size !== expected.sizeBytes ||
    contentType !== result.asset.mime_type.toLowerCase()
  ) {
    throw new Error("Uploaded R2 object size or MIME type does not match its owner-scoped metadata.");
  }
  if (expected.sha256) {
    const actualSha256 = await getPortfolioFileSha256(
      new File([blob], expected.name, { type: contentType }),
    );
    if (actualSha256 && actualSha256 !== expected.sha256) {
      throw new Error("Uploaded R2 object checksum does not match the local source.");
    }
  }
}

export async function migrateLocalPortfolioInventory(
  inventory: LocalMigrationInventory,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: LocalMigrationProgress) => void;
    onVerified?: (item: LocalMigrationItem, assetId: string) => void | Promise<void>;
  } = {},
): Promise<LocalMigrationResult> {
  const session = getSupabaseSession();
  if (!session?.accessToken || !session.user.id) {
    throw new Error("Sign in to Cloud Sync before migrating local portfolio media.");
  }
  const getOwnerScopedToken = async () => {
    const active = getSupabaseSession();
    return active?.accessToken && active.user.id === session.user.id ? active.accessToken : null;
  };

  const lockManager = (navigator as Navigator & {
    locks?: {
      request<T>(
        name: string,
        options: { mode: "exclusive"; ifAvailable: true },
        callback: (lock: unknown | null) => Promise<T>,
      ): Promise<T>;
    };
  }).locks;
  if (!lockManager?.request) {
    throw new Error("This browser does not support safe concurrent local-media migration locking.");
  }

  return lockManager.request(
    "rvd:local-portfolio-media-migration:" + session.user.id,
    { mode: "exclusive", ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("A local-media migration is already running in another tab.");
      const journalPrefix = session.user.id + ":v1:";
      const checkpoints = new Map(
        (await listLocalMigrationCheckpoints())
          .filter((checkpoint) => checkpoint.key.startsWith(journalPrefix))
          .map((checkpoint) => [checkpoint.key, checkpoint]),
      );
      const metadata = new PortfolioMetadataClient(getOwnerScopedToken);
      const result: LocalMigrationResult = {
        verified: 0,
        skipped: 0,
        failed: 0,
        metadataPending: 0,
        stopped: false,
      };

      for (let index = 0; index < inventory.items.length; index += 1) {
        if (options.signal?.aborted) {
          result.stopped = true;
          break;
        }

        const item = inventory.items[index]!;
        const journalKey = journalPrefix + item.key;
        const prior = checkpoints.get(journalKey);
        let pendingAssetId = prior?.assetId;
        let pendingSha256 = prior?.sha256;
        let pendingMultipart = prior?.multipart;
        try {
          options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "checking" });

          if (prior?.status === "verified") {
            if (!prior.assetId) throw new Error("The verified checkpoint has no cloud asset ID.");
            await verifyLocalMigrationAsset(metadata, prior.assetId, {
              sizeBytes: prior.sizeBytes,
              name: item.name,
              ...(prior.sha256 ? { sha256: prior.sha256 } : {}),
            });
            await options.onVerified?.(item, prior.assetId);
            result.skipped += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "skipped" });
            continue;
          }

          if (prior?.status === "metadata-pending" && prior.metadata) {
            if (!prior.objectKey) throw new Error("The pending upload has no recorded R2 object key.");
            const storage = new CloudflareR2Storage(getOwnerScopedToken);
            const object = await storage.headObject(prior.objectKey);
            if (object.sizeBytes !== prior.sizeBytes) {
              throw new Error("The pending R2 object failed its size verification.");
            }
            let assetId = prior.assetId;
            try {
              const existing = await metadata.getAssetById(prior.assetId || "", "original");
              if (existing.asset.id !== prior.assetId) throw new Error("Asset metadata identity mismatch.");
            } catch {
              const saved = await retryPortfolioMetadataSave(prior.metadata, session.user.id);
              assetId = saved.id;
            }
            if (!assetId) throw new Error("The pending upload has no stable asset ID.");
            await verifyLocalMigrationAsset(metadata, assetId, {
              sizeBytes: prior.sizeBytes,
              name: item.name,
              ...(prior.metadata.sha256 ? { sha256: prior.metadata.sha256 } : {}),
            });
            await saveLocalMigrationCheckpoint({
              key: journalKey,
              source: item.source,
              sourceId: item.sourceId,
              status: "verified",
              assetId,
              ...(prior.metadata.sha256 ? { sha256: prior.metadata.sha256 } : {}),
              sizeBytes: item.sizeBytes,
              objectKey: prior.objectKey,
            });
            await options.onVerified?.(item, assetId);
            result.verified += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "verified" });
            continue;
          }

          const dataUrl = await loadLocalMigrationDataUrl(item);
          const file = dataUrlToFile(dataUrl, item.name);
          if (file.size !== item.sizeBytes) throw new Error("The local source changed after inventory. Rescan before migrating this file.");
          // Full-file SHA-256 is intentionally bounded to avoid duplicating very large
          // originals in memory. Large assets use a sampled fingerprint for safe
          // multipart session matching and skip cross-asset SHA deduplication.
          const sha256 = await getPortfolioFileSha256(file);
          pendingSha256 = sha256;
          const existing = sha256 ? await metadata.findAssetBySha256(sha256) : null;

          if (existing) {
            if (existing.size_bytes !== file.size || !existing.original_key) {
              throw new Error("A matching SHA-256 record has inconsistent size or no original object key; migration was stopped to avoid unsafe reuse.");
            }
            const storage = new CloudflareR2Storage(getOwnerScopedToken);
            const object = await storage.headObject(existing.original_key);
            if (object.sizeBytes !== file.size) {
              throw new Error("The matching R2 object is missing or has an unexpected size.");
            }
            await verifyLocalMigrationAsset(metadata, existing.id, {
              sizeBytes: file.size,
              name: item.name,
              ...(sha256 ? { sha256 } : {}),
            });
            await saveLocalMigrationCheckpoint({
              key: journalKey,
              source: item.source,
              sourceId: item.sourceId,
              status: "verified",
              assetId: existing.id,
              ...(sha256 ? { sha256 } : {}),
              sizeBytes: file.size,
              objectKey: existing.original_key,
            });
            await options.onVerified?.(item, existing.id);
            result.verified += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "verified" });
            continue;
          }

          pendingAssetId = prior?.assetId ?? crypto.randomUUID();
          await saveLocalMigrationCheckpoint({
            key: journalKey,
            source: item.source,
            sourceId: item.sourceId,
            status: "uploading",
            assetId: pendingAssetId,
            ...(sha256 ? { sha256 } : {}),
            sizeBytes: file.size,
            ...(pendingMultipart ? { multipart: pendingMultipart } : {}),
          });
          const uploaded = await uploadFileToPortfolioLibrary(file, (upload) => {
            options.onProgress?.({
              index: index + 1,
              total: inventory.items.length,
              item,
              stage: upload.stage === "saving" ? "saving" : "uploading",
              upload,
            });
          }, pendingAssetId, {
            ...(pendingMultipart ? { resume: pendingMultipart } : {}),
            onCheckpoint: async (multipart) => {
              pendingMultipart = multipart;
              await saveLocalMigrationCheckpoint({
                key: journalKey,
                source: item.source,
                sourceId: item.sourceId,
                status: "uploading",
                assetId: pendingAssetId!,
                ...(sha256 ? { sha256 } : {}),
                sizeBytes: file.size,
                multipart,
              });
            },
          }, session.user.id);

          if (uploaded.status === "metadata-pending") {
            await saveLocalMigrationCheckpoint({
              key: journalKey,
              source: item.source,
              sourceId: item.sourceId,
              status: "metadata-pending",
              assetId: uploaded.metadata.id,
              ...(uploaded.metadata.sha256 ? { sha256: uploaded.metadata.sha256 } : {}),
              sizeBytes: file.size,
              metadata: uploaded.metadata,
              objectKey: uploaded.objectKey,
              error: uploaded.error,
            });
            result.metadataPending += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "metadata-pending" });
            continue;
          }

          await verifyLocalMigrationAsset(metadata, uploaded.asset.id, {
            sizeBytes: file.size,
            name: item.name,
            ...(sha256 ? { sha256 } : {}),
          });
          await saveLocalMigrationCheckpoint({
            key: journalKey,
            source: item.source,
            sourceId: item.sourceId,
            status: "verified",
            assetId: uploaded.asset.id,
            ...(sha256 ? { sha256 } : {}),
            sizeBytes: file.size,
            ...(uploaded.asset.original_key ? { objectKey: uploaded.asset.original_key } : {}),
          });
          await options.onVerified?.(item, uploaded.asset.id);
          result.verified += 1;
          options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "verified" });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Local media migration failed.";
          if (prior?.status === "verified") {
            // Keep the previous successful checkpoint intact; a failed re-verification is not success.
            result.failed += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "failed" });
            continue;
          }
          if (prior?.status === "metadata-pending" && prior.metadata && prior.objectKey) {
            await saveLocalMigrationCheckpoint({
              key: journalKey,
              source: item.source,
              sourceId: item.sourceId,
              status: "metadata-pending",
              ...(prior.assetId ? { assetId: prior.assetId } : {}),
              ...(prior.sha256 ? { sha256: prior.sha256 } : {}),
              sizeBytes: prior.sizeBytes,
              metadata: prior.metadata,
              objectKey: prior.objectKey,
              error: message,
            });
            result.metadataPending += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "metadata-pending" });
          } else {
            await saveLocalMigrationCheckpoint({
              key: journalKey,
              source: item.source,
              sourceId: item.sourceId,
              status: "failed",
              ...(pendingAssetId ? { assetId: pendingAssetId } : {}),
              ...(pendingSha256 ? { sha256: pendingSha256 } : {}),
              sizeBytes: item.sizeBytes,
              ...(pendingMultipart ? { multipart: pendingMultipart } : {}),
              error: message,
            });
            result.failed += 1;
            options.onProgress?.({ index: index + 1, total: inventory.items.length, item, stage: "failed" });
          }
        }
      }

      return result;
    },
  );
}
