export type PortfolioAssetVisibility = "private" | "portfolio" | "client-specific";
export type PortfolioPermissionStatus = "unknown" | "approved" | "restricted";
export type PortfolioPublicationStatus = "draft" | "published" | "archived";

export type PortfolioAsset = {
  id: string;
  user_id: string;
  project_id: string | null;
  client_id: string | null;
  original_name: string;
  title: string;
  description: string;
  design_notes: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  page_count: number | null;
  sha256: string | null;
  storage_provider: "r2" | "indexeddb" | "supabase" | "external";
  original_key: string | null;
  preview_key: string | null;
  thumbnail_key: string | null;
  original_etag: string | null;
  visibility: PortfolioAssetVisibility;
  permission_status: PortfolioPermissionStatus;
  publication_status: PortfolioPublicationStatus;
  featured: boolean;
  industry: string;
  project_year: number | null;
  processing_status: "pending" | "processing" | "ready" | "failed";
  created_at: string;
  updated_at: string;
  uploaded_at: string;
};

export type CreatePortfolioAssetInput = {
  id: string;
  projectId?: string | null;
  clientId?: string | null;
  originalName: string;
  title?: string;
  description?: string;
  designNotes?: string;
  mimeType: string;
  extension?: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  pageCount?: number | null;
  sha256?: string | null;
  storageProvider?: "r2" | "indexeddb" | "supabase" | "external";
  originalKey?: string | null;
  originalEtag?: string | null;
  visibility?: PortfolioAssetVisibility;
  permissionStatus?: PortfolioPermissionStatus;
  publicationStatus?: PortfolioPublicationStatus;
  featured?: boolean;
  industry?: string;
  projectYear?: number | null;
};

export type UpdatePortfolioAssetInput = Partial<Pick<
  CreatePortfolioAssetInput,
  "projectId" | "clientId" | "title" | "description" | "designNotes" |
  "visibility" | "permissionStatus" | "publicationStatus" | "featured" |
  "industry" | "projectYear"
>>;

export type PortfolioAssetReadResult = {
  asset: Pick<PortfolioAsset, "id" | "title" | "original_name" | "mime_type" | "size_bytes" | "width" | "height" | "processing_status">;
  signedUrl: string;
  requestedVariant: "original" | "preview" | "thumbnail";
};

type TokenProvider = () => Promise<string | null>;

export class PortfolioMetadataError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PortfolioMetadataError";
  }
}

export class PortfolioMetadataClient {
  constructor(
    private readonly getAccessToken: TokenProvider,
    private readonly endpoint = "/api/portfolio-metadata",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async request<T>(payload: unknown): Promise<T> {
    const token = await this.getAccessToken();
    if (!token) throw new PortfolioMetadataError("Sign in to access your portfolio library.", 401);
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => null) as { ok?: boolean; error?: string; data?: T } | null;
    if (!response.ok || !body?.ok) {
      throw new PortfolioMetadataError(body?.error || "Portfolio metadata request failed.", response.status);
    }
    return body.data as T;
  }

  async listAssets(filters: { projectId?: string; clientId?: string; limit?: number; offset?: number } = {}): Promise<PortfolioAsset[]> {
    return this.request<PortfolioAsset[]>({ action: "listAssets", ...filters });
  }

  async getAssetById(
    id: string,
    variant: "original" | "preview" | "thumbnail" = "preview",
  ): Promise<PortfolioAssetReadResult> {
    return this.request<PortfolioAssetReadResult>({ action: "getAssetById", id, variant });
  }

  async findAssetBySha256(sha256: string): Promise<PortfolioAsset | null> {
    return this.request<PortfolioAsset | null>({ action: "findAssetBySha256", sha256 });
  }

  async createAsset(input: CreatePortfolioAssetInput): Promise<PortfolioAsset> {
    const rows = await this.request<PortfolioAsset[]>({ action: "createAsset", asset: input });
    if (!Array.isArray(rows) || !rows[0]) throw new PortfolioMetadataError("The portfolio asset was not returned after saving.", 502);
    return rows[0];
  }

  async updateAsset(id: string, patch: UpdatePortfolioAssetInput): Promise<PortfolioAsset> {
    const rows = await this.request<PortfolioAsset[]>({ action: "updateAsset", id, patch });
    if (!Array.isArray(rows) || !rows[0]) throw new PortfolioMetadataError("The portfolio asset was not found.", 404);
    return rows[0];
  }
}
