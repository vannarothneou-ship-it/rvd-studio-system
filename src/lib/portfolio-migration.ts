import { PortfolioDocumentsClient, type DeckAssetRelationship } from "./portfolio-documents";
import { getSupabaseSession } from "./supabase-adapter";
import { PortfolioMetadataClient } from "./portfolio-metadata";
import { isPortfolioCloudConfigured, uploadFileToPortfolioLibrary, type PortfolioUploadProgress } from "./portfolio-upload";
import type { PortfolioProjectSnapshot } from "./portfolio-studio/types";

export type PortfolioMigrationProgress = {
  current: number;
  total: number;
  fileName: string;
  stage: "checking" | "uploading" | "verifying" | "saving" | "reopening";
  upload?: PortfolioUploadProgress;
};

export type PortfolioMigrationResult = {
  snapshot: PortfolioProjectSnapshot;
  cloudDocumentId: string;
  uploadedAssets: number;
  reusedAssets: number;
};

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  if (mime === "image/avif") return "avif";
  return "jpg";
}

async function verifyCloudAsset(client: PortfolioMetadataClient, assetId: string): Promise<void> {
  const result = await client.getAssetById(assetId, "thumbnail");
  const response = await fetch(result.signedUrl);
  if (!response.ok) throw new Error("Cloud asset " + assetId + " is not readable yet (HTTP " + response.status + ").");
  const blob = await response.blob();
  if (!blob.type.toLowerCase().startsWith("image/")) {
    throw new Error("Cloud asset " + assetId + " did not return a usable image preview.");
  }
}

async function uploadOrReuseImage(
  src: string,
  label: string,
  metadata: PortfolioMetadataClient,
  onProgress: (progress: PortfolioMigrationProgress) => void,
  current: number,
  total: number,
): Promise<{ id: string; reused: boolean }> {
  if (!src.startsWith("data:image/")) {
    throw new Error("Local image '" + label + "' is not stored as a durable data URL. Keep the local document and re-import this image before migrating.");
  }
  const response = await fetch(src);
  if (!response.ok) throw new Error("Could not read local image '" + label + "'.");
  const blob = await response.blob();
  if (!blob.type.toLowerCase().startsWith("image/")) throw new Error("Local media '" + label + "' is not a supported raster image.");
  const extension = extensionForMime(blob.type.toLowerCase());
  const safeName = (label || "portfolio-image").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 100) || "portfolio-image";
  const file = new File([blob], safeName.includes(".") ? safeName : safeName + "." + extension, { type: blob.type });
  const hash = await sha256Hex(file);
  const existing = await metadata.findAssetBySha256(hash);
  if (existing) {
    await verifyCloudAsset(metadata, existing.id);
    onProgress({ current, total, fileName: file.name, stage: "verifying" });
    return { id: existing.id, reused: true };
  }

  const result = await uploadFileToPortfolioLibrary(file, (upload) => {
    onProgress({ current, total, fileName: file.name, stage: upload.stage === "saving" ? "verifying" : "uploading", upload });
  });
  if (result.status === "metadata-pending") {
    throw new Error("The original uploaded but its metadata is pending: " + result.error + ". The local document was not changed; retry migration to reuse the verified upload.");
  }
  await verifyCloudAsset(metadata, result.asset.id);
  return { id: result.asset.id, reused: false };
}

/**
 * Safely migrates a master deck without deleting or rewriting its local media.
 * Cloud asset uploads are verified before stable IDs are attached to the returned snapshot.
 * The parent document is saved and reopened before this function reports completion.
 */
