export type PortfolioDocumentSummary = {
  id: string;
  title: string;
  description: string;
  project_id: string | null;
  client_id: string | null;
  document_version: number;
  status?: string;
  publication_status?: "draft" | "published" | "archived";
  created_at: string;
  updated_at: string;
};

export type PortfolioDocumentRecord = PortfolioDocumentSummary & {
  user_id: string;
  document_data: Record<string, unknown>;
  assets?: Array<{ asset_id: string; role: string; caption: string; sort_order: number }>;
};

export type DeckAssetRelationship = {
  assetId?: string;
  caseStudyId?: string;
  role?: "cover" | "hero" | "content" | "gallery" | "detail" | "deliverable";
  slideConfig?: Record<string, unknown>;
};

export type CaseStudyAssetRelationship = {
  assetId: string;
  role?: "cover" | "hero" | "gallery" | "detail" | "deliverable";
  caption?: string;
};

type TokenProvider = () => Promise<string | null>;

export class PortfolioDocumentsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PortfolioDocumentsError";
  }
}

export class PortfolioDocumentsClient {
  constructor(
    private readonly getAccessToken: TokenProvider,
    private readonly endpoint = "/api/portfolio-documents",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async request<T>(payload: unknown): Promise<T> {
    const token = await this.getAccessToken();
    if (!token) throw new PortfolioDocumentsError("Sign in to access portfolio documents.", 401);
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => null) as { ok?: boolean; error?: string; data?: T } | null;
    if (!response.ok || !body?.ok) {
      throw new PortfolioDocumentsError(body?.error || "Portfolio document request failed.", response.status);
    }
    return body.data as T;
  }

  async listDecks(options: { limit?: number; offset?: number } = {}): Promise<PortfolioDocumentSummary[]> {
    return this.request({ action: "listDecks", ...options });
  }

  async getDeck(id: string): Promise<PortfolioDocumentRecord> {
    return this.request({ action: "getDeck", id });
  }

  async saveDeck(input: {
    id?: string | null;
    title: string;
    description?: string;
    projectId?: string | null;
    clientId?: string | null;
    documentVersion?: number;
    documentData: Record<string, unknown>;
    assets?: DeckAssetRelationship[];
  }): Promise<string> {
    const id = await this.request<string>({ action: "saveDeck", ...input });
    if (typeof id !== "string") throw new PortfolioDocumentsError("The database did not return a deck UUID.", 502);
    return id;
  }

  async listCaseStudies(options: { limit?: number; offset?: number } = {}): Promise<PortfolioDocumentSummary[]> {
    return this.request({ action: "listCaseStudies", ...options });
  }

  async getCaseStudy(id: string): Promise<PortfolioDocumentRecord> {
    return this.request({ action: "getCaseStudy", id });
  }

  async findCaseStudyByItemKey(itemKey: string): Promise<PortfolioDocumentRecord | null> {
    return this.request({ action: "findCaseStudyByItemKey", itemKey });
  }

  async saveCaseStudy(input: {
    id?: string | null;
    slug: string;
    title: string;
    description?: string;
    projectId?: string | null;
    clientId?: string | null;
    summary?: string;
    objective?: string;
    challenge?: string;
    visualDirection?: string;
    solution?: string;
    deliverables?: string[];
    clientImpact?: string;
    industry?: string;
    projectYear?: number | null;
    featuredAssetId?: string | null;
    permissionStatus?: "unknown" | "approved" | "restricted";
    publicationStatus?: "draft" | "published" | "archived";
    documentVersion?: number;
    documentData: Record<string, unknown>;
    assets?: CaseStudyAssetRelationship[];
  }): Promise<string> {
    const id = await this.request<string>({ action: "saveCaseStudy", ...input });
    if (typeof id !== "string") throw new PortfolioDocumentsError("The database did not return a case-study UUID.", 502);
    return id;
  }
}
