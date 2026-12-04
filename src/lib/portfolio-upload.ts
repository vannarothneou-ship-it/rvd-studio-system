import { getSupabaseSession } from "./supabase-adapter";
import { CloudflareR2Storage, R2StorageError } from "./r2-client";
import {
  PortfolioMetadataClient,
  type CreatePortfolioAssetInput,
  type PortfolioAsset,
} from "./portfolio-metadata";

const MAX_PORTFOLIO_FILE_BYTES = 250 * 1024 * 1024;
// WebCrypto digest() requires the complete input buffer. Avoid a second full-size
// allocation for large design files; their R2 upload is still verified by HEAD size.
const MAX_IN_MEMORY_HASH_BYTES = 32 * 1024 * 1024;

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

export async function getPortfolioFileSha256(file: File): Promise<string | undefined> {
  // Keep hashing bounded: arrayBuffer() duplicates the complete file in memory.
  // Large originals remain uploadable and are verified by object key + exact size.
  if (file.size > MAX_IN_MEMORY_HASH_BYTES) return undefined;
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "upload";
  const clean = base.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 160);
  return clean || "upload";
}

function fileMimeType(file: File): string {
  if (file.type.trim()) return file.type.trim().toLowerCase();
  const extension = file.name.split(".").pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    ai: "application/illustrator",
    eps: "application/postscript",
    psd: "application/vnd.adobe.photoshop",
    pdf: "application/pdf",
    dxf: "application/octet-stream",
    dwg: "application/octet-stream",
    cad: "application/octet-stream",
    zip: "application/zip",
  };
  return (extension && byExtension[extension]) || "application/octet-stream";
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


const MULTIPART_THRESHOLD_BYTES = 64 * 1024 * 1024;
const MULTIPART_PART_SIZE_BYTES = 16 * 1024 * 1024;
const MULTIPART_CONCURRENCY = 3;
const FINGERPRINT_SAMPLE_BYTES = 64 * 1024;

export type MultipartUploadCheckpoint = {
  assetId: string;
  objectKey: string;
  uploadId: string;
  sessionId: string;
  partSizeBytes: number;
  fileName: string;
  sizeBytes: number;
  fingerprint: string;
  completedParts: Array<{ partNumber: number; etag: string; sha256: string }>;
  createdAt: string;
};

export type MultipartUploadOptions = {
  resume?: MultipartUploadCheckpoint;
  onCheckpoint?: (checkpoint: MultipartUploadCheckpoint) => void | Promise<void>;
};

/** Stable bounded fingerprint: metadata plus the first and last 64 KiB. */
async function sha256Blob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createMultipartFileFingerprint(file: File): Promise<string> {
  const first = file.slice(0, Math.min(FINGERPRINT_SAMPLE_BYTES, file.size));
  const lastStart = Math.max(first.size, file.size - FINGERPRINT_SAMPLE_BYTES);
  const last = file.slice(lastStart, file.size);
  const prefix = new TextEncoder().encode([file.name, file.type, String(file.size)].join("\\0"));
  const sample = new Uint8Array(prefix.byteLength + first.size + last.size);
  sample.set(prefix, 0);
  sample.set(new Uint8Array(await first.arrayBuffer()), prefix.byteLength);
  sample.set(new Uint8Array(await last.arrayBuffer()), prefix.byteLength + first.size);
  const digest = await crypto.subtle.digest("SHA-256", sample);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function uploadMultipartPart(
  url: string,
  file: Blob,
  onProgress: (loaded: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new R2StorageError("Multipart part upload failed with status " + xhr.status + ".", xhr.status));
        return;
      }
      const etag = xhr.getResponseHeader("ETag")?.replace(/^"|"$/g, "");
      if (!etag) {
        reject(new Error("R2 did not expose the uploaded part ETag. Check the bucket CORS ExposeHeaders setting includes ETag."));
        return;
      }
      resolve(etag);
    };
    xhr.onerror = () => reject(new R2StorageError("Network error during multipart upload.", 0));
    xhr.onabort = () => reject(new R2StorageError("Multipart upload was cancelled.", 0));
    xhr.send(file);
  });
}

