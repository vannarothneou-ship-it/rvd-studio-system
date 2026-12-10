import {
  Building2,
  ChevronDown,
  ClipboardList,
  FileText,
  FolderSync,
  Hash,
  Heading,
  Image as ImageIcon,
  LayoutGrid,
  List,
  ListChecks,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Type,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { DesignMedia } from "@/lib/domain/types";
import type { PortfolioAsset } from "@/lib/portfolio-metadata";
import {
  ADD_BLOCK_OPTIONS,
  PAGE_TEMPLATES,
  type AddBlockKind,
  type TemplateCategory,
} from "@/lib/portfolio-studio/templates";
import type {
  CustomTemplate,
  PortfolioImageAsset,
  PortfolioPage,
  StudioInfo,
} from "@/lib/portfolio-studio/types";
import { cn } from "@/lib/utils";
import { TemplateThumb } from "./TemplateThumb";

export type LeftSidebarTab = "images" | "layouts" | "studio";

const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  "Portfolio",
  "Starter",
  "Brand guideline",
  "Grid systems",
];

function iconForBlock(kind: AddBlockKind) {
  if (kind === "img") return ImageIcon;
  if (kind === "h") return Heading;
  if (kind === "p" || kind === "eb") return Type;
  if (kind === "kv") return ClipboardList;
  if (kind === "li") return List;
  if (kind === "tag") return Tag;
  if (kind === "stat") return Hash;
  return Minus;
}

