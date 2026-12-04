export type StorageObjectMetadata = {
  key: string;
  sizeBytes: number;
  etag?: string | null;
  contentType?: string | null;
};

export type UploadAuthorization = {
  objectKey: string;
  uploadUrl: string;
  method: "PUT";
  requiredHeaders: Record<string, string>;
  expiresInSeconds: number;
};

export interface PortfolioObjectStorage {
  createUpload(input: {
    assetId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    sha256?: string;
  }): Promise<UploadAuthorization>;
  uploadAuthorized(input: {
    authorization: UploadAuthorization;
    file: Blob;
    signal?: AbortSignal;
  }): Promise<void>;
  verifyUpload(input: {
    assetId: string;
    objectKey: string;
    expectedSizeBytes: number;
  }): Promise<StorageObjectMetadata>;
  getSignedReadUrl(key: string, expiresInSeconds?: number): Promise<string>;
  getSignedUploadUrl(input: {
    assetId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<UploadAuthorization>;
  deleteObject(key: string): Promise<void>;
  headObject(key: string): Promise<StorageObjectMetadata>;
  copyObject(sourceKey: string, destinationKey: string): Promise<StorageObjectMetadata>;
}

export type PortfolioStorageStatus = {
  /** R2 account, bucket, and access credentials are present and syntactically valid. */
  configured: boolean;
  /** Supabase URL and anon key are present; this does not validate the project or session. */
  supabaseConfigured: boolean;
  /** Both R2 and Supabase environment configuration values are present. */
  ready: boolean;
  provider: "cloudflare-r2";
  maxSingleUploadBytes: number;
  signedUrlTtlSeconds: number;
};