async function uploadMultipartParts(
  storage: CloudflareR2Storage,
  input: {
    assetId: string;
    objectKey: string;
    uploadId: string;
    file: File;
    partSizeBytes: number;
    completedParts: Array<{ partNumber: number; etag: string; sha256: string }>;
    onPartComplete: (part: { partNumber: number; etag: string; sha256: string }) => Promise<void>;
  },
  onProgress: (loaded: number) => void,
): Promise<Array<{ partNumber: number; etag: string; sha256: string }>> {
  const count = Math.ceil(input.file.size / input.partSizeBytes);
  const loadedByPart = new Array<number>(count).fill(0);
  const completed = new Array<{ partNumber: number; etag: string; sha256: string }>(count);
  // Re-hash each previously completed part from the local source before reusing
  // its ETag. This prevents mixing bytes from a changed local source after reload.
  for (const part of input.completedParts) {
    if (!/^[a-f0-9]{64}$/i.test(part.sha256)) continue;
    const start = (part.partNumber - 1) * input.partSizeBytes;
    const end = Math.min(input.file.size, start + input.partSizeBytes);
    const currentHash = await sha256Blob(input.file.slice(start, end));
    if (currentHash !== part.sha256) continue;
    completed[part.partNumber - 1] = part;
    loadedByPart[part.partNumber - 1] = end - start;
  }
  let nextPart = 0;
  const report = () => onProgress(loadedByPart.reduce((sum, value) => sum + value, 0));

  const worker = async () => {
    while (true) {
      const index = nextPart++;
      if (index >= count) return;
      const partNumber = index + 1;
      if (completed[index]) continue;
      const start = index * input.partSizeBytes;
      const end = Math.min(input.file.size, start + input.partSizeBytes);
      const blob = input.file.slice(start, end);
      const partSha256 = await sha256Blob(blob);
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const signed = await storage.signMultipartPart({
            assetId: input.assetId,
            objectKey: input.objectKey,
            uploadId: input.uploadId,
            partNumber,
          });
          loadedByPart[index] = 0;
          report();
          const etag = await uploadMultipartPart(signed.url, blob, (loaded) => {
            loadedByPart[index] = Math.min(blob.size, loaded);
            report();
          });
          loadedByPart[index] = blob.size;
          completed[index] = { partNumber, etag, sha256: partSha256 };
          await input.onPartComplete(completed[index]!);
          report();
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          loadedByPart[index] = 0;
          report();
        }
      }
      if (lastError) throw lastError;
    }
  };

  const results = await Promise.allSettled(
    Array.from({ length: Math.min(MULTIPART_CONCURRENCY, count) }, () => worker()),
  );
  const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failed) throw failed.reason;
  return completed.filter((part): part is { partNumber: number; etag: string; sha256: string } => Boolean(part));
}


export async function isPortfolioCloudConfigured(): Promise<boolean> {
  const token = getSupabaseSession()?.accessToken;
  if (!token) return false;
  try {
    const storage = new CloudflareR2Storage(async () => getSupabaseSession()?.accessToken ?? null);
    // Uploads need both R2 credentials and Supabase server configuration:
    // the object alone is not enough if its metadata cannot be saved under RLS.
    return (await storage.getStatus()).ready;
  } catch {
    return false;
  }
}