export function StudioLeftPanel({
  activeTab,
  onTabChange,
  isProjectMode,
  pages,
  activePageIndex,
  library,
  extraDocs = [],
  usedSrcSet,
  customTemplates,
  info,
  isPullingStudioMedia,
  cloudAssets = [],
  isLoadingCloudAssets = false,
  onLoadCloudAssets,
  onImportCloudAsset,
  onMigrateLocalDeck,
  isMigratingLocalDeck = false,
  migrationProgress = null,
  onSelectPage,
  onAddBlankPage,
  onUploadFiles,
  onPullStudioMedia,
  onAutoBuildFromAssets,
  onAssignAsset,
  onDeleteAsset,
  onDeleteExtraDoc,
  onAddBlockToActivePage,
  onBuildPortfolioKit,
  onAddTemplatePage,
  onApplyCustomTemplate,
  onOverwriteCustomTemplate,
  onRenameCustomTemplate,
  onDeleteCustomTemplate,
  onUpdateInfo,
  onSyncInfoFromSettings,
}: {
  activeTab: LeftSidebarTab;
  onTabChange: (tab: LeftSidebarTab) => void;
  isProjectMode: boolean;
  pages: PortfolioPage[];
  activePageIndex: number;
  library: PortfolioImageAsset[];
  extraDocs?: DesignMedia[];
  usedSrcSet: Set<string>;
  customTemplates: CustomTemplate[];
  info: StudioInfo;
  isPullingStudioMedia: boolean;
  cloudAssets?: PortfolioAsset[];
  isLoadingCloudAssets?: boolean;
  onLoadCloudAssets?: () => void;
  onImportCloudAsset?: (asset: PortfolioAsset) => void;
  onMigrateLocalDeck?: () => void;
  isMigratingLocalDeck?: boolean;
  migrationProgress?: { current: number; total: number; fileName: string; stage: string } | null;
  onSelectPage: (index: number) => void;
  onAddBlankPage: () => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onPullStudioMedia: () => void;
  onAutoBuildFromAssets?: (() => void) | undefined;
  onAssignAsset: (asset: PortfolioImageAsset) => void;
  onDeleteAsset: (id: string) => void;
  onDeleteExtraDoc?: ((id: string) => void) | undefined;
  onAddBlockToActivePage: (kind: AddBlockKind) => void;
  onBuildPortfolioKit: () => void;
  onAddTemplatePage: (templateId: string) => void;
  onApplyCustomTemplate: (tpl: CustomTemplate) => void;
  onOverwriteCustomTemplate: (id: string) => void;
  onRenameCustomTemplate: (id: string, name: string) => void;
  onDeleteCustomTemplate: (id: string) => void;
  onUpdateInfo: (patch: Partial<StudioInfo>) => void;
  onSyncInfoFromSettings: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [templateQuery, setTemplateQuery] = useState("");
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [showCloudAssets, setShowCloudAssets] = useState(false);

  const groupedTemplates = useMemo(() => {
    const q = templateQuery.trim().toLowerCase();
    return TEMPLATE_CATEGORIES.map((cat) => {
      const items = PAGE_TEMPLATES.filter((t) => {
        if (t.category !== cat) return false;
        if (!q) return true;
        return `${t.title} ${t.subtitle} ${cat}`.toLowerCase().includes(q);
      });
      return { cat, items };
    }).filter((group) => group.items.length > 0);
  }, [templateQuery]);

  const qActive = templateQuery.trim().length > 0;

  return (
    <div className="flex flex-col">
      {/* Uncluttered 3-Tab Switcher — zero ellipsis truncation */}
      <div
        role="tablist"
        aria-label="Studio resource panels"
        className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-border/70 bg-background/70 p-1"
      >
        {(
          [
            { id: "images", label: "Assets", Icon: ImageIcon },
            { id: "layouts", label: "Layouts", Icon: LayoutGrid },
            { id: "studio", label: isProjectMode ? "Brief" : "Info", Icon: Building2 },
          ] as const
        ).map(({ id, label, Icon }) => {
          const on = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onTabChange(id)}
              className={cn(
                "flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition-colors sm:min-h-[34px]",
                on
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Pane: Assets — Streamlined Drop → Auto-Build Client Deck flow */}
      {activeTab === "images" && (
        <div className="space-y-3">
          <div
            role="button"
            tabIndex={0}
            aria-label="Drop files, paste Ctrl+V, or click to browse"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                onUploadFiles(e.dataTransfer.files);
              }
            }}
            className={cn(
              "grid cursor-pointer place-items-center gap-1.5 rounded-2xl border-2 border-dashed px-3 py-5 text-center transition-colors",
              dragOver
                ? "border-accent-red bg-accent-red/10 text-foreground"
                : "border-border bg-surface-2/40 text-muted-foreground hover:border-accent-red/60 hover:text-foreground",
            )}
          >
            <Upload className="h-5 w-5 text-accent-red" />
            <span className="text-xs font-semibold text-foreground">
              Drop design files or paste Ctrl+V
            </span>
            <span className="text-[0.68rem]">
              {isProjectMode
                ? "PNG, JPG, WEBP, SVG, PDF, AI, DWG"
                : "PNG, JPG, WEBP · click or drag here"}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            {onAutoBuildFromAssets && (
              <button
                type="button"
                onClick={onAutoBuildFromAssets}
                disabled={library.length === 0}
                title="Automatically generate client portfolio slides from your uploaded files"
                className="ios-tap inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-accent-red px-3 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>
                  Auto-Build Client Deck
                  {library.length > 0 ? ` (${library.length})` : ""}
                </span>
              </button>
            )}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <h2 className="text-xs font-semibold text-muted-foreground">
                Uploaded ({library.length})
              </h2>
              <button
                type="button"
                onClick={onPullStudioMedia}
                disabled={isPullingStudioMedia}
                title="Import artworks from Studio Projects & Work Tasks"
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 text-[0.7rem] font-medium text-foreground transition-colors hover:border-accent-red/45 disabled:opacity-50"
              >
                <FolderSync className="h-3.5 w-3.5 text-accent-red" />
                <span>{isPullingStudioMedia ? "Importing…" : "Import Studio"}</span>
              </button>
            </div>
          </div>

          <details className="rounded-xl border border-border/70 bg-background/45 p-2.5">
            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground">
              <span>Cloud Library &amp; Sync</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </summary>
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[0.68rem] text-muted-foreground">
                  Reuse cloud originals from R2
                </p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCloudAssets((value) => !value);
                      if (!showCloudAssets) onLoadCloudAssets?.();
                    }}
                    className="min-h-[28px] rounded-lg border border-border bg-surface-2 px-2 text-[0.7rem] font-medium hover:border-primary/40"
                  >
                    {showCloudAssets ? "Hide" : "Browse"}
                  </button>
                  {showCloudAssets && (
                    <button
                      type="button"
                      onClick={onLoadCloudAssets}
                      disabled={isLoadingCloudAssets}
                      aria-label="Refresh cloud assets"
                      className="grid h-[28px] w-[28px] place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground disabled:opacity-50"
                    >
                      <RefreshCw
                        className={cn(
                          "h-3.5 w-3.5",
                          isLoadingCloudAssets && "animate-spin",
                        )}
                      />
                    </button>
                  )}
                </div>
              </div>
              {!isProjectMode && onMigrateLocalDeck && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={onMigrateLocalDeck}
                    disabled={isMigratingLocalDeck}
                    className="flex min-h-8 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-[0.72rem] font-medium text-foreground transition-colors hover:border-foreground/30 disabled:cursor-wait disabled:opacity-60"
                  >
                    <FolderSync
                      className={cn(
                        "h-3.5 w-3.5",
                        isMigratingLocalDeck && "animate-pulse",
                      )}
                    />
                    {isMigratingLocalDeck
                      ? "Migrating local deck…"
                      : "Migrate local deck to cloud"}
                  </button>
                  {migrationProgress && isMigratingLocalDeck && (
                    <p className="text-[0.65rem] text-muted-foreground">
                      {migrationProgress.stage} · {migrationProgress.current}/
                      {migrationProgress.total} · {migrationProgress.fileName}
                    </p>
                  )}
                </div>
              )}

              {showCloudAssets && (
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {isLoadingCloudAssets ? (
                    <p className="p-2 text-xs text-muted-foreground">
                      Loading cloud assets…
                    </p>
                  ) : cloudAssets.length === 0 ? (
                    <p className="p-2 text-xs text-muted-foreground">
                      No cloud images found yet.
                    </p>
                  ) : (
                    cloudAssets.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => onImportCloudAsset?.(asset)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-2 text-left hover:border-primary/40 hover:bg-surface-2"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-foreground">
                            {asset.title || asset.original_name}
                          </span>
                          <span className="block truncate text-[0.65rem] text-muted-foreground">
                            {asset.extension.toUpperCase()} ·{" "}
                            {Math.max(
                              1,
                              Math.round(Number(asset.size_bytes) / 1024),
                            )}{" "}
                            KB
                          </span>
                        </span>
                        <span className="shrink-0 text-[0.68rem] font-semibold text-accent-red">
                          Add
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </details>

          <input
            ref={fileInputRef}
            type="file"
            accept={
              isProjectMode
                ? "image/*,.pdf,.ai,.eps,.dwg,.dxf"
                : "image/*"
            }
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) onUploadFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {library.length > 0 ? (
            <div className="grid grid-cols-3 gap-1.5">
              {library.map((asset) => {
                const used = usedSrcSet.has(asset.src);
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", `lib|${asset.id}`);
                    }}
                    onClick={() => onAssignAsset(asset)}
                    title={
                      asset.label || "Click to place or drag onto canvas"
                    }
                    className={cn(
                      "group relative aspect-square cursor-pointer overflow-hidden rounded-lg border border-border bg-muted bg-cover bg-center transition-opacity",
                      used && "opacity-50",
                    )}
                    style={{ backgroundImage: `url("${asset.src}")` }}
                  >
                    <button
                      type="button"
                      aria-label="Remove image from library"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteAsset(asset.id);
                      }}
                      className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded bg-black/75 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-border/60 bg-background/40 p-3 text-xs leading-relaxed text-muted-foreground">
              Drop photos, paste with Ctrl+V, or import from your Studio Projects & Work Tasks.
            </p>
          )}

          {extraDocs.length > 0 && (
            <div className="space-y-1.5 border-t border-border/60 pt-2.5">
              <p className="text-[0.7rem] font-semibold text-muted-foreground">
                Spec &amp; vector attachments ({extraDocs.length})
              </p>
              <div className="space-y-1">
                {extraDocs.map((docItem) => (
                  <div
                    key={docItem.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate">{docItem.name}</span>
                    </span>
                    {onDeleteExtraDoc && (
                      <button
                        type="button"
                        aria-label={`Remove ${docItem.name}`}
                        onClick={() => onDeleteExtraDoc(docItem.id)}
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[0.7rem] leading-relaxed text-muted-foreground">
            Click an image box on the canvas, then click or drag any asset into it.
          </p>
        </div>
      )}

      {/* Pane: Pages, Drag Blocks & Templates */}
      {activeTab === "layouts" && (
        <div className="space-y-3.5">
          {/* Quick Page Navigator */}
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/45 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Pages ({pages.length})
              </span>
              <button
                type="button"
                onClick={onAddBlankPage}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 text-[0.72rem] font-medium text-foreground hover:border-primary/40"
              >
                <Plus className="h-3 w-3" />
                <span>Add page</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {pages.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPage(idx)}
                  className={cn(
                    "min-h-[28px] rounded-lg border px-2 text-xs font-medium tabular-nums transition-colors",
                    activePageIndex === idx
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-2/80 text-muted-foreground hover:text-foreground",
                  )}
                >
                  Page {idx + 1}
                </button>
              ))}
            </div>
          </div>

          {/* Click or Drag Blocks straight onto Page Canvas */}
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/45 p-2.5">
            <p className="text-[0.72rem] font-semibold text-muted-foreground">
              Add block (click or drag to canvas)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ADD_BLOCK_OPTIONS.map((opt) => {
                const Icon = iconForBlock(opt.kind);
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", `block|${opt.kind}`);
                    }}
                    onClick={() => onAddBlockToActivePage(opt.kind)}
                    title={`Click to add or drag ${opt.label} onto page`}
                    className="inline-flex min-h-[30px] cursor-grab items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 py-1 text-[0.72rem] font-medium text-foreground transition-colors hover:border-primary/45 active:cursor-grabbing"
                  >
                    <Icon className="h-3 w-3 text-accent-blue" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onBuildPortfolioKit}
            className="flex min-h-[46px] w-full flex-col items-center justify-center gap-0.5 rounded-xl bg-primary px-3 py-2 text-center text-primary-foreground shadow-xs transition-opacity hover:opacity-95"
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5" />
              {isProjectMode ? "Build 3-page project kit" : "Build portfolio kit"}
            </span>
            <span className="text-[0.68rem] opacity-80">
              Cover · About · Services · Contact
            </span>
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={templateQuery}
              onChange={(e) => setTemplateQuery(e.target.value)}
              placeholder="Search page layouts…"
              aria-label="Search page layouts"
              className="field min-h-[40px] pl-8 text-base sm:min-h-[36px] sm:text-xs"
            />
          </div>

          <div className="space-y-3">
            {groupedTemplates.map(({ cat, items }) => {
              const isCollapsed = !qActive && Boolean(collapsedCats[cat]);
              return (
                <div key={cat}>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedCats((prev) => ({ ...prev, [cat]: !prev[cat] }))
                    }
                    className="flex w-full items-center gap-1.5 py-1 text-left text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        isCollapsed && "-rotate-90",
                      )}
                    />
                    <span>{cat}</span>
                    <span className="ml-auto text-[0.7rem] opacity-75">
                      {items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      {items.map((tpl) => {
                        const previewBlocks = tpl.build();
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => onAddTemplatePage(tpl.id)}
                            className="flex flex-col items-center gap-1 rounded-xl border border-border/80 bg-surface-2/60 p-2 text-center transition-colors hover:border-primary/40 hover:bg-surface-2"
                          >
                            <TemplateThumb blocks={previewBlocks} />
                            <span className="w-full truncate text-[0.72rem] font-medium text-foreground">
                              {tpl.title}
                            </span>
                            <span className="w-full truncate text-[0.64rem] text-muted-foreground">
                              {tpl.subtitle}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="border-t border-border/70 pt-3">
            <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
              My templates
            </h3>
            {customTemplates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                None yet. Use any page’s More menu → Save as template.
              </p>
            ) : (
              <div className="space-y-2">
                {customTemplates.map((ct) => (
                  <div
                    key={ct.id}
                    className="grid grid-cols-[68px_minmax(0,1fr)_auto_auto] items-center gap-1.5"
                  >
                    <button
                      type="button"
                      title="Add page from this template"
                      onClick={() => onApplyCustomTemplate(ct)}
                      className="rounded-lg border border-border p-1 hover:border-primary/40"
                    >
                      <TemplateThumb blocks={ct.blocks} />
                    </button>
                    <input
                      type="text"
                      aria-label="Template name"
                      value={ct.name}
                      onChange={(e) => onRenameCustomTemplate(ct.id, e.target.value)}
                      className="field min-w-0 px-2 py-1 text-base sm:text-xs"
                    />
                    <button
                      type="button"
                      title="Overwrite with current page"
                      aria-label="Overwrite template with current page"
                      onClick={() => onOverwriteCustomTemplate(ct.id)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-border hover:bg-surface-2"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete template"
                      aria-label="Delete template"
                      onClick={() => onDeleteCustomTemplate(ct.id)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pane: Studio & Brief info bindings */}
      {activeTab === "studio" && (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[0.72rem] leading-relaxed text-muted-foreground">
              Linked pages update live and PDF exports embed this metadata.
            </p>
            <button
              type="button"
              onClick={onSyncInfoFromSettings}
              className="shrink-0 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[0.7rem] font-medium text-foreground hover:border-primary/40"
            >
              Sync Settings
            </button>
          </div>

          <StudioSection
            title={isProjectMode ? "Client & Brief" : "Studio"}
            Icon={Building2}
            defaultOpen
          >
            <StudioInput
              label={isProjectMode ? "Client / Brand" : "Studio name"}
              value={info.studio}
              onChange={(v) => onUpdateInfo({ studio: v })}
            />
            <StudioInput
              label={isProjectMode ? "Discipline / Role" : "Tagline"}
              value={info.tagline}
              onChange={(v) => onUpdateInfo({ tagline: v })}
            />
            <StudioTextarea
              label={isProjectMode ? "Project brief" : "About"}
              value={info.about}
              onChange={(v) => onUpdateInfo({ about: v })}
            />
          </StudioSection>

          <StudioSection title="Services / Deliverables" Icon={ListChecks}>
            <StudioTextarea
              label="Items (one per line)"
              rows={5}
              value={info.services}
              onChange={(v) => onUpdateInfo({ services: v })}
            />
          </StudioSection>

          <StudioSection title="Contact" Icon={MapPin}>
            <StudioInput
              label="Location"
              value={info.location}
              onChange={(v) => onUpdateInfo({ location: v })}
            />
            <StudioInput
              label="Email"
              value={info.email}
              onChange={(v) => onUpdateInfo({ email: v })}
            />
            <StudioInput
              label="Phone"
              value={info.phone}
              onChange={(v) => onUpdateInfo({ phone: v })}
            />
            <StudioInput
              label="Website"
              value={info.web}
              onChange={(v) => onUpdateInfo({ web: v })}
            />
            <StudioInput
              label="Social handle"
              value={info.social}
              onChange={(v) => onUpdateInfo({ social: v })}
            />
          </StudioSection>

          <StudioSection title="Numbers" Icon={Hash}>
            <StudioInput
              label="Clients / Metric 1"
              value={info.clients}
              onChange={(v) => onUpdateInfo({ clients: v })}
            />
            <StudioInput
              label="Projects / Metric 2"
              value={info.projects}
              onChange={(v) => onUpdateInfo({ projects: v })}
            />
          </StudioSection>

          <StudioSection title="PDF metadata" Icon={FileText}>
            <StudioInput
              label="PDF title"
              value={info.doctitle}
              onChange={(v) => onUpdateInfo({ doctitle: v })}
            />
            <StudioInput
              label="Author"
              value={info.author}
              onChange={(v) => onUpdateInfo({ author: v })}
            />
            <StudioInput
              label="Subject"
              value={info.subject}
              onChange={(v) => onUpdateInfo({ subject: v })}
            />
            <StudioInput
              label="Keywords"
              value={info.keywords}
              onChange={(v) => onUpdateInfo({ keywords: v })}
            />
          </StudioSection>

          <label className="flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/50 px-3 py-2 text-xs">
            <span className="font-medium text-foreground">
              Page footer on every slide
            </span>
            <input
              type="checkbox"
              checked={Boolean(info.footer)}
              onChange={(e) => onUpdateInfo({ footer: e.target.checked ? 1 : 0 })}
              className="h-4 w-4 accent-[var(--accent-blue)]"
            />
          </label>
        </div>
      )}
    </div>
  );
}

function StudioSection({
  title,
  Icon,
  defaultOpen = false,
  children,
}: {
  title: string;
  Icon: typeof Building2;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className="rounded-xl border border-border/70 bg-background/40 px-3 py-2.5"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-foreground">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span>{title}</span>
      </summary>
      <div className="mt-2.5 space-y-2">{children}</div>
    </details>
  );
}

function StudioInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-[0.7rem] text-muted-foreground">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field min-h-[38px] px-2.5 py-1.5 text-base sm:min-h-[34px] sm:text-xs"
      />
    </label>
  );
}

function StudioTextarea({
  label,
  value,
  rows = 3,
  onChange,
}: {
  label: string;
  value: string;
  rows?: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-[0.7rem] text-muted-foreground">{label}</span>
      <textarea
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field px-2.5 py-1.5 text-base sm:text-xs"
      />
    </label>
  );
}
