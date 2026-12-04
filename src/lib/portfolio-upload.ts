import { getSupabaseSession } from "./supabase-adapter";
import { CloudflareR2Storage, R2StorageError } from "./r2-client";
import {
  PortfolioMetadataClient,
  type CreatePortfolioAssetInput,
  type PortfolioAsset,
} from "./portfolio-metadata";

const MAX_PORTFOLIO_FILE_BYTES = 250 * 1024 * 1024;

export type PortfolioUploadProgress = {
  fileName: string;
  loaded: number;
  total: number;
  percent: number;
  stage: "authorizing" | "uploading" | "verifying" | "saving";
};

export type PortfolioUploadResult =
  | { status: "saved"; asset: PortfolioAsset }
  | { status: "metadata-pending"; metadata: CreatePortfolioAssetInput; objectKey: string; error: string };

function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "upload";
  const clean = base.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 160);
  return clean || "upload";
}

function fileMimeType(file: File): string {
  return file.type.trim().toLowerCase() || "application/octet-stream";
}

function uploadWithProgress(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (loaded: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = (event) => onProgress(event.loaded, event.lengthComputable ? event.total : file.size);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new R2StorageError("Direct upload failed with status " + xhr.status + ".", xhr.status));
    };
    xhr.onerror = () => reject(new R2StorageError("Network error during direct upload.", 0));
    xhr.onabort = () => reject(new R2StorageError("Upload was cancelled.", 0));
    xhr.send(file);
  });
}


export async function isPortfolioCloudConfigured(): Promise<boolean> {
  const token = getSupabaseSession()?.accessToken;
  if (!token) return false;
  try {
    const storage = new CloudflareR2Storage(async () => getSupabaseSession()?.accessToken ?? null);
    return (await storage.getStatus()).configured;
  } catch {
    return false;
  }
}

export async function uploadFileToPortfolioLibrary(
  file: File,
  onProgress: (progress: PortfolioUploadProgress) => void,
): Promise<PortfolioUploadResult> {
  if (file.size <= 0) throw new Error("The selected file is empty.");
  if (file.size > MAX_PORTFOLIO_FILE_BYTES) {
    throw new Error("Files must be 250 MB or smaller for a single upload.");
  }
  const token = getSupabaseSession()?.accessToken;
  if (!token) throw new Error("Sign in to Cloud Sync before uploading to the cloud library.");

  const storage = new CloudflareR2Storage(async () => getSupabaseSession()?.accessToken ?? null);
  const metadataClient = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
  const assetId = crypto.randomUUID();
  const mimeType = fileMimeType(file);
  const fileName = safeFileName(file.name);
  onProgress({ fileName: file.name, loaded: 0, total: file.size, percent: 0, stage: "authorizing" });

  const authorization = await storage.createUpload({
    assetId,
    fileName,
    contentType: mimeType,
    sizeBytes: file.size,
  });

  onProgress({ fileName: file.name, loaded: 0, total: file.size, percent: 0, stage: "uploading" });
  await uploadWithProgress(
    authorization.uploadUrl,
    authorization.requiredHeaders,
    file,
    (loaded, total) => onProgress({
      fileName: file.name,
      loaded,
      total,
      percent: total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0,
      stage: "uploading",
    }),
  );

  onProgress({ fileName: file.name, loaded: file.size, total: file.size, percent: 100, stage: "verifying" });
  const verified = await storage.verifyUpload({
    assetId,
    objectKey: authorization.objectKey,
    expectedSizeBytes: file.size,
  });

  const metadata: CreatePortfolioAssetInput = {
    id: assetId,
    originalName: file.name.slice(0, 512),
    title: file.name.replace(/\\.[^.]+$/, "").slice(0, 240),
    mimeType,
    extension: file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().slice(0, 24) : "",
    sizeBytes: verified.sizeBytes,
    storageProvider: "r2",
    originalKey: verified.key,
    originalEtag: verified.etag ?? null,
    visibility: "private",
    permissionStatus: "unknown",
    publicationStatus: "draft",
    featured: false,
  };

  onProgress({ fileName: file.name, loaded: file.size, total: file.size, percent: 100, stage: "saving" });
  try {
    const asset = await metadataClient.createAsset(metadata);
    return { status: "saved", asset };
  } catch (error) {
    return {
      status: "metadata-pending",
      metadata,
      objectKey: verified.key,
      error: error instanceof Error ? error.message : "Metadata save failed.",
    };
  }
}

export async function retryPortfolioMetadataSave(
  metadata: CreatePortfolioAssetInput,
): Promise<PortfolioAsset> {
  const client = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
  return client.createAsset(metadata);
}