export async function uploadFileToPortfolioLibrary(
  file: File,
  onProgress: (progress: PortfolioUploadProgress) => void,
  stableAssetId?: string,
  multipartOptions: MultipartUploadOptions = {},
  expectedOwnerId?: string,
): Promise<PortfolioUploadResult> {
  if (file.size <= 0) throw new Error("The selected file is empty.");
  if (file.size > MAX_PORTFOLIO_FILE_BYTES) {
    throw new Error("Files must be 250 MB or smaller.");
  }
  const initialSession = getSupabaseSession();
  if (
    !initialSession?.accessToken ||
    (expectedOwnerId && initialSession.user.id !== expectedOwnerId)
  ) {
    throw new Error("Sign in to the same cloud account before uploading to the portfolio library.");
  }
  const getOwnerScopedToken = async () => {
    const session = getSupabaseSession();
    return session?.accessToken && (!expectedOwnerId || session.user.id === expectedOwnerId)
      ? session.accessToken
      : null;
  };

  const storage = new CloudflareR2Storage(getOwnerScopedToken);
  const metadataClient = new PortfolioMetadataClient(getOwnerScopedToken);
  const assetId = stableAssetId || crypto.randomUUID();
  const mimeType = fileMimeType(file);
  const fileName = safeFileName(file.name);
  const sha256 = await getPortfolioFileSha256(file);
  onProgress({ fileName: file.name, loaded: 0, total: file.size, percent: 0, stage: "authorizing" });

  let verified: { key: string; sizeBytes: number; etag?: string | null; contentType?: string | null };

  if (file.size >= MULTIPART_THRESHOLD_BYTES) {
    const fingerprint = await createMultipartFileFingerprint(file);
    const saved = multipartOptions.resume;
    const resumeMatches = saved
      && saved.assetId === assetId
      && saved.fileName === file.name
      && saved.sizeBytes === file.size
      && saved.fingerprint === fingerprint
      && typeof saved.objectKey === "string"
      && saved.objectKey.length > 0
      && typeof saved.uploadId === "string"
      && saved.uploadId.length > 0
      && typeof saved.sessionId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.sessionId)
      && saved.partSizeBytes === MULTIPART_PART_SIZE_BYTES
      && Array.isArray(saved.completedParts);
    const sessionId = resumeMatches ? saved.sessionId : crypto.randomUUID();
    let multipart = resumeMatches
      ? {
          objectKey: saved.objectKey,
          uploadId: saved.uploadId,
          partSizeBytes: saved.partSizeBytes,
        }
      : null;

    if (saved && !resumeMatches) {
      await storage.abortMultipart({
        assetId: saved.assetId,
        objectKey: saved.objectKey,
        uploadId: saved.uploadId,
      }).catch(() => undefined);
    }
    if (!multipart) {
      multipart = await storage.initiateMultipart({
        assetId,
        fileName,
        contentType: mimeType,
        sizeBytes: file.size,
        fingerprint,
        sessionId,
      });
    }

    const partCount = Math.ceil(file.size / multipart.partSizeBytes);
    const completedParts = resumeMatches
      ? saved.completedParts.filter((part) =>
          Number.isInteger(part.partNumber)
          && part.partNumber >= 1
          && part.partNumber <= partCount
          && typeof part.etag === "string"
          && part.etag.length > 0
          && typeof part.sha256 === "string"
          && /^[a-f0-9]{64}$/i.test(part.sha256),
        )
      : [];
    let checkpointChain = Promise.resolve();
    let hasDurableCheckpoint = Boolean(resumeMatches);
    const persistCheckpoint = (parts: Array<{ partNumber: number; etag: string; sha256: string }>) => {
      if (!multipartOptions.onCheckpoint) return Promise.resolve();
      const checkpoint: MultipartUploadCheckpoint = {
        assetId,
        objectKey: multipart!.objectKey,
        uploadId: multipart!.uploadId,
        sessionId,
        partSizeBytes: multipart!.partSizeBytes,
        fileName: file.name,
        sizeBytes: file.size,
        fingerprint,
        completedParts: [...parts].sort((a, b) => a.partNumber - b.partNumber),
        createdAt: resumeMatches ? saved.createdAt : new Date().toISOString(),
      };
      checkpointChain = checkpointChain.then(async () => {
        await multipartOptions.onCheckpoint!(checkpoint);
        hasDurableCheckpoint = true;
      });
      return checkpointChain;
    };

    try {
      await persistCheckpoint(completedParts);
      const parts = await uploadMultipartParts(storage, {
        assetId,
        objectKey: multipart.objectKey,
        uploadId: multipart.uploadId,
        file,
        partSizeBytes: multipart.partSizeBytes,
        completedParts,
        onPartComplete: async (part) => {
          const existingIndex = completedParts.findIndex((entry) => entry.partNumber === part.partNumber);
          if (existingIndex >= 0) completedParts[existingIndex] = part;
          else completedParts.push(part);
          await persistCheckpoint(completedParts);
        },
      }, (loaded) => onProgress({
        fileName: file.name,
        loaded,
        total: file.size,
        percent: Math.min(99, Math.round((loaded / file.size) * 100)),
        stage: "uploading",
      }));
      onProgress({ fileName: file.name, loaded: file.size, total: file.size, percent: 100, stage: "verifying" });
      if (resumeMatches && parts.length === partCount) {
        try {
          verified = await storage.verifyMultipartObject({
            assetId,
            objectKey: multipart.objectKey,
            expectedSizeBytes: file.size,
            expectedFingerprint: fingerprint,
            expectedSessionId: sessionId,
          });
        } catch (error) {
          if (!(error instanceof R2StorageError) || error.status !== 404) throw error;
          verified = await storage.completeMultipart({
            assetId,
            objectKey: multipart.objectKey,
            uploadId: multipart.uploadId,
            expectedSizeBytes: file.size,
            expectedFingerprint: fingerprint,
            expectedSessionId: sessionId,
            parts,
          });
        }
      } else {
        verified = await storage.completeMultipart({
          assetId,
          objectKey: multipart.objectKey,
          uploadId: multipart.uploadId,
          expectedSizeBytes: file.size,
          expectedFingerprint: fingerprint,
          expectedSessionId: sessionId,
          parts,
        });
      }
    } catch (error) {
      // Keep the multipart session and completed-part journal for a later resume.
      // For callers without a durable journal, abort to avoid abandoned sessions.
      if (!hasDurableCheckpoint) {
        await storage.abortMultipart({
          assetId,
          objectKey: multipart.objectKey,
          uploadId: multipart.uploadId,
        }).catch(() => undefined);
      }
      throw error;
    }
  } else {
    let authorization: Awaited<ReturnType<typeof storage.createUpload>> | null = null;
    let uploadError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      authorization = await storage.createUpload({
        assetId,
        fileName,
        contentType: mimeType,
        sizeBytes: file.size,
        ...(sha256 ? { sha256 } : {}),
      });
      onProgress({ fileName: file.name, loaded: 0, total: file.size, percent: 0, stage: "uploading" });
      try {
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
        uploadError = null;
        break;
      } catch (error) {
        uploadError = error;
        if (attempt === 0) {
          onProgress({ fileName: file.name, loaded: 0, total: file.size, percent: 0, stage: "authorizing" });
        }
      }
    }
    if (uploadError || !authorization) {
      throw uploadError instanceof Error ? uploadError : new Error("Upload failed after retry.");
    }
    onProgress({ fileName: file.name, loaded: file.size, total: file.size, percent: 100, stage: "verifying" });
    verified = await storage.verifyUpload({
      assetId,
      objectKey: authorization.objectKey,
      expectedSizeBytes: file.size,
    });
  }

  const metadata: CreatePortfolioAssetInput = {
    id: assetId,
    originalName: file.name.slice(0, 512),
    title: file.name.replace(/\\.[^.]+$/, "").slice(0, 240),
    mimeType,
    extension: file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().slice(0, 24) : "",
    sizeBytes: verified.sizeBytes,
    ...(sha256 ? { sha256 } : {}),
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
  expectedOwnerId?: string,
): Promise<PortfolioAsset> {
  const getOwnerScopedToken = async () => {
    const session = getSupabaseSession();
    return session?.accessToken && (!expectedOwnerId || session.user.id === expectedOwnerId)
      ? session.accessToken
      : null;
  };
  const client = new PortfolioMetadataClient(getOwnerScopedToken);
  return client.createAsset(metadata);
}
