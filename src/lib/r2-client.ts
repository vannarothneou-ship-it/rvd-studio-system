import type {
  PortfolioObjectStorage,
  PortfolioStorageStatus,
  StorageObjectMetadata,
  UploadAuthorization,
} from "./media-storage";

type R2ApiResponse<T> = { ok: true } & T;
type TokenProvider = () => Promise<string | null>;

export class R2StorageError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "R2StorageError";
  }
}

export class CloudflareR2Storage implements PortfolioObjectStorage {
  constructor(
    private readonly getAccessToken: TokenProvider,
    private readonly endpoint = "/api/portfolio-storage",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async request<T>(payload?: unknown): Promise<T> {
    const token = await this.getAccessToken();
    if (!token) throw new R2StorageError("Sign in before accessing portfolio storage.", 401);
    const response = await this.fetcher(this.endpoint, {
      method: payload ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(payload ? { "content-type": "application/json" } : {}),
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const body = await response.json().catch(() => null) as
      | ({ ok?: boolean; error?: string } & Record<string, unknown>)
      | null;
    if (!response.ok || !body?.ok) {
      throw new R2StorageError(
        typeof body?.error === "string" ? body.error : "Portfolio storage request failed.",
        response.status,
      );
    }
    return body as T;
  }

  async getStatus(): Promise<PortfolioStorageStatus> {
    return this.request<PortfolioStorageStatus>();
  }

  async createUpload(input: {
    assetId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    sha256?: string;
  }): Promise<UploadAuthorization> {
    const result = await this.request<R2ApiResponse<UploadAuthorization>>({
      action: "createUpload",
      ...input,
    });
    return {
      objectKey: result.objectKey,
      uploadUrl: result.uploadUrl,
      method: result.method,
      requiredHeaders: result.requiredHeaders,
      expiresInSeconds: result.expiresInSeconds,
    };
  }

  async getSignedUploadUrl(input: {
    assetId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<UploadAuthorization> {
    return this.createUpload(input);
  }

  async uploadAuthorized(input: {
    authorization: UploadAuthorization;
    file: Blob;
    signal?: AbortSignal;
  }): Promise<void> {
    const response = await this.fetcher(input.authorization.uploadUrl, {
      method: input.authorization.method,
      headers: input.authorization.requiredHeaders,
      body: input.file,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (!response.ok) {
      throw new R2StorageError(
        `Direct upload failed with status ${response.status}.`,
        response.status,
      );
    }
  }

  async verifyUpload(input: {
    assetId: string;
    objectKey: string;
    expectedSizeBytes: number;
  }): Promise<StorageObjectMetadata> {
    const result = await this.request<{
      objectKey: string;
      sizeBytes: number;
      etag?: string | null;
      contentType?: string | null;
    }>({ action: "completeUpload", ...input });
    return {
      key: result.objectKey,
      sizeBytes: result.sizeBytes,
      ...(result.etag !== undefined ? { etag: result.etag } : {}),
      ...(result.contentType !== undefined ? { contentType: result.contentType } : {}),
    };
  }

  async initiateMultipart(input: {
    assetId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    fingerprint: string;
    sessionId: string;
  }): Promise<{ objectKey: string; uploadId: string; partSizeBytes: number }> {
    return this.request<{ objectKey: string; uploadId: string; partSizeBytes: number }>({
      action: "initiateMultipart",
      ...input,
    });
  }

  async signMultipartPart(input: {
    assetId: string;
    objectKey: string;
    uploadId: string;
    partNumber: number;
  }): Promise<{ url: string; method: "PUT" }> {
    return this.request<{ url: string; method: "PUT" }>({
      action: "signMultipartPart",
      ...input,
    });
  }

  async completeMultipart(input: {
    assetId: string;
    objectKey: string;
    uploadId: string;
    expectedSizeBytes: number;
    expectedFingerprint: string;
    expectedSessionId: string;
    parts: Array<{ partNumber: number; etag: string; sha256: string }>;
  }): Promise<StorageObjectMetadata> {
    const result = await this.request<{
      objectKey: string;
      sizeBytes: number;
      etag?: string | null;
      contentType?: string | null;
    }>({ action: "completeMultipart", ...input });
    return {
      key: result.objectKey,
      sizeBytes: result.sizeBytes,
      ...(result.etag !== undefined ? { etag: result.etag } : {}),
      ...(result.contentType !== undefined ? { contentType: result.contentType } : {}),
    };
  }

  async verifyMultipartObject(input: {
    assetId: string;
    objectKey: string;
    expectedSizeBytes: number;
    expectedFingerprint: string;
    expectedSessionId: string;
  }): Promise<StorageObjectMetadata> {
    const result = await this.request<{
      objectKey: string;
      sizeBytes: number;
      etag?: string | null;
      contentType?: string | null;
    }>({ action: "verifyMultipartObject", ...input });
    return {
      key: result.objectKey,
      sizeBytes: result.sizeBytes,
      ...(result.etag !== undefined ? { etag: result.etag } : {}),
      ...(result.contentType !== undefined ? { contentType: result.contentType } : {}),
    };
  }

  async abortMultipart(input: {
    assetId: string;
    objectKey: string;
    uploadId: string;
  }): Promise<void> {
    await this.request({ action: "abortMultipart", ...input });
  }

  async getSignedReadUrl(key: string, expiresInSeconds = 300): Promise<string> {
    const result = await this.request<{ url: string }>({
      action: "signRead",
      objectKey: key,
      expiresInSeconds,
    });
    return result.url;
  }

  async deleteObject(key: string): Promise<void> {
    const result = await this.request<{ url: string; method: "DELETE" }>({
      action: "signDelete",
      objectKey: key,
    });
    const response = await this.fetcher(result.url, { method: result.method });
    if (!response.ok) {
      throw new R2StorageError(`Object deletion failed with status ${response.status}.`, response.status);
    }
  }

  async headObject(key: string): Promise<StorageObjectMetadata> {
    const url = await this.request<{ url: string }>({
      action: "signHead",
      objectKey: key,
    });
    const response = await this.fetcher(url.url, { method: "HEAD" });
    if (!response.ok) throw new R2StorageError("Could not read object metadata.", response.status);
    return {
      key,
      sizeBytes: Number(response.headers.get("content-length") || 0),
      etag: response.headers.get("etag"),
      contentType: response.headers.get("content-type"),
    };
  }

  async copyObject(sourceKey: string, destinationKey: string): Promise<StorageObjectMetadata> {
    const result = await this.request<{
      key: string;
      sizeBytes: number;
      etag?: string | null;
      contentType?: string | null;
    }>({ action: "copyObject", sourceKey, destinationKey });
    return {
      key: result.key,
      sizeBytes: result.sizeBytes,
      ...(result.etag !== undefined ? { etag: result.etag } : {}),
      ...(result.contentType !== undefined ? { contentType: result.contentType } : {}),
    };
  }
}
