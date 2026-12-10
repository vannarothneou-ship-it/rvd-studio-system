import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, FileImage, FileText, Filter, FolderOpen, Loader2, RefreshCw, Search, Star, X } from "lucide-react";
import { toast } from "sonner";
import { Btn, useOverlayFocus } from "@/components/rv/ui";
import { getSupabaseSession } from "@/lib/supabase-adapter";
import {
  PortfolioMetadataClient,
  type PortfolioAsset,
  type UpdatePortfolioAssetInput,
} from "@/lib/portfolio-metadata";
import { useDB } from "@/lib/store";

const metadataClient = () => new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);

function formatBytes(value: number): string {
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || normalized <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let size = normalized;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function assetKind(asset: PortfolioAsset): "image" | "pdf" | "file" {
  if (asset.mime_type.startsWith("image/")) return "image";
  if (asset.mime_type === "application/pdf" || asset.extension.toLowerCase() === "pdf") return "pdf";
  return "file";
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

export function PortfolioLibrary() {
  const db = useDB((state) => state);
  const [assets, setAssets] = useState<PortfolioAsset[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [selected, setSelected] = useState<PortfolioAsset | null>(null);
  const detailsDialogRef = useRef<HTMLElement>(null);
  useOverlayFocus(!!selected, () => setSelected(null), detailsDialogRef);
  const [saving, setSaving] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loadingPreview, setLoadingPreview] = useState<string | null>(null);

  const loadAssets = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    try {
      const rows = await metadataClient().listAssets({ limit: 100, offset: 0 });
      setAssets(rows);
      setHasMore(rows.length === 100);
      setSelected((current) => current ? rows.find((item) => item.id === current.id) ?? null : null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the cloud library.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadMoreAssets = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const rows = await metadataClient().listAssets({ limit: 100, offset: assets.length });
      setAssets((current) => {
        const seen = new Set(current.map((asset) => asset.id));
        return [...current, ...rows.filter((asset) => !seen.has(asset.id))];
      });
      setHasMore(rows.length === 100);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load more cloud assets.");
    } finally {
      setLoadingMore(false);
    }
  }, [assets.length, hasMore, loadingMore]);

  useEffect(() => { void loadAssets(); }, [loadAssets]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return assets.filter((asset) => {
      const matchesTerm = !term || [
        asset.title, asset.original_name, asset.description, asset.design_notes,
        asset.industry, asset.extension, asset.mime_type,
      ].some((value) => value?.toLowerCase().includes(term));
      const matchesVisibility = visibilityFilter === "all" || asset.visibility === visibilityFilter;
      const matchesStatus = statusFilter === "all" || asset.publication_status === statusFilter;
      const kind = assetKind(asset);
      const matchesKind = kindFilter === "all" || kind === kindFilter;
      const matchesClient = clientFilter === "all" || asset.client_id === clientFilter;
      const matchesProject = projectFilter === "all" || asset.project_id === projectFilter;
      return matchesTerm && matchesVisibility && matchesStatus && matchesKind && matchesClient && matchesProject;
    });
  }, [assets, query, visibilityFilter, statusFilter, kindFilter, clientFilter, projectFilter]);

  const requestPreview = useCallback(async (asset: PortfolioAsset) => {
    if (!asset.original_key || signedUrls[asset.id]) return;
    setLoadingPreview(asset.id);
    try {
      const result = await metadataClient().getAssetById(asset.id, "thumbnail");
      setSignedUrls((current) => ({ ...current, [asset.id]: result.signedUrl }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open this private asset.");
    } finally {
      setLoadingPreview(null);
    }
  }, [signedUrls]);

  useEffect(() => {
    if (selected && assetKind(selected) === "image") void requestPreview(selected);
  }, [selected, requestPreview]);

  const saveSelected = async (patch: UpdatePortfolioAssetInput) => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await metadataClient().updateAsset(selected.id, patch);
      setAssets((current) => current.map((asset) => asset.id === updated.id ? updated : asset));
      setSelected(updated);
      toast.success("Library details saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save library details.");
    } finally {
      setSaving(false);
    }
  };

  const downloadOriginal = async (asset: PortfolioAsset) => {
    if (!asset.original_key) {
      toast.error("This asset does not have a cloud original.");
      return;
    }
    try {
      const result = await metadataClient().getAssetById(asset.id, "original");
      const anchor = document.createElement("a");
      anchor.href = result.signedUrl;
      anchor.download = asset.original_name;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not prepare the download.");
    }
  };

  const totalBytes = assets.reduce((sum, asset) => sum + (Number.isFinite(Number(asset.size_bytes)) ? Number(asset.size_bytes) : 0), 0);
  const imageCount = assets.filter((asset) => assetKind(asset) === "image").length;

  return (
    <section className="space-y-4" aria-label="Cloud portfolio library">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Cloud assets</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{assets.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Image assets</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{imageCount}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-border bg-card p-3 sm:col-span-1">
          <p className="text-xs text-muted-foreground">Stored originals</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatBytes(totalBytes)}</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-3.5">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <label className="relative block min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="field h-10 w-full py-0 pl-9 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search titles, filenames, industries…"
                aria-label="Search cloud portfolio assets"
              />
            </label>
            <Btn
              type="button"
              onClick={() => void loadAssets(true)}
              disabled={loading || refreshing}
              aria-label="Refresh library"
              title="Refresh cloud library"
              className="h-10 w-10 shrink-0 rounded-xl p-0"
            >
              {refreshing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </Btn>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <select
              aria-label="Filter by file type"
              className="field h-9 w-full py-1 text-xs"
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value)}
            >
              <option value="all">All files</option>
              <option value="image">Images</option>
              <option value="pdf">PDFs</option>
              <option value="file">Other files</option>
            </select>
            <select
              aria-label="Filter by client"
              className="field h-9 w-full py-1 text-xs"
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
            >
              <option value="all">All clients</option>
              {db.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by project"
              className="field h-9 w-full py-1 text-xs"
              value={projectFilter}
              onChange={(event) => setProjectFilter(event.target.value)}
            >
              <option value="all">All projects</option>
              {db.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by visibility"
              className="field h-9 w-full py-1 text-xs"
              value={visibilityFilter}
              onChange={(event) => setVisibilityFilter(event.target.value)}
            >
              <option value="all">All visibility</option>
              <option value="private">Private</option>
              <option value="portfolio">Portfolio</option>
              <option value="client-specific">Client-specific</option>
            </select>
            <select
              aria-label="Filter by publication status"
              className="field h-9 w-full py-1 text-xs"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="all">All status</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>
        <p className="mt-2.5 text-xs text-muted-foreground">
          {filtered.length} of {assets.length} assets · newest first
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[4/3] animate-pulse rounded-xl border border-border bg-muted/60" />)}
        </div>
      ) : assets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-10">
          <div className="mx-auto max-w-lg text-center">
            <FolderOpen className="mx-auto h-8 w-8 text-accent-red" />
            <h2 className="mt-3 font-display text-base font-semibold text-foreground">
              Your Cloud Library is ready
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Store hi-res originals (PNG, PDF, AI, PSD) in Cloudflare R2 so your
              portfolio loads fast across desktop and mobile.
            </p>
          </div>
          <div className="mx-auto mt-6 grid max-w-2xl gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-surface-2/50 p-3 text-left">
              <p className="font-num text-[0.68rem] font-bold text-accent-red">
                01 · CONNECT
              </p>
              <p className="mt-1 text-xs font-semibold text-foreground">
                Sign in to Cloud Sync
              </p>
              <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
                Enable Supabase + R2 in Settings to store files in the cloud.
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-surface-2/50 p-3 text-left">
              <p className="font-num text-[0.68rem] font-bold text-accent-red">
                02 · UPLOAD
              </p>
              <p className="mt-1 text-xs font-semibold text-foreground">
                Drop files in Deck Studio
              </p>
              <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
                Or use the Migration tab to move existing local mockups into R2.
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-surface-2/50 p-3 text-left">
              <p className="font-num text-[0.68rem] font-bold text-accent-red">
                03 · CURATE
              </p>
              <p className="mt-1 text-xs font-semibold text-foreground">
                Tag &amp; publish works
              </p>
              <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
                Link files to clients/projects and reuse them across decks.
              </p>
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-12 text-center">
          <Filter className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No assets match these filters</p>
          <button type="button" className="mt-2 text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => { setQuery(""); setVisibilityFilter("all"); setStatusFilter("all"); setKindFilter("all"); setClientFilter("all"); setProjectFilter("all"); }}>Clear filters</button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {filtered.map((asset) => {
            const kind = assetKind(asset);
            return (
              <button key={asset.id} type="button" onClick={() => setSelected(asset)} className="group overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted/50">
                  {kind === "image" && signedUrls[asset.id] ? <img src={signedUrls[asset.id]} alt="" loading="lazy" className="h-full w-full object-contain" /> : kind === "image" ? <FileImage className="h-8 w-8 text-muted-foreground" /> : kind === "pdf" ? <FileText className="h-8 w-8 text-muted-foreground" /> : <FolderOpen className="h-8 w-8 text-muted-foreground" />}
                  {asset.featured && <span className="absolute right-2 top-2 rounded-full bg-background/90 p-1.5 text-foreground"><Star className="h-3.5 w-3.5 fill-current" /></span>}
                  <span className="absolute bottom-2 left-2 rounded-md bg-background/90 px-2 py-1 text-[10px] font-medium uppercase tracking-wide">{asset.extension || kind}</span>
                </div>
                <div className="space-y-1 p-3">
                  <p className="truncate text-sm font-semibold">{asset.title || asset.original_name}</p>
                  <p className="truncate text-xs text-muted-foreground">{asset.original_name}</p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>{formatBytes(asset.size_bytes)}</span><span className="capitalize">{asset.publication_status}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {!loading && hasMore && (
        <div className="flex justify-center">
          <Btn type="button" onClick={() => void loadMoreAssets()} disabled={loadingMore} className="min-h-10 rounded-lg px-5">
            {loadingMore ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {loadingMore ? "Loading…" : "Load 100 more assets"}
          </Btn>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section ref={detailsDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="portfolio-asset-title" className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-border bg-background shadow-2xl sm:rounded-2xl">
            <AssetDetails
              asset={selected}
              previewUrl={signedUrls[selected.id] ?? null}
              previewLoading={loadingPreview === selected.id}
              clients={db.clients}
              projects={db.projects}
              saving={saving}
              onClose={() => setSelected(null)}
              onSave={saveSelected}
              onDownload={() => void downloadOriginal(selected)}
            />
          </section>
        </div>
      )}
    </section>
  );
}

function AssetDetails({
  asset, previewUrl, previewLoading, clients, projects, saving, onClose, onSave, onDownload,
}: {
  asset: PortfolioAsset;
  previewUrl: string | null;
  previewLoading: boolean;
  clients: Array<{ id: string; name: string }>;
  projects: Array<{ id: string; name: string; clientId: string }>;
  saving: boolean;
  onClose: () => void;
  onSave: (patch: UpdatePortfolioAssetInput) => Promise<void>;
  onDownload: () => void;
}) {
  const [title, setTitle] = useState(asset.title);
  const [description, setDescription] = useState(asset.description);
  const [designNotes, setDesignNotes] = useState(asset.design_notes);
  const [industry, setIndustry] = useState(asset.industry);
  const [clientId, setClientId] = useState(asset.client_id ?? "");
  const [projectId, setProjectId] = useState(asset.project_id ?? "");
  const [visibility, setVisibility] = useState(asset.visibility);
  const [permissionStatus, setPermissionStatus] = useState(asset.permission_status);
  const [publicationStatus, setPublicationStatus] = useState(asset.publication_status);
  const [featured, setFeatured] = useState(asset.featured);
  const [projectYear, setProjectYear] = useState(asset.project_year?.toString() ?? "");

  const submit = async () => {
    const year = projectYear.trim() ? Number(projectYear) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2200)) {
      toast.error("Enter a valid project year between 1900 and 2200.");
      return;
    }
    await onSave({ title: title.trim(), description: description.trim(), designNotes: designNotes.trim(), industry: industry.trim(), clientId: clientId.trim() || null, projectId: projectId.trim() || null, visibility, permissionStatus, publicationStatus, featured, projectYear: year });
  };

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
        <div className="min-w-0"><p className="text-xs text-muted-foreground">Cloud asset details</p><h2 id="portfolio-asset-title" className="truncate text-base font-semibold">{asset.title || asset.original_name}</h2></div>
        <div className="flex shrink-0 items-center gap-2">
          <Btn type="button" onClick={onDownload} disabled={!asset.original_key} className="min-h-9 rounded-lg px-3 py-2 text-xs"><Download className="mr-1.5 h-4 w-4" />Original</Btn>
          <Btn type="button" onClick={onClose} aria-label="Close asset details" className="h-9 w-9 rounded-lg p-0"><X className="h-4 w-4" /></Btn>
        </div>
      </header>
      <div className="grid gap-5 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:p-5">
        <div className="space-y-3">
          <div className="flex min-h-[210px] items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
            {previewLoading ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : previewUrl && assetKind(asset) === "image" ? <img src={previewUrl} alt={asset.title || asset.original_name} className="max-h-[420px] w-full object-contain" /> : <div className="p-8 text-center"><FileText className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-2 text-sm text-muted-foreground">Private original · preview not generated yet</p></div>}
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border p-3 text-xs">
            <div><dt className="text-muted-foreground">Original file</dt><dd className="mt-1 break-all font-medium">{asset.original_name}</dd></div>
            <div><dt className="text-muted-foreground">File size</dt><dd className="mt-1 font-medium">{formatBytes(asset.size_bytes)}</dd></div>
            <div><dt className="text-muted-foreground">Uploaded</dt><dd className="mt-1 font-medium">{dateLabel(asset.uploaded_at)}</dd></div>
            <div><dt className="text-muted-foreground">Dimensions</dt><dd className="mt-1 font-medium">{asset.width && asset.height ? `${asset.width} × ${asset.height}` : "Not processed"}</dd></div>
          </dl>
        </div>
        <div className="space-y-3">
          <label className="block space-y-1"><span className="text-xs font-medium">Asset title</span><input className="field h-10 w-full" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={240} /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Description</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} rows={3} className="field min-h-20 w-full resize-y" placeholder="What is this asset and where was it used?" /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Design notes</span><textarea value={designNotes} onChange={(event) => setDesignNotes(event.target.value)} maxLength={5000} rows={3} className="field min-h-20 w-full resize-y" placeholder="Materials, concept, production details…" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1"><span className="text-xs font-medium">Industry</span><input className="field h-10 w-full" value={industry} onChange={(event) => setIndustry(event.target.value)} maxLength={120} placeholder="e.g. Hospitality" /></label>
            <label className="block space-y-1"><span className="text-xs font-medium">Project year</span><input className="field h-10 w-full" inputMode="numeric" value={projectYear} onChange={(event) => setProjectYear(event.target.value)} placeholder="2026" /></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1"><span className="text-xs font-medium">Client</span><select className="field h-10 w-full" value={clientId} onChange={(event) => setClientId(event.target.value)}><option value="">No client linked</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
            <label className="block space-y-1"><span className="text-xs font-medium">Project</span><select className="field h-10 w-full" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">No project linked</option>{projects.filter((project) => !clientId || project.clientId === clientId).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1"><span className="text-xs font-medium">Visibility</span><select className="field h-10 w-full" value={visibility} onChange={(event) => setVisibility(event.target.value as typeof visibility)}><option value="private">Private</option><option value="portfolio">Portfolio</option><option value="client-specific">Client-specific</option></select></label>
            <label className="block space-y-1"><span className="text-xs font-medium">Permission</span><select className="field h-10 w-full" value={permissionStatus} onChange={(event) => setPermissionStatus(event.target.value as typeof permissionStatus)}><option value="unknown">Unknown</option><option value="approved">Approved</option><option value="restricted">Restricted</option></select></label>
          </div>
          <label className="block space-y-1"><span className="text-xs font-medium">Publication status</span><select className="field h-10 w-full" value={publicationStatus} onChange={(event) => setPublicationStatus(event.target.value as typeof publicationStatus)}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
          <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm"><input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)} className="h-4 w-4 accent-primary" /><Star className="h-4 w-4" />Feature this asset</label>
          {permissionStatus !== "approved" && visibility !== "private" && <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-muted-foreground">This asset is marked for sharing, but permission is not approved. Confirm usage rights before publishing or sharing with clients.</p>}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Btn type="button" onClick={onClose}>Close</Btn>
            <Btn type="button" variant="gold" onClick={() => void submit()} disabled={saving || !title.trim()}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Save details</Btn>
          </div>
        </div>
      </div>
    </>
  );
}