export async function migratePortfolioDeckToCloud(
  snapshot: PortfolioProjectSnapshot,
  onProgress: (progress: PortfolioMigrationProgress) => void = () => undefined,
): Promise<PortfolioMigrationResult> {
  if (!(await isPortfolioCloudConfigured())) {
    throw new Error("Cloudflare R2 is not configured and verified for this account.");
  }
  if (snapshot.st.bgm === "image" && snapshot.st.bgSrc) {
    throw new Error("The deck has a local image background. Migrate it to a cloud asset before continuing.");
  }

  const metadata = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
  const documents = new PortfolioDocumentsClient(async () => getSupabaseSession()?.accessToken ?? null);
  const sourceBySrc = new Map<string, string>();
  const imageSources = new Map<string, string>();

  for (const item of snapshot.lib) {
    if (item.cloudAssetId) sourceBySrc.set(item.src, item.cloudAssetId);
    else if (item.src) imageSources.set(item.src, item.label || item.id);
  }
  for (const page of snapshot.pages) {
    for (const block of page.blocks) {
      if (block.k !== "img") continue;
      if (block.cloudAssetId && block.src) sourceBySrc.set(block.src, block.cloudAssetId);
      else if (!block.cloudAssetId && block.src) imageSources.set(block.src, block.t || "portfolio-image");
    }
  }

  const total = imageSources.size;
  let current = 0;
  let uploadedAssets = 0;
  let reusedAssets = 0;
  for (const [src, label] of imageSources) {
    current += 1;
    onProgress({ current, total, fileName: label, stage: "checking" });
    const result = await uploadOrReuseImage(src, label, metadata, onProgress, current, total);
    sourceBySrc.set(src, result.id);
    if (result.reused) reusedAssets += 1;
    else uploadedAssets += 1;
  }

  const lib = snapshot.lib.map((item) => ({
    ...item,
    cloudAssetId: item.cloudAssetId || sourceBySrc.get(item.src),
  }));
  const pages = snapshot.pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => ({
      ...block,
      ...(block.k === "img" && !block.cloudAssetId && block.src && sourceBySrc.has(block.src)
        ? { cloudAssetId: sourceBySrc.get(block.src) }
        : {}),
    })),
  }));

  const migrated: PortfolioProjectSnapshot = { ...snapshot, lib, pages };
  const relationshipMap = new Map<string, DeckAssetRelationship>();
  for (const item of lib) {
    if (item.cloudAssetId) relationshipMap.set(item.cloudAssetId, { assetId: item.cloudAssetId, role: "content", slideConfig: { source: "library" } });
  }
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    for (const block of pages[pageIndex]!.blocks) {
      if (block.k === "img" && block.cloudAssetId && !relationshipMap.has(block.cloudAssetId)) {
        relationshipMap.set(block.cloudAssetId, { assetId: block.cloudAssetId, role: "content", slideConfig: { pageIndex, blockId: block.id } });
      }
    }
  }

  const cloudLib = lib.map(({ src: _localPreview, ...item }) => ({ ...item, src: "" }));
  const cloudPages = pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => {
      if (block.k !== "img") return block;
      const { src: _localPreview, ...stableBlock } = block;
      return stableBlock;
    }),
  }));
  const { bgSrc: _localBackground, ...stableStyle } = migrated.st;
  const documentData = { ...migrated, st: stableStyle, lib: cloudLib, pages: cloudPages };

  onProgress({ current: total, total, fileName: migrated.info.doctitle || "Portfolio deck", stage: "saving" });
  const cloudDocumentId = await documents.saveDeck({
    id: migrated.cloudDocumentId ?? null,
    title: migrated.info.doctitle.trim() || "RothVan Portfolio Deck",
    description: migrated.info.about || "",
    documentVersion: 1,
    documentData,
    assets: Array.from(relationshipMap.values()),
  });

  onProgress({ current: total, total, fileName: migrated.info.doctitle || "Portfolio deck", stage: "reopening" });
  const reopened = await documents.getDeck(cloudDocumentId);
  const reopenedData = reopened.document_data as Partial<PortfolioProjectSnapshot>;
  if (reopened.id !== cloudDocumentId || !Array.isArray(reopenedData.pages) || !Array.isArray(reopenedData.lib)) {
    throw new Error("Cloud document reopen verification failed. The original local document has been preserved.");
  }

  return {
    snapshot: { ...migrated, cloudDocumentId },
    cloudDocumentId,
    uploadedAssets,
    reusedAssets,
  };
}
