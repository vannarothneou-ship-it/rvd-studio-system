import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ClipboardCopy,
  ClipboardList,
  Copy,
  Download,
  Eye,
  FolderOpen,
  Hash,
  Heading,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Minus,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Redo2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { Portal } from "@/components/rv/ui";
import type {
  CaseStudyDoc,
  DesignMedia,
} from "@/lib/domain/types";
import {
  deleteMediaBlob,
  loadMediaBlob,
  processDesignMediaFile,
} from "@/lib/media-store";
import {
  isPortfolioCloudConfigured,
  retryPortfolioMetadataSave,
  uploadFileToPortfolioLibrary,
  type PortfolioUploadProgress,
} from "@/lib/portfolio-upload";
import { PortfolioMetadataClient, type CreatePortfolioAssetInput, type PortfolioAsset } from "@/lib/portfolio-metadata";
import { PortfolioDocumentsClient, type DeckAssetRelationship } from "@/lib/portfolio-documents";
import { migratePortfolioDeckToCloud, type PortfolioMigrationProgress } from "@/lib/portfolio-migration";
import { getSupabaseSession } from "@/lib/supabase-adapter";
import { buildLegacyCaseStudyMigrationInventory } from "@/lib/portfolio-studio/legacy-case-study-migration";
import {
  buildCaseStudyStudioSnapshot,
  buildSocialCaptionFromSnapshot,
  snapshotToCaseStudyDoc,
  prepareCloudCaseStudyDocument,
} from "@/lib/portfolio-studio/case-study-adapter";
import {
  exportPortfolioPdf,
  exportPortfolioSocialImages,
} from "@/lib/portfolio-studio/export";
import {
  FORMAT_META,
  FORMAT_NAMES,
  buildDefaultStudioInfoFromDB,
  cloneBlocks,
  findFreeSpot,
  packFillPageImages,
  rectsOverlap,
  setStudioBindValue,
  stripImagesFromBlocks,
  uid6,
} from "@/lib/portfolio-studio/layout-engine";
import {
  collectStudioDesignMedia,
  hydrateProjectSnapshot,
  loadPortfolioStudioState,
  parsePortfolioProjectJson,
  readImageFileAsDataUrl,
  renderBlurredBackgroundDataUrl,
  savePortfolioStudioState,
} from "@/lib/portfolio-studio/persistence";
import {
  ADD_BLOCK_OPTIONS,
  BASE_STYLE,
  PAGE_TEMPLATES,
  TEMPLATE_BY_ID,
  buildPresetStyle,
  ensurePortfolioFontsLoaded,
  type AddBlockKind,
} from "@/lib/portfolio-studio/templates";
import type {
  CustomTemplate,
  GridRect,
  PortfolioBlock,
  PortfolioFormat,
  PortfolioImageAsset,
  PortfolioPage,
  PortfolioProjectSnapshot,
  PortfolioStyle,
  SmartSwitches,
  StudioInfo,
  ZoomSetting,
} from "@/lib/portfolio-studio/types";
import {
  caseStudyKey,
  designOutputSummary,
  saveCaseStudy,
  setDB,
  useDB,
  type ShowcaseWorkItem,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { PortfolioPageCanvas } from "./PortfolioPageCanvas";
import {
  PortfolioExportModal,
  PortfolioPreviewOverlay,
} from "./PortfolioStudioModals";
import { StudioLeftPanel, type LeftSidebarTab } from "./StudioLeftPanel";
import { StudioRightPanel, type RightSidebarTab } from "./StudioRightPanel";
import { TemplateThumb } from "./TemplateThumb";

export interface PortfolioProjectContext {
  item: ShowcaseWorkItem;
  existingDoc?: CaseStudyDoc | undefined;
  ownerName: string;
  onSave: (doc: CaseStudyDoc, updatedMedia: DesignMedia[]) => void;
  onClose?: () => void;
}

interface HistoryEntry {
  o: PortfolioFormat;
  st: Omit<PortfolioStyle, "bgSrc">;
  info: StudioInfo;
  pages: Array<Omit<PortfolioPage, "blocks"> & { blocks: PortfolioBlock[] }>;
}

const MAX_HISTORY = 80;

type ActivePopover =
  | { kind: "orient"; rect: DOMRect }
  | { kind: "tools"; rect: DOMRect }
  | { kind: "add"; pageIdx: number; rect: DOMRect }
  | { kind: "lay"; pageIdx: number; rect: DOMRect }
  | { kind: "more"; pageIdx: number; rect: DOMRect };

function prepareCloudDeckDocument(snapshot: PortfolioProjectSnapshot): { documentData: Record<string, unknown>; assets: DeckAssetRelationship[] } | null {
  const relationships = new Map<string, DeckAssetRelationship>();
  let hasLocalOnlyMedia = false;
  for (const item of snapshot.lib) {
    if (item.cloudAssetId) relationships.set(item.cloudAssetId, { assetId: item.cloudAssetId, role: "content", slideConfig: { source: "library" } });
    else if (item.src) hasLocalOnlyMedia = true;
  }
  const pages = snapshot.pages.map((page, pageIndex) => ({
    ...page,
    blocks: page.blocks.map((block) => {
      if (block.k !== "img") return block;
      if (!block.cloudAssetId) { if (block.src) hasLocalOnlyMedia = true; return block; }
      if (!relationships.has(block.cloudAssetId)) relationships.set(block.cloudAssetId, { assetId: block.cloudAssetId, role: "content", slideConfig: { pageIndex, blockId: block.id } });
      const { src: _temporaryPreview, ...stableBlock } = block;
      return stableBlock;
    }),
  }));
  if (hasLocalOnlyMedia || (snapshot.st.bgm === "image" && snapshot.st.bgSrc)) return null;
  const lib = snapshot.lib.map(({ src: _temporaryPreview, ...item }) => ({ ...item, src: "" }));
  const { bgSrc: _temporaryBackground, ...stableStyle } = snapshot.st;
  return { documentData: { ...snapshot, st: stableStyle, lib, pages }, assets: Array.from(relationships.values()) };
}
function extractClipboardFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  const collected: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) {
        if (!f.name || f.name === "image.png") {
          const stamp = new Date()
            .toISOString()
            .replace(/[:.]/g, "-")
            .slice(0, 19);
          collected.push(
            new File([f], `pasted-${stamp}.png`, {
              type: f.type || "image/png",
            }),
          );
        } else {
          collected.push(f);
        }
      }
    }
  }
  if (collected.length === 0 && data.files?.length) {
    collected.push(...Array.from(data.files));
  }
  return collected;
}

function clampRectToGrid(
  gx: number,
  gy: number,
  w: number,
  h: number,
  fmt: PortfolioFormat,
): GridRect {
  const [cols, rows] = FORMAT_META[fmt];
  const cw = Math.min(w, cols);
  const ch = Math.min(h, rows);
  const x = Math.max(0, Math.min(cols - cw, Math.round(gx * 2) / 2));
  const y = Math.max(0, Math.min(rows - ch, Math.round(gy * 2) / 2));
  return [x, y, cw, ch];
}

export function PortfolioStudio({
  projectContext,
}: {
  projectContext?: PortfolioProjectContext;
}) {
  const db = useDB((state) => state);
  const showcaseItems = useMemo(() => designOutputSummary(db).items, [db]);

  // Inline source selector when launched inside Portfolio -> Studio tab
  const [activeSourceKey, setActiveSourceKey] = useState<"deck" | string>("deck");

  const activeItem: ShowcaseWorkItem | null = useMemo(() => {
    if (projectContext) return projectContext.item;
    if (activeSourceKey === "deck") return null;
    return (
      showcaseItems.find(
        (it) => caseStudyKey(it.source, it.id) === activeSourceKey,
      ) ?? null
    );
  }, [projectContext, activeSourceKey, showcaseItems]);

  const activeExistingDoc: CaseStudyDoc | undefined = useMemo(() => {
    if (projectContext) return projectContext.existingDoc;
    if (!activeItem) return undefined;
    return db.caseStudies?.[caseStudyKey(activeItem.source, activeItem.id)];
  }, [projectContext, activeItem, db.caseStudies]);

  const isProjectMode = Boolean(activeItem);
  const sourceSignature = activeItem
    ? `item:${caseStudyKey(activeItem.source, activeItem.id)}`
    : "deck";

  const [snapshot, setSnapshot] = useState<PortfolioProjectSnapshot>(() =>
    hydrateProjectSnapshot(null, db),
  );
  const [projectMedia, setProjectMedia] = useState<DesignMedia[]>(
    () => projectContext?.item.media ?? [],
  );
  const removedMediaIdsRef = useRef<Set<string>>(new Set());

  const [hydrated, setHydrated] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [cropBlockId, setCropBlockId] = useState<string | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [zoomSetting, setZoomSetting] = useState<ZoomSetting>("fit");

  const [leftTab, setLeftTab] = useState<LeftSidebarTab>("images");
  const [rightTab, setRightTab] = useState<RightSidebarTab>("design");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState(266);
  const [rightWidth, setRightWidth] = useState(286);
  const [mobileDrawer, setMobileDrawer] = useState<
    "canvas" | "left" | "right"
  >("canvas");

  const [statusMessage, setStatusMessage] = useState("Ready");
  const [cloudUploadProgress, setCloudUploadProgress] = useState<PortfolioUploadProgress | null>(null);
  const [pendingCloudMetadata, setPendingCloudMetadata] = useState<CreatePortfolioAssetInput[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem("rvd-portfolio-metadata-retry-v1");
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed as CreatePortfolioAssetInput[] : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      if (pendingCloudMetadata.length > 0) {
        window.localStorage.setItem("rvd-portfolio-metadata-retry-v1", JSON.stringify(pendingCloudMetadata));
      } else {
        window.localStorage.removeItem("rvd-portfolio-metadata-retry-v1");
      }
    } catch {
      // Metadata retry queue is a convenience; the verified R2 original remains safe if local storage is unavailable.
    }
  }, [pendingCloudMetadata]);
  const [blurredBgUrl, setBlurredBgUrl] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pullingMedia, setPullingMedia] = useState(false);
  const [cloudAssets, setCloudAssets] = useState<PortfolioAsset[]>([]);
  const [loadingCloudAssets, setLoadingCloudAssets] = useState(false);
  const [isMigratingDeck, setIsMigratingDeck] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<PortfolioMigrationProgress | null>(null);
  const [popover, setPopover] = useState<ActivePopover | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [migrationPreviewOpen, setMigrationPreviewOpen] = useState(false);

  const [canvasAreaWidth, setCanvasAreaWidth] = useState(860);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const pagesListRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetBlockIdRef = useRef<string | null>(null);
  const openJsonInputRef = useRef<HTMLInputElement>(null);

  // Refs for stable hydration when sourceSignature flips
  const latestRef = useRef({
    db,
    activeItem,
    activeExistingDoc,
  });
  latestRef.current = { db, activeItem, activeExistingDoc };

  // Undo / Redo stacks
  const historyRef = useRef<{
    undo: string[];
    redo: string[];
    current: string | null;
    lastPushAt: number;
  }>({ undo: [], redo: [], current: null, lastPushAt: 0 });
  const [historyMeta, setHistoryMeta] = useState({
    canUndo: false,
    canRedo: false,
  });

  const serializeHistory = useCallback(
    (snap: PortfolioProjectSnapshot): string => {
      const idBySrc = new Map(snap.lib.map((l) => [l.src, l.id]));
      const { bgSrc: _bg, ...styleRest } = snap.st;
      const entry: HistoryEntry = {
        o: snap.o,
        st: styleRest,
        info: snap.info,
        pages: snap.pages.map((p) => ({
          ...p,
          blocks: p.blocks.map((b) =>
            b.src ? { ...b, src: idBySrc.get(b.src) || b.src } : b,
          ),
        })),
      };
      return JSON.stringify(entry);
    },
    [],
  );

  // Google Fonts lazy load + responsive panel visibility
  useEffect(() => {
    ensurePortfolioFontsLoaded();
    if (typeof window !== "undefined") {
      if (window.innerWidth < 1200) setRightOpen(false);
      if (window.innerWidth < 960) setLeftOpen(false);
    }
  }, []);

  // Hydrate either Master Portfolio Deck (IndexedDB) OR selected Project Case Study
  useEffect(() => {
    let active = true;
    setHydrated(false);
    setSelectedBlockId(null);
    setCropBlockId(null);
    setActivePageIndex(0);
    setIsDirty(false);
    removedMediaIdsRef.current.clear();

    const {
      db: currentDb,
      activeItem: targetItem,
      activeExistingDoc: targetDoc,
    } = latestRef.current;

    const finishHydration = (
      nextSnap: PortfolioProjectSnapshot,
      media: DesignMedia[],
      msg: string,
    ) => {
      if (!active) return;
      setSnapshot(nextSnap);
      setProjectMedia(media);
      historyRef.current = {
        undo: [],
        redo: [],
        current: serializeHistory(nextSnap),
        lastPushAt: 0,
      };
      setHistoryMeta({ canUndo: false, canRedo: false });
      setStatusMessage(msg);
      setHydrated(true);
    };

    if (targetItem) {
      void (async () => {
        let documentToHydrate = targetDoc;
        if (!documentToHydrate && await isPortfolioCloudConfigured()) {
          try {
            const documents = new PortfolioDocumentsClient(async () => getSupabaseSession()?.accessToken ?? null);
            const remote = await documents.findCaseStudyByItemKey(
              [targetItem.source, targetItem.id].join(":"),
            );
            const data = remote?.document_data;
            const remoteSnapshot = data?.["studioSnapshot"];
            if (
              remote &&
              data &&
              remoteSnapshot &&
              typeof remoteSnapshot === "object" &&
              !Array.isArray(remoteSnapshot) &&
              Array.isArray((remoteSnapshot as Partial<PortfolioProjectSnapshot>).pages)
            ) {
              const theme = data["theme"] === "paper" || data["theme"] === "slate" ? data["theme"] : "obsidian";
              const allowedAspects = ["sheet", "social-4x5", "square-1x1", "slide-16x9", "story-9x16"];
              const aspect = typeof data["aspect"] === "string" && allowedAspects.includes(data["aspect"])
                ? data["aspect"] as CaseStudyDoc["aspect"]
                : "slide-16x9";
              documentToHydrate = {
                id: caseStudyKey(targetItem.source, targetItem.id),
                itemId: targetItem.id,
                source: targetItem.source,
                title: typeof data["title"] === "string" ? data["title"] : targetItem.title,
                subtitle: typeof data["subtitle"] === "string" ? data["subtitle"] : "",
                projectGroup: typeof data["projectGroup"] === "string" ? data["projectGroup"] : targetItem.projectGroup,
                designType: typeof data["designType"] === "string" ? data["designType"] : targetItem.designType,
                preparedBy: typeof data["preparedBy"] === "string" ? data["preparedBy"] : "",
                theme,
                aspect,
                blocks: [],
                pages: [],
                showFooter: data["showFooter"] !== false,
                studioSnapshot: remoteSnapshot,
                cloudDocumentId: remote.id,
                cloudDocumentVersion: remote.document_version,
                updatedAt: remote.updated_at,
              };
            }
          } catch {
            // Keep the local/auto-built case-study path usable when cloud lookup is unavailable.
          }
        }

        const { snapshot: projectSnap } = await buildCaseStudyStudioSnapshot({
          item: targetItem,
          existingDoc: documentToHydrate,
          mediaList: targetItem.media,
          db: currentDb,
        });
        if (!targetDoc && documentToHydrate?.cloudDocumentId) {
          const recoveredDoc = snapshotToCaseStudyDoc({
            snapshot: projectSnap,
            item: targetItem,
            existingDoc: documentToHydrate,
            mediaList: targetItem.media,
            ownerName: projectContext?.ownerName || currentDb.settings.ownerName,
          });
          setDB((current) => saveCaseStudy(current, recoveredDoc));
        }
        finishHydration(
          projectSnap,
          [...targetItem.media],
          documentToHydrate?.cloudDocumentId
            ? "Loaded cloud case study"
            : targetDoc ? "Loaded saved case study" : "Prepared case study",
        );
      })();
    } else {
      void (async () => {
        const localSaved = await loadPortfolioStudioState();
        let saved: Partial<PortfolioProjectSnapshot> | null = localSaved;
        let loadedFromCloud = false;
        const token = getSupabaseSession()?.accessToken;
        if (token && !localSaved) {
          const documents = new PortfolioDocumentsClient(async () => getSupabaseSession()?.accessToken ?? null);
          try {
            const decks = await documents.listDecks({ limit: 1 });
            if (decks[0]) {
              const remote = await documents.getDeck(decks[0].id);
              saved = { ...(remote.document_data as Partial<PortfolioProjectSnapshot>), cloudDocumentId: remote.id };
              loadedFromCloud = true;
            }
          } catch {
            // A local copy remains usable when cloud access is unavailable.
          }
        }
        const deckSnap = hydrateProjectSnapshot(saved, currentDb);
        if (loadedFromCloud) await savePortfolioStudioState(deckSnap);
        finishHydration(deckSnap, [], loadedFromCloud ? "Loaded cloud deck" : "Ready");
      })();
    }

    return () => {
      active = false;
    };
  }, [sourceSignature, serializeHistory]);

  // Recover cloud-backed previews when a local IndexedDB cache is missing.
  // The server's listAssets response is owner-scoped; object keys are never accepted from
  // the document snapshot as authority. Signed URLs remain transient and are not persisted.
  const cloudRecoveryRunsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hydrated) return;
    const runKey = sourceSignature;
    if (cloudRecoveryRunsRef.current.has(runKey)) return;

    const referenced = new Map<string, PortfolioImageAsset>();
    for (const item of snapshot.lib) {
      if (item.cloudAssetId && (!item.src || !item.src.startsWith("data:image/"))) {
        referenced.set(item.cloudAssetId, item);
      }
    }
    for (const page of snapshot.pages) {
      for (const block of page.blocks) {
        if (block.k === "img" && block.cloudAssetId && !block.src) {
          if (!referenced.has(block.cloudAssetId)) {
            referenced.set(block.cloudAssetId, {
              id: "cloud-" + block.cloudAssetId,
              cloudAssetId: block.cloudAssetId,
              src: "",
              label: "Cloud image",
              source: "upload",
            });
          }
        }
      }
    }
    if (referenced.size === 0) {
      cloudRecoveryRunsRef.current.add(runKey);
      return;
    }

    cloudRecoveryRunsRef.current.add(runKey);
    let cancelled = false;
    void (async () => {
      try {
        const metadata = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
        const recovered = new Map<string, string>();
        const unavailable: string[] = [];

        for (const [assetId] of referenced) {
          if (cancelled) return;
          try {
            const result = await metadata.getAssetById(assetId, "thumbnail");
            if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(result.asset.mime_type)) continue;
            let response = await fetch(result.signedUrl);
            // Refresh the short-lived URL once if it has expired.
            if ([401, 403, 410].includes(response.status)) {
              const refreshed = await metadata.getAssetById(assetId, "thumbnail");
              response = await fetch(refreshed.signedUrl);
            }
            if (!response.ok) { unavailable.push(assetId); continue; }
            const blob = await response.blob();
            const file = new File([blob], result.asset.original_name, { type: blob.type || result.asset.mime_type });
            const preview = await readImageFileAsDataUrl(file);
            if (preview) recovered.set(assetId, preview);
            else unavailable.push(assetId);
          } catch {
            unavailable.push(assetId);
            // Missing, deleted, or inaccessible cloud assets must not prevent the document from opening.
          }
        }

        if (cancelled || recovered.size === 0) return;
        setSnapshot((current) => {
          const previewById = recovered;
          const lib = current.lib.map((item) => {
            const preview = item.cloudAssetId ? previewById.get(item.cloudAssetId) : undefined;
            return preview ? { ...item, src: preview } : item;
          });
          const libraryPreview = new Map(lib
            .filter((item) => item.cloudAssetId && item.src)
            .map((item) => [item.cloudAssetId!, item.src]));
          return {
            ...current,
            lib,
            pages: current.pages.map((page) => ({
              ...page,
              blocks: page.blocks.map((block) => {
                if (block.k !== "img" || !block.cloudAssetId || block.src) return block;
                const src = previewById.get(block.cloudAssetId) || libraryPreview.get(block.cloudAssetId);
                return src ? { ...block, src } : block;
              }),
            })),
          };
        });
        setStatusMessage(
          unavailable.length > 0
            ? "Recovered " + recovered.size + " of " + referenced.size + " cloud previews · " + unavailable.length + " unavailable"
            : "Recovered " + recovered.size + " cloud image preview" + (recovered.size === 1 ? "" : "s"),
        );
      } catch {
        cloudRecoveryRunsRef.current.delete(runKey);
        // Keep the document usable; the user can still browse and re-import from Cloud Library.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, sourceSignature, snapshot.lib, snapshot.pages]);

  // Record undo history + autosave (Master Deck only) / track dirty state (Project mode)
  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hydrated) return;

    const nextHash = serializeHistory(snapshot);
    const h = historyRef.current;
    if (h.current === null) {
      h.current = nextHash;
    } else if (nextHash !== h.current) {
      const now = Date.now();
      if (now - h.lastPushAt > 500) {
        h.undo.push(h.current);
        if (h.undo.length > MAX_HISTORY) h.undo.shift();
      }
      h.lastPushAt = now;
      h.current = nextHash;
      h.redo = [];
      setHistoryMeta({
        canUndo: h.undo.length > 0,
        canRedo: false,
      });
      setIsDirty(true);
    }

    if (isProjectMode) {
      return;
    }

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        const ok = await savePortfolioStudioState(snapshot);
        if (!ok) {
          setStatusMessage("Autosave unavailable — export JSON backup");
          return;
        }
        setIsDirty(false);
        setStatusMessage(`Autosaved · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        if (!(await isPortfolioCloudConfigured())) return;
        const prepared = prepareCloudDeckDocument(snapshot);
        if (!prepared) {
          setStatusMessage("Saved on this device · upload local-only media before cloud sync");
          return;
        }
        try {
          const documents = new PortfolioDocumentsClient(async () => getSupabaseSession()?.accessToken ?? null);
          const cloudId = await documents.saveDeck({
            id: snapshot.cloudDocumentId ?? null,
            title: snapshot.info.doctitle.trim() || "RothVan Portfolio Deck",
            description: snapshot.info.about || "",
            documentVersion: 1,
            documentData: prepared.documentData,
            assets: prepared.assets,
          });
          if (cloudId !== snapshot.cloudDocumentId) setSnapshot((current) => ({ ...current, cloudDocumentId: cloudId }));
          setStatusMessage("Saved locally and synced to Cloud Library");
        } catch {
          setStatusMessage("Saved on this device · cloud sync needs attention");
        }
      })();
    }, 450);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [snapshot, hydrated, isProjectMode, serializeHistory]);

  // Background image downsampled blur cache
  const { bgm, bgSrc, blur } = snapshot.st;
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void renderBlurredBackgroundDataUrl({
        ...BASE_STYLE,
        bgm,
        bgSrc,
        blur,
      }).then((url) => {
        if (!cancelled) setBlurredBgUrl(url);
      });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bgm, bgSrc, blur]);

  // Observe canvas container width so "fit" zoom stays crisp & responsive
  useEffect(() => {
    const el = canvasAreaRef.current;
    if (!el) return;
    const update = () => {
      setCanvasAreaWidth(Math.max(280, el.clientWidth - 16));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [leftOpen, rightOpen, leftWidth, rightWidth, mobileDrawer]);

  const applyRestoredHash = useCallback((jsonHash: string) => {
    const parsed = JSON.parse(jsonHash) as HistoryEntry;
    setSnapshot((prev) => {
      const srcById = new Map(prev.lib.map((l) => [l.id, l.src]));
      return {
        ...prev,
        o: parsed.o,
        st: {
          ...BASE_STYLE,
          ...parsed.st,
          ...(prev.st.bgSrc ? { bgSrc: prev.st.bgSrc } : {}),
        },
        info: parsed.info,
        pages: parsed.pages.map((p) => ({
          ...p,
          blocks: p.blocks.map((b) =>
            b.src ? { ...b, src: srcById.get(b.src) || b.src } : b,
          ),
        })),
      };
    });
    setSelectedBlockId(null);
    setCropBlockId(null);
    historyRef.current.current = jsonHash;
    setHistoryMeta({
      canUndo: historyRef.current.undo.length > 0,
      canRedo: historyRef.current.redo.length > 0,
    });
  }, []);

  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (!h.undo.length || !h.current) return;
    h.redo.push(h.current);
    const prevHash = h.undo.pop()!;
    applyRestoredHash(prevHash);
  }, [applyRestoredHash]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (!h.redo.length || !h.current) return;
    h.undo.push(h.current);
    const nextHash = h.redo.pop()!;
    applyRestoredHash(nextHash);
  }, [applyRestoredHash]);

  // Derived helpers
  const usedSrcSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of snapshot.pages) {
      for (const b of p.blocks) {
        if (b.src) set.add(b.src);
      }
    }
    return set;
  }, [snapshot.pages]);

  const extraDocs = useMemo(
    () => projectMedia.filter((m) => m.kind !== "image"),
    [projectMedia],
  );

  const selectedContext = useMemo(() => {
    if (!selectedBlockId) return null;
    for (let i = 0; i < snapshot.pages.length; i++) {
      const block = snapshot.pages[i]!.blocks.find(
        (b) => b.id === selectedBlockId,
      );
      if (block) return { pageIndex: i, page: snapshot.pages[i]!, block };
    }
    return null;
  }, [selectedBlockId, snapshot.pages]);

  const selectBlock = useCallback((id: string | null) => {
    setSelectedBlockId(id);
    if (id) setRightTab("selected");
    else setRightTab("design");
  }, []);

  const fillPageWithFreeImages = useCallback(
    (
      page: PortfolioPage,
      lib: PortfolioImageAsset[],
      allPages: PortfolioPage[],
    ): PortfolioPage => {
      const used = new Set<string>();
      for (const p of allPages) {
        for (const b of p.blocks) {
          if (b.src) used.add(b.src);
        }
      }
      const free = lib.filter((item) => !used.has(item.src));
      if (free.length === 0) return page;
      let changed = false;
      const blocks = page.blocks.map((b) => {
        if (b.k === "img" && !b.src && free.length > 0) {
          const nextImg = free.shift()!;
          used.add(nextImg.src);
          changed = true;
          return { ...b, src: nextImg.src };
        }
        return b;
      });
      return changed ? { ...page, blocks } : page;
    },
    [],
  );

  // Unified save for Case Study (project mode) or Deck (standalone mode)
  const handleSaveCurrent = useCallback(async () => {
    if (activeItem) {
      const removed = Array.from(removedMediaIdsRef.current);
      if (removed.length > 0) {
        await Promise.all(removed.map((id) => deleteMediaBlob(id)));
        removedMediaIdsRef.current.clear();
      }
      const doc = snapshotToCaseStudyDoc({
        snapshot,
        item: activeItem,
        existingDoc: activeExistingDoc,
        mediaList: projectMedia,
        ownerName: projectContext?.ownerName || db.settings.ownerName,
      });
      if (projectContext) {
        projectContext.onSave(doc, projectMedia);
      } else {
        setDB((current) => {
          const withMedia =
            doc.source === "work"
              ? {
                  ...current,
                  workTasks: (current.workTasks ?? []).map((t) =>
                    t.id === doc.itemId ? { ...t, media: projectMedia } : t,
                  ),
                }
              : {
                  ...current,
                  projects: current.projects.map((p) =>
                    p.id === doc.itemId ? { ...p, media: projectMedia } : p,
                  ),
                };
          return saveCaseStudy(withMedia, doc);
        });
      }

      let saveMessage = "Case study saved locally";
      if (await isPortfolioCloudConfigured()) {
        const prepared = prepareCloudCaseStudyDocument(snapshot, doc);
        if (!prepared) {
          saveMessage = "Saved on this device · upload local-only media before cloud sync";
        } else {
          try {
            const documents = new PortfolioDocumentsClient(async () => getSupabaseSession()?.accessToken ?? null);
            const cloudId = await documents.saveCaseStudy({
              id: prepared.id,
              slug: prepared.slug,
              title: prepared.title,
              description: prepared.description,
              summary: prepared.summary,
              projectId: null,
              clientId: null,
              featuredAssetId: prepared.featuredAssetId,
              permissionStatus: "unknown",
              publicationStatus: "draft",
              documentVersion: prepared.documentVersion,
              documentData: prepared.documentData,
              assets: prepared.assets,
            });
            const key = caseStudyKey(doc.source, doc.itemId);
            setDB((current) => {
              const savedDoc = current.caseStudies?.[key] ?? doc;
              return {
                ...current,
                caseStudies: {
                  ...(current.caseStudies ?? {}),
                  [key]: { ...savedDoc, cloudDocumentId: cloudId, cloudDocumentVersion: prepared.documentVersion },
                },
              };
            });
            saveMessage = "Saved locally and synced to Cloud Library";
          } catch {
            saveMessage = "Case study saved locally · cloud sync needs attention";
            toast.error("Case study saved locally, but Cloud Library sync failed.");
          }
        }
      }

      setIsDirty(false);
      setStatusMessage(saveMessage);
      if (saveMessage === "Saved locally and synced to Cloud Library") {
        toast.success(`Saved case study for ${activeItem.title}`);
      } else if (saveMessage.startsWith("Saved on this device")) {
        toast("Case study saved locally. Upload its remaining local images to sync it.");
      } else if (saveMessage === "Case study saved locally") {
        toast.success(`Saved case study for ${activeItem.title}`);
      }
      return;
    }

    const ok = await savePortfolioStudioState(snapshot);
    setIsDirty(false);
    setStatusMessage(ok ? "Saved" : "Save unavailable — export JSON");
    if (ok) toast.success("Deck saved");
  }, [
    activeItem,
    activeExistingDoc,
    snapshot,
    projectMedia,
    projectContext,
    db.settings.ownerName,
  ]);

  const retryPendingCloudMetadata = useCallback(async () => {
    if (pendingCloudMetadata.length === 0) return;
    const stillPending: CreatePortfolioAssetInput[] = [];
    let saved = 0;
    for (const metadata of pendingCloudMetadata) {
      try {
        await retryPortfolioMetadataSave(metadata);
        saved += 1;
      } catch {
        stillPending.push(metadata);
      }
    }
    setPendingCloudMetadata(stillPending);
    if (saved > 0) toast.success(`Saved metadata for ${saved} uploaded asset${saved === 1 ? "" : "s"}.`);
    if (stillPending.length > 0) toast.error(`${stillPending.length} asset metadata record${stillPending.length === 1 ? "" : "s"} still need retry.`);
  }, [pendingCloudMetadata]);

  // Add / process uploaded or pasted files (images in Deck mode; images + PDF/CAD in Project mode)
  const ingestFiles = useCallback(
    async (
      fileList: FileList | File[],
      assignToBlockId?: string | null,
      placeAt?: { pageIdx: number; gx: number; gy: number } | null,
    ) => {
      const incoming = Array.from(fileList);
      if (!incoming.length) return;

      const addedImages: PortfolioImageAsset[] = [];
      const addedMedia: DesignMedia[] = [];

      // Cloud originals are uploaded independently from the lightweight editor cache.
      // If cloud storage is unavailable, the existing local workflow continues unchanged.
      let cloudSaved = 0;
      try {
        if (await isPortfolioCloudConfigured()) {
          for (const file of incoming) {
            try {
              const result = await uploadFileToPortfolioLibrary(file, setCloudUploadProgress);
              if (result.status === "saved") {
                cloudSaved += 1;
              } else {
                setPendingCloudMetadata((prev) => [
                  ...prev.filter((item) => item.id !== result.metadata.id),
                  result.metadata,
                ]);
                toast.warning(`${file.name} uploaded, but its library details need saving. Use Retry metadata in the toolbar.`);
              }
            } catch (err) {
              toast.error(
                `Cloud upload failed for ${file.name}: ${err instanceof Error ? err.message : "Unknown upload error"}. Your local workflow will continue.`,
              );
            }
          }
        }
      } finally {
        setCloudUploadProgress(null);
      }

      if (isProjectMode) {
        for (const file of incoming) {
          try {
            const media = await processDesignMediaFile(file);
            addedMedia.push(media);
            if (media.kind === "image") {
              const full = (await loadMediaBlob(media.id)) || media.dataUrl;
              if (full) {
                addedImages.push({
                  id: `rv-${media.id}`,
                  src: full,
                  label: media.name.replace(/\.[^.]+$/, ""),
                  source: "studio",
                });
              }
            }
          } catch (err) {
            toast.error(
              err instanceof Error
                ? err.message
                : `Could not attach ${file.name}`,
            );
          }
        }
        if (addedMedia.length > 0) {
          setProjectMedia((prev) => [...prev, ...addedMedia]);
          setIsDirty(true);
        }
      } else {
        const imageFiles = incoming.filter((f) =>
          f.type.startsWith("image/") || /\\.(png|jpe?g|webp|gif|svg|avif)$/i.test(f.name),
        );
        for (const file of imageFiles) {
          try {
            // Keep an optimized editor copy in IndexedDB; the untouched original is stored in R2 above.
            const media = await processDesignMediaFile(file);
            const src = (await loadMediaBlob(media.id)) || media.dataUrl;
            if (src) {
              addedImages.push({
                id: uid6(),
                src,
                label: file.name,
                source: "upload",
              });
            }
          } catch (err) {
            toast.error(err instanceof Error ? err.message : `Could not prepare ${file.name} for the deck.`);
          }
        }
      }

      if (!addedImages.length) {
        if (addedMedia.length > 0) {
          setStatusMessage(
            `Attached ${addedMedia.length} spec file${addedMedia.length === 1 ? "" : "s"}`,
          );
          toast.success(
            `Attached ${addedMedia.length} file${addedMedia.length === 1 ? "" : "s"}`,
          );
        } else if (cloudSaved > 0) {
          setStatusMessage(`Saved ${cloudSaved} original${cloudSaved === 1 ? "" : "s"} to the cloud library`);
          toast.success(`Saved ${cloudSaved} original${cloudSaved === 1 ? "" : "s"} to the cloud library. Large files are available in the library but were not added to this editor session.`);
        }
        return;
      }

      let createdBlockId: string | null = null;
      setSnapshot((prev) => {
        const nextLib = [...prev.lib, ...addedImages];
        let nextPages = prev.pages;

        if (assignToBlockId) {
          const firstSrc = addedImages[0]!.src;
          nextPages = prev.pages.map((p) => ({
            ...p,
            blocks: p.blocks.map((b) =>
              b.id === assignToBlockId ? { ...b, src: firstSrc, cloudAssetId: undefined } : b,
            ),
          }));
        } else if (placeAt && addedImages[0]) {
          const targetPage = prev.pages[placeAt.pageIdx];
          if (targetPage) {
            const spec = ADD_BLOCK_OPTIONS.find((a) => a.kind === "img")!;
            const [w, h] = prev.o === "L" ? [8, 6] : [6, 5];
            let rect = clampRectToGrid(
              placeAt.gx - w / 2,
              placeAt.gy - h / 2,
              w,
              h,
              prev.o,
            );
            const hasOverlap = targetPage.blocks.some(
              (b) => b.g[prev.o] && rectsOverlap(rect, b.g[prev.o]!),
            );
            if (hasOverlap) {
              rect = findFreeSpot(targetPage, prev.o, w, h);
            }
            const newBlock = spec.build();
            createdBlockId = newBlock.id;
            newBlock.src = addedImages[0].src;
            newBlock.g = { ...newBlock.g, [prev.o]: rect };
            nextPages = prev.pages.map((p, idx) =>
              idx === placeAt.pageIdx
                ? {
                    ...p,
                    blocks: [...p.blocks, newBlock],
                    man: { ...p.man, [prev.o]: 1 },
                  }
                : p,
            );
          }
        } else if (prev.sw.place !== 0) {
          const queue = [...addedImages];
          nextPages = prev.pages.map((p) => {
            let changed = false;
            const blocks = p.blocks.map((b) => {
              if (b.k === "img" && !b.src && queue.length > 0) {
                changed = true;
                return { ...b, src: queue.shift()!.src };
              }
              return b;
            });
            const updatedPage = changed ? { ...p, blocks } : p;
            return prev.auto
              ? packFillPageImages(updatedPage, prev.o)
              : updatedPage;
          });
        }

        return { ...prev, lib: nextLib, pages: nextPages };
      });

      if (createdBlockId) selectBlock(createdBlockId);
      setStatusMessage(
        [
          addedImages.length === 1 ? "Added 1 image" : `Added ${addedImages.length} images`,
          cloudSaved > 0 ? `· ${cloudSaved} original${cloudSaved === 1 ? "" : "s"} saved to cloud` : "",
        ].filter(Boolean).join(" "),
      );
    },
    [isProjectMode, selectBlock],
  );

  // Global Ctrl+V / Cmd+V clipboard paste for rapid image/screenshot ingestion
  useEffect(() => {
    if (previewOpen || exportModalOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = extractClipboardFiles(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void ingestFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [previewOpen, exportModalOpen, ingestFiles]);

  const handleLoadCloudAssets = async () => {
    setLoadingCloudAssets(true);
    try {
      const client = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
      const assets = await client.listAssets({ limit: 100, offset: 0 });
      setCloudAssets(assets.filter((asset) =>
        asset.storage_provider === "r2" &&
        Boolean(asset.original_key) &&
        /^image\/(png|jpeg|webp|gif|avif)$/i.test(asset.mime_type),
      ));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load cloud images.");
    } finally {
      setLoadingCloudAssets(false);
    }
  };

  const handleMigrateLocalDeck = async () => {
    if (isProjectMode || isMigratingDeck) return;
    setIsMigratingDeck(true);
    setMigrationProgress(null);
    try {
      const result = await migratePortfolioDeckToCloud(snapshot, setMigrationProgress);
      setSnapshot(result.snapshot);
      const savedLocally = await savePortfolioStudioState(result.snapshot);
      setIsDirty(!savedLocally);
      setStatusMessage(savedLocally
        ? "Cloud migration verified · " + result.uploadedAssets + " uploaded · " + result.reusedAssets + " reused"
        : "Cloud copy verified · local recovery snapshot still needs saving");
      toast.success("Portfolio deck migration verified", { description: result.uploadedAssets + " uploaded, " + result.reusedAssets + " reused" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Portfolio migration could not be completed.";
      setStatusMessage("Migration paused · local document preserved");
      toast.error(message);
    } finally {
      setIsMigratingDeck(false);
    }
  };

  const handleImportCloudAsset = async (asset: PortfolioAsset) => {
    if (snapshot.lib.some((item) => item.cloudAssetId === asset.id)) {
      toast.info("This cloud asset is already in the studio library.");
      return;
    }
    try {
      const metadata = new PortfolioMetadataClient(async () => getSupabaseSession()?.accessToken ?? null);
      const readResult = await metadata.getAssetById(asset.id, "thumbnail");
      const response = await fetch(readResult.signedUrl);
      if (!response.ok) throw new Error("Could not download the cloud preview.");
      const blob = await response.blob();
      const file = new File([blob], asset.original_name, { type: blob.type || asset.mime_type });
      const preview = await readImageFileAsDataUrl(file);
      if (!preview) throw new Error("Could not prepare a lightweight editor preview for this image.");
      const image: PortfolioImageAsset = {
        id: "cloud-" + asset.id,
        cloudAssetId: asset.id,
        src: preview,
        label: asset.title || asset.original_name,
        source: "upload",
      };
      setSnapshot((prev) => {
        let targetId = selectedBlockId;
        const selected = targetId ? prev.pages.flatMap((page) => page.blocks).find((block) => block.id === targetId) : null;
        if (!selected || selected.k !== "img") {
          targetId = prev.pages.flatMap((page) => page.blocks).find((block) => block.k === "img" && !block.src)?.id ?? null;
        }
        if (!targetId) {
          toast.info("Cloud image added to the library. Select an image frame to place it.");
          return { ...prev, lib: [...prev.lib, image] };
        }
        setSelectedBlockId(targetId);
        setRightTab("selected");
        return {
          ...prev,
          lib: [...prev.lib, image],
          pages: prev.pages.map((page) => ({
            ...page,
            blocks: page.blocks.map((block) => block.id === targetId
              ? { ...block, src: image.src, cloudAssetId: asset.id }
              : block),
          })),
        };
      });
      toast.success("Cloud image added to Deck Studio.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import cloud image.");
    }
  };

  const handlePullStudioMedia = async () => {
    setPullingMedia(true);
    try {
      const studioAssets = await collectStudioDesignMedia(db);
      if (!studioAssets.length) {
        toast.info("No artwork images found in Projects or Work Tasks yet.");
        return;
      }
      setSnapshot((prev) => {
        const existingIds = new Set(prev.lib.map((l) => l.id));
        const existingSrc = new Set(prev.lib.map((l) => l.src));
        const fresh = studioAssets.filter(
          (a) => !existingIds.has(a.id) && !existingSrc.has(a.src),
        );
        if (!fresh.length) {
          toast.info("All studio artworks are already in your assets.");
          return prev;
        }
        toast.success(
          `Imported ${fresh.length} artwork${fresh.length === 1 ? "" : "s"} from Studio`,
        );
        return { ...prev, lib: [...prev.lib, ...fresh] };
      });
    } finally {
      setPullingMedia(false);
    }
  };

  const handleAssignAsset = (asset: PortfolioImageAsset) => {
    setSnapshot((prev) => {
      let targetId = selectedBlockId;
      const selBlock = targetId
        ? prev.pages.flatMap((p) => p.blocks).find((b) => b.id === targetId)
        : null;
      if (!selBlock || selBlock.k !== "img") {
        targetId =
          prev.pages
            .flatMap((p) => p.blocks)
            .find((b) => b.k === "img" && !b.src)?.id ?? null;
      }
      if (!targetId) {
        setStatusMessage("Select or drop onto a page to place");
        toast.info(
          "Select an image frame on a page, or drag the asset directly onto any page.",
        );
        return prev;
      }
      setSelectedBlockId(targetId);
      setRightTab("selected");
      return {
        ...prev,
        pages: prev.pages.map((p) => ({
          ...p,
          blocks: p.blocks.map((b) =>
            b.id === targetId ? { ...b, src: asset.src, cloudAssetId: asset.cloudAssetId } : b,
          ),
        })),
      };
    });
  };

  const handleDeleteAsset = (assetId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      lib: prev.lib.filter((a) => a.id !== assetId),
    }));
    if (isProjectMode && assetId.startsWith("rv-")) {
      const mediaId = assetId.slice(3);
      removedMediaIdsRef.current.add(mediaId);
      setProjectMedia((prev) => prev.filter((m) => m.id !== mediaId));
      setIsDirty(true);
    }
  };

  const handleDeleteExtraDoc = (mediaId: string) => {
    removedMediaIdsRef.current.add(mediaId);
    setProjectMedia((prev) => prev.filter((m) => m.id !== mediaId));
    setIsDirty(true);
  };

  const handleAutoBuildFromAssets = () => {
    setSnapshot((prev) => {
      const pool = [...prev.lib];
      const builtPages: PortfolioPage[] = [];

      const coverTpl = TEMPLATE_BY_ID.get("cs-cover") ?? PAGE_TEMPLATES[0]!;
      const coverBlocks = coverTpl.build().map((b) => {
        if (b.k === "h" && activeItem) {
          return {
            ...b,
            t: activeItem.title,
            t2: `${activeItem.projectGroup || prev.info.studio} · ${activeItem.designType || "Design"}`,
          };
        }
        if (b.k === "img" && pool.length > 0) {
          return { ...b, src: pool.shift()!.src };
        }
        return b;
      });
      builtPages.push({ id: uid6(), blocks: coverBlocks });

      while (pool.length >= 2) {
        const twoUp = TEMPLATE_BY_ID.get("cs-2up") ?? PAGE_TEMPLATES[0]!;
        const blocks = twoUp.build().map((b) => {
          if (b.k === "img" && pool.length > 0) {
            return { ...b, src: pool.shift()!.src };
          }
          return b;
        });
        builtPages.push({ id: uid6(), blocks });
      }

      if (pool.length === 1) {
        const rollout = TEMPLATE_BY_ID.get("cs-rollout") ?? PAGE_TEMPLATES[0]!;
        const blocks = rollout.build().map((b) => {
          if (b.k === "img" && pool.length > 0) {
            return { ...b, src: pool.shift()!.src };
          }
          return b;
        });
        builtPages.push({ id: uid6(), blocks });
      }

      return { ...prev, pages: builtPages };
    });
    setActivePageIndex(0);
    setSelectedBlockId(null);
    toast.success("Auto-built showcase pages from assets");
  };

  const handleBuildPortfolioKit = () => {
    setSnapshot((prev) => {
      const kitIds = isProjectMode
        ? ["cs-cover", "cs-2up", "cs-rollout"]
        : ["cover", "about", "services"];
      const kitPages = kitIds
        .map((id) => TEMPLATE_BY_ID.get(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .map((tpl) => ({
          id: uid6(),
          blocks: tpl.build(),
        }));
      const contactTpl = !isProjectMode ? TEMPLATE_BY_ID.get("contact") : null;
      const combined = contactTpl
        ? [...kitPages, ...prev.pages, { id: uid6(), blocks: contactTpl.build() }]
        : [...kitPages, ...prev.pages];

      const used = new Set<string>();
      for (const p of combined) {
        for (const b of p.blocks) {
          if (b.src) used.add(b.src);
        }
      }
      const free = prev.lib.filter((l) => !used.has(l.src));
      const filled = combined.map((p) => ({
        ...p,
        blocks: p.blocks.map((b) => {
          if (b.k === "img" && !b.src && free.length > 0) {
            return { ...b, src: free.shift()!.src };
          }
          return b;
        }),
      }));
      return { ...prev, pages: filled };
    });
    toast.success(
      isProjectMode
        ? "Added 3-page project showcase kit"
        : "Added Cover, About, Services & Contact pages",
    );
  };

  const handleSelectPage = useCallback((idx: number) => {
    setActivePageIndex(idx);
    setMobileDrawer("canvas");
    const target = pagesListRef.current?.querySelector<HTMLElement>(
      `[data-page-idx="${idx}"]`,
    );
    target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const handleAddBlankPage = () => {
    const targetIdx = snapshot.pages.length;
    setSnapshot((prev) => ({
      ...prev,
      pages: [
        ...prev.pages,
        {
          id: uid6(),
          blocks: [
            {
              id: uid6(),
              k: "h",
              g: { L: [0, 0, 14, 2.5], P: [0, 0, 12, 2.2] },
              t: `Page ${prev.pages.length + 1}`,
              t2: prev.info.studio || "Case Study",
            },
          ],
        },
      ],
    }));
    window.setTimeout(() => handleSelectPage(targetIdx), 60);
  };

  const handleAddTemplatePage = (templateId: string) => {
    const tpl = TEMPLATE_BY_ID.get(templateId) ?? PAGE_TEMPLATES[0]!;
    const targetIdx = snapshot.pages.length;
    setSnapshot((prev) => {
      const freshPage = fillPageWithFreeImages(
        { id: uid6(), blocks: tpl.build() },
        prev.lib,
        prev.pages,
      );
      return { ...prev, pages: [...prev.pages, freshPage] };
    });
    window.setTimeout(() => handleSelectPage(targetIdx), 60);
  };

  const handleSwitchPageTemplate = (
    pageIdx: number,
    templateId: string,
    customTpl?: CustomTemplate,
  ) => {
    setSnapshot((prev) => {
      const target = prev.pages[pageIdx];
      if (!target) return prev;
      const imgs = target.blocks
        .filter((b) => b.k === "img" && b.src)
        .map((b) => b.src!);
      const nextBlocks = customTpl
        ? cloneBlocks(customTpl.blocks)
        : TEMPLATE_BY_ID.get(templateId)!.build();
      const firstOf = (k: PortfolioBlock["k"]) =>
        target.blocks.find((b) => b.k === k);

      const mergedBlocks = nextBlocks.map((b) => {
        if (b.k === "img") {
          const reused = imgs.shift();
          return reused ? { ...b, src: reused } : b;
        }
        if (!customTpl && (b.k === "eb" || b.k === "h" || b.k === "p")) {
          const old = firstOf(b.k);
          if (old) {
            return {
              ...b,
              t: old.t ?? b.t,
              ...(old.t2 ? { t2: old.t2 } : {}),
            };
          }
        }
        return b;
      });

      return {
        ...prev,
        pages: prev.pages.map((p, idx) =>
          idx === pageIdx
            ? { ...p, blocks: mergedBlocks, man: undefined, gv: 2 }
            : p,
        ),
      };
    });
  };

  const handleAddBlockToPage = (
    pageIdx: number,
    kind: AddBlockKind,
    atPos?: [number, number],
  ) => {
    const spec = ADD_BLOCK_OPTIONS.find((a) => a.kind === kind);
    if (!spec) return;
    let createdId = "";
    setSnapshot((prev) => {
      const page = prev.pages[pageIdx] ?? prev.pages[0];
      const resolvedIdx = prev.pages[pageIdx] ? pageIdx : 0;
      if (!page) return prev;
      const block = spec.build();
      createdId = block.id;
      const size = prev.o === "L" ? spec.sizeL : spec.sizeP;
      if (atPos) {
        const candidate = clampRectToGrid(
          atPos[0] - size[0] / 2,
          atPos[1] - size[1] / 2,
          size[0],
          size[1],
          prev.o,
        );
        const overlaps = page.blocks.some(
          (b) => b.g[prev.o] && rectsOverlap(candidate, b.g[prev.o]!),
        );
        block.g[prev.o] = overlaps
          ? findFreeSpot(page, prev.o, size[0], size[1])
          : candidate;
      } else {
        block.g[prev.o] = findFreeSpot(page, prev.o, size[0], size[1]);
      }
      if (kind === "li") {
        block.n = page.blocks.filter((x) => x.k === "li").length + 1;
      }
      const nextPage: PortfolioPage = {
        ...page,
        blocks: [...page.blocks, block],
        man: { ...page.man, [prev.o]: 1 },
      };
      const packed = prev.auto
        ? packFillPageImages(nextPage, prev.o)
        : nextPage;
      return {
        ...prev,
        pages: prev.pages.map((p, idx) => (idx === resolvedIdx ? packed : p)),
      };
    });
    if (createdId) selectBlock(createdId);
  };

  const handleDropOnPage = useCallback(
    (
      pageIdx: number,
      ev: ReactDragEvent<HTMLDivElement>,
      [gx, gy]: [number, number],
    ) => {
      if (ev.dataTransfer.files?.length) {
        void ingestFiles(ev.dataTransfer.files, null, { pageIdx, gx, gy });
        return;
      }
      const raw = ev.dataTransfer.getData("text/plain");
      if (raw.startsWith("block|")) {
        const kind = raw.slice(6) as AddBlockKind;
        handleAddBlockToPage(pageIdx, kind, [gx, gy]);
        return;
      }
      if (raw.startsWith("lib|")) {
        const libId = raw.slice(4);
        const asset = snapshot.lib.find((a) => a.id === libId);
        if (!asset) return;
        let createdId = "";
        setSnapshot((prev) => {
          const page = prev.pages[pageIdx];
          if (!page) return prev;
          const spec = ADD_BLOCK_OPTIONS.find((a) => a.kind === "img")!;
          const block = spec.build();
          createdId = block.id;
          block.src = asset.src;
          const [w, h] = prev.o === "L" ? [8, 6] : [6, 5];
          const candidate = clampRectToGrid(
            gx - w / 2,
            gy - h / 2,
            w,
            h,
            prev.o,
          );
          const overlaps = page.blocks.some(
            (b) => b.g[prev.o] && rectsOverlap(candidate, b.g[prev.o]!),
          );
          block.g[prev.o] = overlaps
            ? findFreeSpot(page, prev.o, w, h)
            : candidate;
          return {
            ...prev,
            pages: prev.pages.map((p, idx) =>
              idx === pageIdx
                ? {
                    ...p,
                    blocks: [...p.blocks, block],
                    man: { ...p.man, [prev.o]: 1 },
                  }
                : p,
            ),
          };
        });
        if (createdId) selectBlock(createdId);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ingestFiles, snapshot.lib, selectBlock],
  );

  const updateBlockOnPage = useCallback(
    (
      pageIdx: number,
      blockId: string,
      patch: Partial<PortfolioBlock>,
      _options?: { skipAutoFill?: boolean },
    ) => {
      setSnapshot((prev) => ({
        ...prev,
        pages: prev.pages.map((p, idx) => {
          if (idx !== pageIdx) return p;
          return {
            ...p,
            blocks: p.blocks.map((b) => {
              if (b.id !== blockId) return b;
              const merged: PortfolioBlock = { ...b, ...patch };
              (Object.keys(patch) as Array<keyof PortfolioBlock>).forEach(
                (key) => {
                  if (patch[key] === undefined) {
                    delete merged[key];
                  }
                },
              );
              return merged;
            }),
          };
        }),
      }));
    },
    [],
  );

  const duplicateBlockOnPage = useCallback(
    (pageIdx: number, blockId: string) => {
      let clonedId = "";
      setSnapshot((prev) => {
        const page = prev.pages[pageIdx];
        const orig = page?.blocks.find((b) => b.id === blockId);
        if (!page || !orig) return prev;
        const copy = structuredClone(orig);
        copy.id = uid6();
        clonedId = copy.id;
        (["L", "P", "S", "F", "T"] as const).forEach((fmt) => {
          if (copy.g[fmt]) {
            copy.g[fmt] = [
              copy.g[fmt]![0] + 1,
              copy.g[fmt]![1] + 1,
              copy.g[fmt]![2],
              copy.g[fmt]![3],
            ];
          }
        });
        return {
          ...prev,
          pages: prev.pages.map((p, idx) =>
            idx === pageIdx
              ? {
                  ...p,
                  blocks: [...p.blocks, copy],
                  man: { ...p.man, [prev.o]: 1 },
                }
              : p,
          ),
        };
      });
      if (clonedId) selectBlock(clonedId);
    },
    [selectBlock],
  );

  const deleteBlockOnPage = useCallback(
    (pageIdx: number, blockId: string) => {
      setSnapshot((prev) => ({
        ...prev,
        pages: prev.pages.map((p, idx) => {
          if (idx !== pageIdx) return p;
          const filtered: PortfolioPage = {
            ...p,
            blocks: p.blocks.filter((b) => b.id !== blockId),
          };
          return prev.auto ? packFillPageImages(filtered, prev.o) : filtered;
        }),
      }));
      if (selectedBlockId === blockId) selectBlock(null);
      if (cropBlockId === blockId) setCropBlockId(null);
    },
    [selectedBlockId, cropBlockId, selectBlock],
  );

  const handleMoveOrSwap = useCallback(
    (
      pageIdx: number,
      blockId: string,
      nextRect: GridRect,
      swapWithId: string | null,
      isResize: boolean,
    ) => {
      setSnapshot((prev) => ({
        ...prev,
        pages: prev.pages.map((p, idx) => {
          if (idx !== pageIdx) return p;
          const moving = p.blocks.find((b) => b.id === blockId);
          if (!moving) return p;
          const origRect = moving.g[prev.o];
          const updatedBlocks = p.blocks.map((b) => {
            if (b.id === blockId) {
              return {
                ...b,
                ...(isResize ? { lock: 1 as const } : {}),
                g: { ...b.g, [prev.o]: nextRect },
              };
            }
            if (swapWithId && b.id === swapWithId && origRect) {
              return {
                ...b,
                g: { ...b.g, [prev.o]: origRect },
              };
            }
            return b;
          });
          const nextPage: PortfolioPage = {
            ...p,
            blocks: updatedBlocks,
            man: { ...p.man, [prev.o]: 1 },
          };
          if (!prev.auto) return nextPage;
          const skipIds = new Set<string>([blockId]);
          if (swapWithId) skipIds.add(swapWithId);
          return packFillPageImages(nextPage, prev.o, skipIds);
        }),
      }));
    },
    [],
  );

  const handleCommitInlineText = useCallback(
    (
      pageIdx: number,
      blockId: string,
      field: "t" | "t2" | "n",
      value: string,
    ) => {
      setSnapshot((prev) => {
        const page = prev.pages[pageIdx];
        const block = page?.blocks.find((b) => b.id === blockId);
        if (!page || !block) return prev;

        if (field === "t" && block.bind) {
          const { nextInfo, updated } = setStudioBindValue(
            prev.info,
            block.bind,
            value,
          );
          if (updated) {
            return { ...prev, info: nextInfo };
          }
          return {
            ...prev,
            pages: prev.pages.map((p, idx) =>
              idx === pageIdx
                ? {
                    ...p,
                    blocks: p.blocks.map((b) =>
                      b.id === blockId ? { ...b, bind: undefined, t: value } : b,
                    ),
                  }
                : p,
            ),
          };
        }

        return {
          ...prev,
          pages: prev.pages.map((p, idx) =>
            idx === pageIdx
              ? {
                  ...p,
                  blocks: p.blocks.map((b) =>
                    b.id === blockId ? { ...b, [field]: value } : b,
                  ),
                }
              : p,
          ),
        };
      });
    },
    [],
  );

  const handleUpdateTextFitScales = useCallback(
    (pageIdx: number, updates: Record<string, number>) => {
      setSnapshot((prev) => ({
        ...prev,
        pages: prev.pages.map((p, idx) => {
          if (idx !== pageIdx) return p;
          let changed = false;
          const blocks = p.blocks.map((b) => {
            const nextScale = updates[b.id];
            if (nextScale == null) return b;
            const prevScale = b.sf?.[prev.o] ?? 1;
            if (Math.abs(prevScale - nextScale) < 0.005) return b;
            changed = true;
            const nextSf = { ...(b.sf ?? {}) };
            if (nextScale === 1) delete nextSf[prev.o];
            else nextSf[prev.o] = nextScale;
            return { ...b, sf: nextSf };
          });
          return changed ? { ...p, blocks } : p;
        }),
      }));
    },
    [],
  );

  // Scoped keyboard shortcuts (Undo/Redo, Save Ctrl+S, P preview, Esc deselect, Arrows nudge, Ctrl+D duplicate, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (previewOpen || exportModalOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && lower === "s") {
        e.preventDefault();
        void handleSaveCurrent();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))
      ) {
        return;
      }

      if (mod && lower === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && lower === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!mod && lower === "p") {
        e.preventDefault();
        selectBlock(null);
        setPreviewOpen(true);
        return;
      }
      if (e.key === "Escape") {
        if (popover) {
          setPopover(null);
          return;
        }
        if (cropBlockId) {
          setCropBlockId(null);
          return;
        }
        if (selectedBlockId) {
          selectBlock(null);
        }
        return;
      }

      if (!selectedContext) return;
      const { pageIndex, block } = selectedContext;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteBlockOnPage(pageIndex, block.id);
        return;
      }
      if (mod && lower === "d") {
        e.preventDefault();
        duplicateBlockOnPage(pageIndex, block.id);
        return;
      }
      if (!mod && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const [cols, rows] = FORMAT_META[snapshot.o];
        const rect = [...(block.g[snapshot.o] ?? [0, 0, 4, 3])] as GridRect;
        if (e.key === "ArrowLeft") rect[0] = Math.max(0, rect[0] - step);
        if (e.key === "ArrowRight")
          rect[0] = Math.min(cols - rect[2], rect[0] + step);
        if (e.key === "ArrowUp") rect[1] = Math.max(0, rect[1] - step);
        if (e.key === "ArrowDown")
          rect[1] = Math.min(rows - rect[3], rect[1] + step);

        setSnapshot((prev) => ({
          ...prev,
          pages: prev.pages.map((p, idx) =>
            idx === pageIndex
              ? {
                  ...p,
                  man: { ...p.man, [prev.o]: 1 },
                  blocks: p.blocks.map((b) =>
                    b.id === block.id
                      ? { ...b, g: { ...b.g, [prev.o]: rect } }
                      : b,
                  ),
                }
              : p,
          ),
        }));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    previewOpen,
    exportModalOpen,
    popover,
    cropBlockId,
    selectedBlockId,
    selectedContext,
    snapshot.o,
    handleUndo,
    handleRedo,
    handleSaveCurrent,
    selectBlock,
    deleteBlockOnPage,
    duplicateBlockOnPage,
  ]);

  // Close floating popovers when clicking outside
  useEffect(() => {
    if (!popover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-pf-popover]")) return;
      setPopover(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [popover]);

  // Export offscreen React page renderer
  const activeExportRootRef = useRef<Root | null>(null);
  const renderPageIntoHost = useCallback(
    async (
      pageIndex: number,
      host: HTMLElement,
      adaptiveSize: [number, number] | null,
    ): Promise<HTMLElement> => {
      activeExportRootRef.current?.unmount();
      activeExportRootRef.current = null;
      host.innerHTML = "";
      const mountNode = document.createElement("div");
      host.appendChild(mountNode);

      const targetPage = snapshot.pages[pageIndex];
      if (!targetPage) throw new Error("Page not found");

      const root = createRoot(mountNode);
      activeExportRootRef.current = root;

      flushSync(() => {
        root.render(
          <PortfolioPageCanvas
            page={targetPage}
            pageIndex={pageIndex}
            format={snapshot.o}
            style={snapshot.st}
            info={snapshot.info}
            blurredBgUrl={blurredBgUrl}
            scale={1}
            edit={false}
            selectedBlockId={null}
            cropBlockId={null}
            autoAdapt={Boolean(snapshot.sw.adapt)}
            autoFitText={Boolean(snapshot.sw.fit)}
            adaptiveSize={adaptiveSize}
          />,
        );
      });

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      const pageEl = mountNode.querySelector<HTMLElement>(".rv-pf-page");
      if (!pageEl) throw new Error("Failed to mount portfolio page");
      return pageEl;
    },
    [snapshot, blurredBgUrl],
  );

  const handleConfirmExport = async (opts: {
    format: "pdf" | "png" | "jpg";
    sizeIndex: number;
    layoutMode: "adapt" | "fit" | "fill";
    scope: "all" | "cur";
  }) => {
    setExportModalOpen(false);
    setExportBusy(true);
    selectBlock(null);
    setCropBlockId(null);

    try {
      if (opts.format === "pdf") {
        await exportPortfolioPdf({
          pages: snapshot.pages,
          format: snapshot.o,
          style: snapshot.st,
          info: snapshot.info,
          renderPageIntoHost,
          onProgress: setStatusMessage,
        });
        toast.success("Portfolio PDF exported");
      } else {
        await exportPortfolioSocialImages({
          pages: snapshot.pages,
          activePageIndex,
          format: snapshot.o,
          style: snapshot.st,
          info: snapshot.info,
          imageFormat: opts.format,
          sizeIndex: opts.sizeIndex,
          layoutMode: opts.layoutMode,
          scope: opts.scope,
          renderPageIntoHost,
          onProgress: setStatusMessage,
        });
        toast.success("Portfolio images exported");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed";
      setStatusMessage(`Export failed: ${msg}`);
      toast.error(msg);
    } finally {
      activeExportRootRef.current?.unmount();
      activeExportRootRef.current = null;
      setExportBusy(false);
    }
  };

  // Download / Open JSON backup + Social Caption
  const handleSaveJson = () => {
    const blob = new Blob([JSON.stringify(snapshot)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeItem
      ? `${activeItem.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-case-study.json`
      : "portfolio-project.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatusMessage("JSON backup ready");
    toast.success("Downloaded JSON backup");
  };

  const handleOpenJson = async (file: File) => {
    const text = await file.text();
    const parsed = parsePortfolioProjectJson(text);
    if (!parsed) {
      setStatusMessage("Could not open that file");
      toast.error("Invalid Portfolio Studio JSON file.");
      return;
    }
    const next = hydrateProjectSnapshot(parsed, db);
    setSnapshot(next);
    setSelectedBlockId(null);
    setCropBlockId(null);
    toast.success("Opened studio project");
  };

  const handleCopyCaption = async () => {
    const caption = buildSocialCaptionFromSnapshot(snapshot);
    try {
      await navigator.clipboard.writeText(caption);
      setCopiedCaption(true);
      toast.success("Social caption copied to clipboard");
      window.setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      toast.error("Could not copy caption to clipboard");
    }
  };

  // Resizable sidebars on desktop
  const startSplitterDrag = (side: "left" | "right", startX: number) => {
    const baseW = side === "left" ? leftWidth : rightWidth;
    const sign = side === "left" ? 1 : -1;
    const onMove = (m: PointerEvent) => {
      const next = Math.min(440, Math.max(220, baseW + sign * (m.clientX - startX)));
      if (side === "left") setLeftWidth(next);
      else setRightWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const [, , pageW, pageH] = FORMAT_META[snapshot.o];
  const scaleK =
    zoomSetting === "fit"
      ? Math.max(0.22, Math.min(1, canvasAreaWidth / pageW))
      : Number(zoomSetting);

  const desktopCols = `${leftOpen ? `${leftWidth}px ` : ""}minmax(0,1fr)${rightOpen ? ` ${rightWidth}px` : ""}`;

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5",
        projectContext
          ? "h-full min-h-0"
          : "lg:h-[calc(100dvh-146px)] lg:min-h-[560px]",
      )}
    >
      {/* Hidden file inputs */}
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files?.length) {
            void ingestFiles(files, replaceTargetBlockIdRef.current);
          }
          replaceTargetBlockIdRef.current = null;
          e.target.value = "";
        }}
      />
      <input
        ref={openJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleOpenJson(file);
          e.target.value = "";
        }}
      />

      {/* Unified Studio Command Top Bar — Single streamlined bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2 shadow-xs">
        {/* Left group: Context / Source + Undo / Redo */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {projectContext?.onClose ? (
            <button
              type="button"
              onClick={projectContext.onClose}
              aria-label="Close case study editor"
              title="Close editor"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/30"
            >
              <X className="h-3.5 w-3.5" />
              <span className="max-w-[160px] truncate sm:max-w-[220px]">
                {activeItem?.title || "Close"}
              </span>
            </button>
          ) : (
            <select
              aria-label="Active portfolio deck or project"
              value={activeSourceKey}
              onChange={(e) => setActiveSourceKey(e.target.value)}
              className="field min-h-[36px] max-w-[220px] px-2.5 py-1 text-base sm:text-xs"
            >
              <option value="deck">Master Portfolio Deck</option>
              {showcaseItems.length > 0 && (
                <optgroup label="Project Case Studies">
                  {showcaseItems.map((it) => {
                    const key = caseStudyKey(it.source, it.id);
                    return (
                      <option key={key} value={key}>
                        {it.projectGroup ? `${it.projectGroup} · ` : ""}
                        {it.title}
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>
          )}

          <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

          <button
            type="button"
            onClick={handleUndo}
            disabled={!historyMeta.canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Undo</span>
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!historyMeta.canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Redo</span>
          </button>
        </div>

        {/* Center group: Format & Zoom */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Page orientation & format"
            className="inline-flex overflow-hidden rounded-xl border border-border bg-background/70"
          >
            {(
              [
                { id: "L", label: "Horizontal", Icon: RectangleHorizontal },
                { id: "P", label: "Vertical", Icon: RectangleVertical },
                { id: "S", label: "Square", Icon: Square },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = snapshot.o === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => setSnapshot((prev) => ({ ...prev, o: id }))}
                  className={cn(
                    "inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className={cn(!active && "hidden xl:inline")}>
                    {label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              title="More formats (Portrait 4:5, Story 9:16)"
              aria-label="More page formats"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setPopover((p) =>
                  p?.kind === "orient" ? null : { kind: "orient", rect },
                );
              }}
              className={cn(
                "inline-flex min-h-[36px] items-center gap-1 border-l border-border px-2 text-xs font-medium transition-colors",
                snapshot.o === "F" || snapshot.o === "T"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {(snapshot.o === "F" || snapshot.o === "T") && (
                <span className="hidden sm:inline">
                  {FORMAT_NAMES[snapshot.o]}
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          <select
            aria-label="Canvas zoom"
            title="Zoom"
            value={zoomSetting}
            onChange={(e) => setZoomSetting(e.target.value as ZoomSetting)}
            className="field min-h-[36px] w-auto px-2.5 py-1 text-base sm:text-xs"
          >
            <option value="fit">Fit</option>
            <option value="0.5">50%</option>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
          </select>
        </div>

        {/* Right group: Panels, Tools popover, Preview, Save, Export */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="hidden max-w-[140px] truncate px-1 text-[0.72rem] text-muted-foreground 2xl:inline">
            {isDirty && isProjectMode ? "Unsaved changes" : statusMessage}
          </span>
          {cloudUploadProgress && (
            <div className="flex min-w-[150px] flex-col gap-1 rounded-lg border border-border bg-surface-2 px-2 py-1.5" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span className="max-w-[105px] truncate">{cloudUploadProgress.stage === "saving" ? "Saving library details" : cloudUploadProgress.stage === "verifying" ? "Verifying original" : cloudUploadProgress.stage === "authorizing" ? "Preparing upload" : cloudUploadProgress.fileName}</span>
                <span className="tabular-nums">{cloudUploadProgress.percent}%</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${cloudUploadProgress.percent}%` }} />
              </div>
            </div>
          )}
          {!isProjectMode && (
            <button
              type="button"
              onClick={() => setMigrationPreviewOpen(true)}
              title="Review legacy case studies before cloud migration"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground hover:border-foreground/30"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Migration review</span>
            </button>
          )}
          {pendingCloudMetadata.length > 0 && (
            <button
              type="button"
              onClick={() => void retryPendingCloudMetadata()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 text-xs font-medium text-foreground hover:bg-amber-500/15"
              title="Retry saving metadata for uploaded originals"
            >
              <Upload className="h-3.5 w-3.5" />
              Retry metadata ({pendingCloudMetadata.length})
            </button>
          )}

          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            title="Toggle left assets panel"
            aria-label="Toggle left assets panel"
            className={cn(
              "hidden min-h-[36px] items-center justify-center rounded-xl border px-2.5 text-xs transition-colors lg:inline-flex",
              leftOpen
                ? "border-border bg-surface-2 text-foreground"
                : "border-border/60 bg-background/60 text-muted-foreground",
            )}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            title="Toggle right design inspector"
            aria-label="Toggle right design inspector"
            className={cn(
              "hidden min-h-[36px] items-center justify-center rounded-xl border px-2.5 text-xs transition-colors lg:inline-flex",
              rightOpen
                ? "border-border bg-surface-2 text-foreground"
                : "border-border/60 bg-background/60 text-muted-foreground",
            )}
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setPopover((p) =>
                p?.kind === "tools" ? null : { kind: "tools", rect },
              );
            }}
            title="Tools, JSON backup, Caption & Smart switches"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground hover:border-foreground/30"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-accent-blue" />
            <span className="hidden sm:inline">Tools</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          <button
            type="button"
            onClick={() => {
              selectBlock(null);
              setPreviewOpen(true);
            }}
            title="Preview presentation (P)"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground hover:border-foreground/30"
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Preview</span>
          </button>

          {isProjectMode && (
            <button
              type="button"
              onClick={() => void handleSaveCurrent()}
              title="Save case study to project (Ctrl+S)"
              className={cn(
                "inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
                isDirty
                  ? "border-primary bg-primary/15 text-primary hover:bg-primary/25"
                  : "border-border bg-surface-2 text-foreground hover:border-foreground/30",
              )}
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save</span>
            </button>
          )}

          <button
            type="button"
            disabled={exportBusy}
            onClick={() => setExportModalOpen(true)}
            title="Export PDF or social images"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{exportBusy ? "Exporting…" : "Export…"}</span>
          </button>
        </div>
      </header>

      {/* Mobile / Tablet Pane Switcher (< lg) */}
      <div className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1 lg:hidden">
        {(
          [
            { id: "canvas", label: "Canvas" },
            { id: "left", label: "Assets & Layouts" },
            { id: "right", label: "Design & Box" },
          ] as const
        ).map((pane) => (
          <button
            key={pane.id}
            type="button"
            onClick={() => setMobileDrawer(pane.id)}
            className={cn(
              "min-h-[42px] rounded-lg px-2 text-xs font-medium transition-colors",
              mobileDrawer === pane.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {pane.label}
          </button>
        ))}
      </div>

      {/* Main 3-Column Independent-Scroll Workbench */}
      <div
        className="relative min-h-0 flex-1 items-stretch gap-3 lg:grid"
        style={{ gridTemplateColumns: desktopCols }}
      >
        {/* Left Sidebar */}
        <aside
          aria-label="Portfolio assets and templates"
          className={cn(
            "rounded-2xl border border-border bg-card/95 p-3.5 shadow-xs lg:h-full lg:overflow-y-auto",
            !leftOpen && "lg:hidden",
            mobileDrawer === "left" ? "block" : "hidden lg:block",
          )}
        >
          <StudioLeftPanel
            activeTab={leftTab}
            onTabChange={setLeftTab}
            isProjectMode={isProjectMode}
            pages={snapshot.pages}
            activePageIndex={activePageIndex}
            library={snapshot.lib}
            extraDocs={extraDocs}
            usedSrcSet={usedSrcSet}
            customTemplates={snapshot.ct}
            info={snapshot.info}
            isPullingStudioMedia={pullingMedia}
            cloudAssets={cloudAssets}
            isLoadingCloudAssets={loadingCloudAssets}
            onLoadCloudAssets={() => void handleLoadCloudAssets()}
            onImportCloudAsset={(asset) => void handleImportCloudAsset(asset)}
            onMigrateLocalDeck={() => void handleMigrateLocalDeck()}
            isMigratingLocalDeck={isMigratingDeck}
            migrationProgress={migrationProgress}
            onSelectPage={handleSelectPage}
            onAddBlankPage={handleAddBlankPage}
            onUploadFiles={(files) => void ingestFiles(files)}
            onPullStudioMedia={() => void handlePullStudioMedia()}
            onAutoBuildFromAssets={handleAutoBuildFromAssets}
            onAssignAsset={handleAssignAsset}
            onDeleteAsset={handleDeleteAsset}
            onDeleteExtraDoc={isProjectMode ? handleDeleteExtraDoc : undefined}
            onAddBlockToActivePage={(kind) =>
              handleAddBlockToPage(activePageIndex, kind)
            }
            onBuildPortfolioKit={handleBuildPortfolioKit}
            onAddTemplatePage={handleAddTemplatePage}
            onApplyCustomTemplate={(ct) => {
              const targetIdx = snapshot.pages.length;
              setSnapshot((prev) => {
                const page = fillPageWithFreeImages(
                  { id: uid6(), blocks: cloneBlocks(ct.blocks) },
                  prev.lib,
                  prev.pages,
                );
                return { ...prev, pages: [...prev.pages, page] };
              });
              window.setTimeout(() => handleSelectPage(targetIdx), 60);
            }}
            onOverwriteCustomTemplate={(id) => {
              const cur = snapshot.pages[activePageIndex];
              if (!cur) return;
              setSnapshot((prev) => ({
                ...prev,
                ct: prev.ct.map((c) =>
                  c.id === id
                    ? { ...c, blocks: stripImagesFromBlocks(cur.blocks) }
                    : c,
                ),
              }));
              toast.success("Updated custom template from current page");
            }}
            onRenameCustomTemplate={(id, name) =>
              setSnapshot((prev) => ({
                ...prev,
                ct: prev.ct.map((c) => (c.id === id ? { ...c, name } : c)),
              }))
            }
            onDeleteCustomTemplate={(id) =>
              setSnapshot((prev) => ({
                ...prev,
                ct: prev.ct.filter((c) => c.id !== id),
              }))
            }
            onUpdateInfo={(patch) =>
              setSnapshot((prev) => ({
                ...prev,
                info: { ...prev.info, ...patch },
              }))
            }
            onSyncInfoFromSettings={() => {
              setSnapshot((prev) => ({
                ...prev,
                info: buildDefaultStudioInfoFromDB(db),
              }));
              toast.success("Synced Studio info from RothVan Settings");
            }}
          />
        </aside>

        {/* Left Splitter */}
        {leftOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize left panel"
            onPointerDown={(e) => {
              e.preventDefault();
              startSplitterDrag("left", e.clientX);
            }}
            className="hidden cursor-col-resize rounded-full transition-colors hover:bg-accent-blue/40 lg:block"
            style={{
              position: "absolute",
              top: 12,
              bottom: 12,
              left: `${leftWidth + 2}px`,
              width: "8px",
              zIndex: 10,
            }}
          />
        )}

        {/* Center Canvas Column */}
        <section
          ref={canvasAreaRef}
          className={cn(
            "min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1",
            mobileDrawer === "canvas" ? "block" : "hidden lg:block",
          )}
        >
          {/* Pages Stack */}
          <div ref={pagesListRef} className="space-y-6 overflow-x-auto pb-6">
            {snapshot.pages.map((page, pageIdx) => (
              <div
                key={page.id}
                data-page-idx={pageIdx}
                onPointerDownCapture={() => setActivePageIndex(pageIdx)}
                className="mx-auto w-max max-w-full"
              >
                {/* Compact Per-Page Dock Bar */}
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className={cn(
                      "text-xs font-semibold transition-colors",
                      activePageIndex === pageIdx
                        ? "text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    Page {String(pageIdx + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1" />
                  <div className="inline-flex items-center gap-0.5 rounded-xl border border-border bg-card/90 p-1 shadow-xs">
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPopover((p) =>
                          p?.kind === "add" && p.pageIdx === pageIdx
                            ? null
                            : { kind: "add", pageIdx, rect },
                        );
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-foreground hover:bg-surface-2"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPopover((p) =>
                          p?.kind === "lay" && p.pageIdx === pageIdx
                            ? null
                            : { kind: "lay", pageIdx, rect },
                        );
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-foreground hover:bg-surface-2"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      <span>Layout</span>
                    </button>
                    <button
                      type="button"
                      title="Auto-fill photos and gaps"
                      aria-label="Auto-fill photos and gaps"
                      onClick={() => {
                        setSnapshot((prev) => {
                          const target = prev.pages[pageIdx];
                          if (!target) return prev;
                          const withImgs = fillPageWithFreeImages(
                            target,
                            prev.lib,
                            prev.pages,
                          );
                          const packed = packFillPageImages(
                            withImgs,
                            prev.o,
                            new Set(),
                            true,
                          );
                          return {
                            ...prev,
                            pages: prev.pages.map((p, idx) =>
                              idx === pageIdx ? packed : p,
                            ),
                          };
                        });
                      }}
                      className="grid h-[30px] w-[30px] place-items-center rounded-lg text-foreground hover:bg-surface-2"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                    </button>
                    <span className="mx-1 h-4 w-px bg-border" />
                    <button
                      type="button"
                      title="Move page up"
                      aria-label="Move page up"
                      disabled={pageIdx === 0}
                      onClick={() =>
                        setSnapshot((prev) => {
                          if (pageIdx <= 0) return prev;
                          const copy = [...prev.pages];
                          [copy[pageIdx - 1], copy[pageIdx]] = [
                            copy[pageIdx]!,
                            copy[pageIdx - 1]!,
                          ];
                          return { ...prev, pages: copy };
                        })
                      }
                      className="grid h-[30px] w-[30px] place-items-center rounded-lg text-foreground hover:bg-surface-2 disabled:opacity-35"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Move page down"
                      aria-label="Move page down"
                      disabled={pageIdx >= snapshot.pages.length - 1}
                      onClick={() =>
                        setSnapshot((prev) => {
                          if (pageIdx >= prev.pages.length - 1) return prev;
                          const copy = [...prev.pages];
                          [copy[pageIdx], copy[pageIdx + 1]] = [
                            copy[pageIdx + 1]!,
                            copy[pageIdx]!,
                          ];
                          return { ...prev, pages: copy };
                        })
                      }
                      className="grid h-[30px] w-[30px] place-items-center rounded-lg text-foreground hover:bg-surface-2 disabled:opacity-35"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="More page actions"
                      aria-label="More page actions"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPopover((p) =>
                          p?.kind === "more" && p.pageIdx === pageIdx
                            ? null
                            : { kind: "more", pageIdx, rect },
                        );
                      }}
                      className="grid h-[30px] w-[30px] place-items-center rounded-lg text-foreground hover:bg-surface-2"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Scaled Page Artboard Container */}
                <div
                  className="rv-pf-sc"
                  style={{
                    width: `${pageW * scaleK}px`,
                    height: `${pageH * scaleK}px`,
                  }}
                >
                  <PortfolioPageCanvas
                    page={page}
                    pageIndex={pageIdx}
                    format={snapshot.o}
                    style={snapshot.st}
                    info={snapshot.info}
                    blurredBgUrl={blurredBgUrl}
                    scale={scaleK}
                    edit
                    selectedBlockId={selectedBlockId}
                    cropBlockId={cropBlockId}
                    autoAdapt={Boolean(snapshot.sw.adapt)}
                    autoFitText={Boolean(snapshot.sw.fit)}
                    onSelectBlock={selectBlock}
                    onToggleCrop={setCropBlockId}
                    onPickImageForBlock={(blockId) => {
                      replaceTargetBlockIdRef.current = blockId;
                      replaceInputRef.current?.click();
                    }}
                    onDropOnImageBlock={(
                      ev: ReactDragEvent<HTMLDivElement>,
                      blockId,
                    ) => {
                      ev.preventDefault();
                      if (ev.dataTransfer.files?.length) {
                        void ingestFiles(ev.dataTransfer.files, blockId);
                        return;
                      }
                      const raw = ev.dataTransfer.getData("text/plain");
                      if (raw.startsWith("lib|")) {
                        const libId = raw.slice(4);
                        const asset = snapshot.lib.find((a) => a.id === libId);
                        if (asset) {
                          updateBlockOnPage(pageIdx, blockId, {
                            src: asset.src,
                          });
                        }
                      }
                    }}
                    onDropOnPage={(ev, gridPos) =>
                      handleDropOnPage(pageIdx, ev, gridPos)
                    }
                    onCommitInlineText={(blockId, field, value) =>
                      handleCommitInlineText(pageIdx, blockId, field, value)
                    }
                    onUpdateBlock={(blockId, patch, opts) =>
                      updateBlockOnPage(pageIdx, blockId, patch, opts)
                    }
                    onDuplicateBlock={(blockId) =>
                      duplicateBlockOnPage(pageIdx, blockId)
                    }
                    onDeleteBlock={(blockId) =>
                      deleteBlockOnPage(pageIdx, blockId)
                    }
                    onMoveOrSwapBlock={(
                      blockId,
                      nextRect,
                      swapWithId,
                      isResize,
                    ) =>
                      handleMoveOrSwap(
                        pageIdx,
                        blockId,
                        nextRect,
                        swapWithId,
                        isResize,
                      )
                    }
                    onUpdateTextFitScales={(updates) =>
                      handleUpdateTextFitScales(pageIdx, updates)
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right Splitter */}
        {rightOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize right panel"
            onPointerDown={(e) => {
              e.preventDefault();
              startSplitterDrag("right", e.clientX);
            }}
            className="hidden cursor-col-resize rounded-full transition-colors hover:bg-accent-blue/40 lg:block"
            style={{
              position: "absolute",
              top: 12,
              bottom: 12,
              right: `${rightWidth + 2}px`,
              width: "8px",
              zIndex: 10,
            }}
          />
        )}

        {/* Right Inspector Sidebar */}
        <aside
          aria-label="Design and selected box inspector"
          className={cn(
            "rounded-2xl border border-border bg-card/95 p-3.5 shadow-xs lg:h-full lg:overflow-y-auto",
            !rightOpen && "lg:hidden",
            mobileDrawer === "right" ? "block" : "hidden lg:block",
          )}
        >
          <StudioRightPanel
            activeTab={rightTab}
            onTabChange={setRightTab}
            style={snapshot.st}
            format={snapshot.o}
            info={snapshot.info}
            selectedBlock={selectedContext?.block ?? null}
            selectedPageIndex={selectedContext?.pageIndex ?? 0}
            customPresets={snapshot.cp}
            selectedPresetKey={snapshot.pk}
            onUpdateStyle={(patch) =>
              setSnapshot((prev) => ({
                ...prev,
                st: {
                  ...prev.st,
                  ...patch,
                  pad:
                    patch.pad != null ? Math.max(16, patch.pad) : prev.st.pad,
                },
              }))
            }
            onSelectPreset={(presetId) =>
              setSnapshot((prev) => ({
                ...prev,
                pk: ["b", presetId],
                st: buildPresetStyle(presetId, prev.st.bgSrc),
              }))
            }
            onSelectCustomPreset={(name) =>
              setSnapshot((prev) => {
                const custom = prev.cp[name];
                if (!custom) return prev;
                return {
                  ...prev,
                  pk: ["c", name],
                  st: {
                    ...BASE_STYLE,
                    ...custom,
                    ...(prev.st.bgSrc ? { bgSrc: prev.st.bgSrc } : {}),
                  },
                };
              })
            }
            onSaveCustomPreset={(name) => {
              setSnapshot((prev) => {
                const { bgSrc: _bg, ...styleRest } = prev.st;
                return {
                  ...prev,
                  cp: { ...prev.cp, [name]: styleRest },
                  pk: ["c", name],
                };
              });
              toast.success(`Saved preset "${name}"`);
            }}
            onDeleteCustomPreset={(name) =>
              setSnapshot((prev) => {
                const nextCp = { ...prev.cp };
                delete nextCp[name];
                return { ...prev, cp: nextCp };
              })
            }
            onResetToSelectedPreset={() => {
              setSnapshot((prev) => {
                const [kind, key] = prev.pk;
                if (kind === "b") {
                  return {
                    ...prev,
                    st: buildPresetStyle(key, prev.st.bgSrc),
                  };
                }
                const custom = prev.cp[key];
                if (!custom) return prev;
                return {
                  ...prev,
                  st: {
                    ...BASE_STYLE,
                    ...custom,
                    ...(prev.st.bgSrc ? { bgSrc: prev.st.bgSrc } : {}),
                  },
                };
              });
            }}
            onUploadBgImage={(file) => {
              void readImageFileAsDataUrl(file).then((bgSrc) => {
                if (!bgSrc) return;
                setSnapshot((prev) => ({
                  ...prev,
                  st: { ...prev.st, bgm: "image", bgSrc },
                }));
              });
            }}
            onUpdateSelectedBlock={(patch) => {
              if (!selectedContext) return;
              updateBlockOnPage(
                selectedContext.pageIndex,
                selectedContext.block.id,
                patch,
              );
            }}
            onResetSelectedBlock={() => {
              if (!selectedContext) return;
              const isImg = selectedContext.block.k === "img";
              updateBlockOnPage(
                selectedContext.pageIndex,
                selectedContext.block.id,
                isImg
                  ? {
                      fit: undefined,
                      zoom: undefined,
                      px: undefined,
                      py: undefined,
                      op: undefined,
                      fx: undefined,
                      fy: undefined,
                      rad: undefined,
                      rc: undefined,
                      lock: undefined,
                    }
                  : {
                      ff: undefined,
                      fs: undefined,
                      fw: undefined,
                      al: undefined,
                      col: undefined,
                      bg: undefined,
                      it: undefined,
                      un: undefined,
                      uc: undefined,
                      ls: undefined,
                      lh: undefined,
                      cs: undefined,
                      bl: undefined,
                    },
              );
            }}
            onReplaceSelectedImage={(blockId) => {
              replaceTargetBlockIdRef.current = blockId;
              replaceInputRef.current?.click();
            }}
            onDuplicateSelectedBlock={(blockId) => {
              if (!selectedContext) return;
              duplicateBlockOnPage(selectedContext.pageIndex, blockId);
            }}
            onDeleteSelectedBlock={(blockId) => {
              if (!selectedContext) return;
              deleteBlockOnPage(selectedContext.pageIndex, blockId);
            }}
            onDeselectBlock={() => selectBlock(null)}
          />
        </aside>
      </div>

      {/* Contextual Popovers */}
      {popover && (
        <Portal>
          <PopoverMenu
            popover={popover}
            snapshot={snapshot}
            copiedCaption={copiedCaption}
            onClose={() => setPopover(null)}
            onSelectFormat={(fmt) =>
              setSnapshot((prev) => ({ ...prev, o: fmt }))
            }
            onOpenJson={() => openJsonInputRef.current?.click()}
            onSaveJson={handleSaveJson}
            onCopyCaption={() => void handleCopyCaption()}
            onToggleSwitch={(key, checked) => {
              setSnapshot((prev) => {
                if (key === "fill") {
                  const auto = checked ? (1 as const) : (0 as const);
                  return {
                    ...prev,
                    auto,
                    pages: auto
                      ? prev.pages.map((p) => packFillPageImages(p, prev.o))
                      : prev.pages,
                  };
                }
                if (key === "foot") {
                  return {
                    ...prev,
                    info: { ...prev.info, footer: checked ? 1 : 0 },
                  };
                }
                return {
                  ...prev,
                  sw: {
                    ...prev.sw,
                    [key]: checked ? 1 : 0,
                  } as SmartSwitches,
                };
              });
            }}
            onAddBlock={(pageIdx, kind) => {
              handleAddBlockToPage(pageIdx, kind);
              setPopover(null);
            }}
            onSwitchLayout={(pageIdx, templateId, customTpl) => {
              handleSwitchPageTemplate(pageIdx, templateId, customTpl);
              setPopover(null);
            }}
            onReAdaptPage={(pageIdx) => {
              setSnapshot((prev) => ({
                ...prev,
                pages: prev.pages.map((p, idx) => {
                  if (idx !== pageIdx) return p;
                  const nextMan = { ...(p.man ?? {}) };
                  delete nextMan[prev.o];
                  return {
                    ...p,
                    man: nextMan,
                    blocks: p.blocks.map((b) => {
                      const g = { ...b.g };
                      delete g[prev.o];
                      return { ...b, g };
                    }),
                  };
                }),
              }));
              setPopover(null);
            }}
            onDuplicatePage={(pageIdx) => {
              setSnapshot((prev) => {
                const target = prev.pages[pageIdx];
                if (!target) return prev;
                const copy: PortfolioPage = {
                  ...structuredClone(target),
                  id: uid6(),
                  blocks: cloneBlocks(target.blocks),
                };
                const pages = [...prev.pages];
                pages.splice(pageIdx + 1, 0, copy);
                return { ...prev, pages };
              });
              setPopover(null);
            }}
            onSavePageAsTemplate={(pageIdx) => {
              const target = snapshot.pages[pageIdx];
              if (!target) return;
              setSnapshot((prev) => ({
                ...prev,
                ct: [
                  ...prev.ct,
                  {
                    id: uid6(),
                    name: `Template ${prev.ct.length + 1}`,
                    blocks: stripImagesFromBlocks(target.blocks),
                  },
                ],
              }));
              setLeftOpen(true);
              setLeftTab("layouts");
              setPopover(null);
              toast.success("Saved page to My templates");
            }}
            onDeletePage={(pageIdx) => {
              setSnapshot((prev) => {
                if (prev.pages.length <= 1) {
                  toast.info("At least one page is required.");
                  return prev;
                }
                return {
                  ...prev,
                  pages: prev.pages.filter((_, idx) => idx !== pageIdx),
                };
              });
              setPopover(null);
            }}
          />
        </Portal>
      )}

      {migrationPreviewOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-3 sm:p-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMigrationPreviewOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="legacy-migration-title"
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <h2 id="legacy-migration-title" className="text-base font-semibold text-foreground">Legacy case study migration review</h2>
                <p className="mt-1 text-xs text-muted-foreground">Read-only inventory. No uploads, cloud writes, or local changes happen in this preview.</p>
              </div>
              <button type="button" onClick={() => setMigrationPreviewOpen(false)} aria-label="Close migration review" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-surface-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            {(() => {
              const inventory = buildLegacyCaseStudyMigrationInventory(db, showcaseItems);
              const stats = [
                { label: "Total", value: inventory.total },
                { label: "Ready", value: inventory.ready },
                { label: "Local media", value: inventory.localMedia },
                { label: "Missing source", value: inventory.missingSource },
                { label: "Already synced", value: inventory.alreadySynced },
              ];
              return (
                <>
                  <div className="grid grid-cols-2 gap-2 border-b border-border p-4 sm:grid-cols-5">
                    {stats.map((stat) => (
                      <div key={stat.label} className="rounded-xl border border-border bg-surface-2 px-3 py-2">
                        <p className="text-[0.68rem] text-muted-foreground">{stat.label}</p>
                        <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{stat.value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                    {inventory.entries.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
                        <p className="text-sm font-medium text-foreground">No saved legacy case studies found</p>
                        <p className="mt-1 text-xs text-muted-foreground">New case studies can continue using the existing save and cloud-sync workflow.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {inventory.entries.map((entry) => (
                          <article key={entry.key} className="rounded-xl border border-border px-3 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">{entry.title}</p>
                                <p className="mt-0.5 text-[0.68rem] text-muted-foreground">{entry.source === "studio" ? "Studio project" : "Work task"} · {entry.itemId}</p>
                              </div>
                              <span className={cn(
                                "rounded-full border px-2 py-1 text-[0.65rem] font-medium",
                                entry.status === "ready" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" :
                                entry.status === "already-synced" ? "border-border bg-surface-2 text-muted-foreground" :
                                "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                              )}>
                                {entry.status === "already-synced" ? "Already synced" : entry.status === "local-media" ? "Local media" : entry.status === "missing-source" ? "Missing source" : "Ready"}
                              </span>
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">{entry.reason}</p>
                            <p className="mt-1 text-[0.68rem] text-muted-foreground tabular-nums">
                              {entry.cloudMediaCount} cloud image{entry.cloudMediaCount === 1 ? "" : "s"} · {entry.localMediaCount} local image{entry.localMediaCount === 1 ? "" : "s"}
                            </p>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
                    <p className="max-w-xl text-[0.68rem] text-muted-foreground">Ready means the source and cloud asset IDs are present; a future migration step must still verify access and the saved cloud document. Local originals are retained.</p>
                    <button type="button" onClick={() => setMigrationPreviewOpen(false)} className="min-h-[36px] rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90">Close review</button>
                  </div>
                </>
              );
            })()}
          </section>
        </div>
      )}

      {/* Export Dialog & Fullscreen Preview */}
      <PortfolioExportModal
        open={exportModalOpen}
        busy={exportBusy}
        onClose={() => setExportModalOpen(false)}
        onConfirm={(opts) => void handleConfirmExport(opts)}
      />
      <PortfolioPreviewOverlay
        open={previewOpen}
        pages={snapshot.pages}
        format={snapshot.o}
        style={snapshot.st}
        info={snapshot.info}
        blurredBgUrl={blurredBgUrl}
        autoAdapt={Boolean(snapshot.sw.adapt)}
        autoFitText={Boolean(snapshot.sw.fit)}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}

function PopoverMenu({
  popover,
  snapshot,
  copiedCaption,
  onClose,
  onSelectFormat,
  onOpenJson,
  onSaveJson,
  onCopyCaption,
  onToggleSwitch,
  onAddBlock,
  onSwitchLayout,
  onReAdaptPage,
  onDuplicatePage,
  onSavePageAsTemplate,
  onDeletePage,
}: {
  popover: ActivePopover;
  snapshot: PortfolioProjectSnapshot;
  copiedCaption: boolean;
  onClose: () => void;
  onSelectFormat: (fmt: PortfolioFormat) => void;
  onOpenJson: () => void;
  onSaveJson: () => void;
  onCopyCaption: () => void;
  onToggleSwitch: (
    key: "adapt" | "fit" | "place" | "fill" | "foot",
    checked: boolean,
  ) => void;
  onAddBlock: (pageIdx: number, kind: AddBlockKind) => void;
  onSwitchLayout: (
    pageIdx: number,
    templateId: string,
    customTpl?: CustomTemplate,
  ) => void;
  onReAdaptPage: (pageIdx: number) => void;
  onDuplicatePage: (pageIdx: number) => void;
  onSavePageAsTemplate: (pageIdx: number) => void;
  onDeletePage: (pageIdx: number) => void;
}) {
  const { rect } = popover;
  const top = Math.max(
    8,
    Math.min(
      typeof window !== "undefined" ? window.innerHeight - 360 : 400,
      rect.bottom + 6,
    ),
  );
  const left = Math.max(
    8,
    Math.min(
      typeof window !== "undefined" ? window.innerWidth - 320 : 400,
      rect.right - 280,
    ),
  );

  const iconForAdd = (kind: AddBlockKind) => {
    if (kind === "img") return ImageIcon;
    if (kind === "h") return Heading;
    if (kind === "p" || kind === "eb") return Type;
    if (kind === "kv") return ClipboardList;
    if (kind === "li") return List;
    if (kind === "tag") return Tag;
    if (kind === "stat") return Hash;
    return Minus;
  };

  return (
    <div
      data-pf-popover
      style={{ top: `${top}px`, left: `${left}px` }}
      className="fixed z-[130] max-h-[75vh] w-[300px] overflow-y-auto rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-2xl"
    >
      {popover.kind === "orient" && (
        <div className="space-y-1">
          {(
            [
              ["F", "Portrait 4:5 · 1080×1350"],
              ["T", "Story 9:16 · 1080×1920"],
            ] as const
          ).map(([fmt, label]) => (
            <button
              key={fmt}
              type="button"
              onClick={() => {
                onSelectFormat(fmt);
                onClose();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
            >
              <RectangleVertical className="h-4 w-4 text-muted-foreground" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      {popover.kind === "tools" && (
        <div className="space-y-2">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onCopyCaption();
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
            >
              {copiedCaption ? (
                <Check className="h-4 w-4 text-primary" />
              ) : (
                <ClipboardCopy className="h-4 w-4 text-muted-foreground" />
              )}
              <span>Copy social caption</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenJson();
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
            >
              <FolderOpen className="h-4 w-4 text-muted-foreground" />
              <span>Open JSON backup…</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveJson();
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
            >
              <Download className="h-4 w-4 text-muted-foreground" />
              <span>Download JSON backup</span>
            </button>
          </div>

          <div className="border-t border-border/70 pt-2">
            <p className="flex items-center gap-1.5 px-3 pb-1 text-[0.7rem] font-semibold text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-accent-blue" />
              <span>Smart canvas switches</span>
            </p>
            {(
              [
                {
                  key: "adapt" as const,
                  title: "Auto-adapt layout",
                  desc: "Rebuilds Square, 4:5 and Story from design",
                  checked: Boolean(snapshot.sw.adapt),
                },
                {
                  key: "fit" as const,
                  title: "Auto-fit text",
                  desc: "Shrinks text so it never overflows its box",
                  checked: Boolean(snapshot.sw.fit),
                },
                {
                  key: "place" as const,
                  title: "Auto-place new images",
                  desc: "Fills empty image boxes when you upload",
                  checked: snapshot.sw.place !== 0,
                },
                {
                  key: "fill" as const,
                  title: "Auto-fill gaps",
                  desc: "Images grow into empty space",
                  checked: Boolean(snapshot.auto),
                },
                {
                  key: "foot" as const,
                  title: "Page footer",
                  desc: "Studio name and page number",
                  checked: Boolean(snapshot.info.footer),
                },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-1.5 hover:bg-surface-2"
              >
                <span>
                  <span className="block text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  <span className="block text-[0.68rem] text-muted-foreground">
                    {item.desc}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => onToggleSwitch(item.key, e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-blue)]"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {popover.kind === "add" && (
        <div className="space-y-0.5">
          {ADD_BLOCK_OPTIONS.map((opt) => {
            const Icon = iconForAdd(opt.kind);
            return (
              <button
                key={opt.kind}
                type="button"
                onClick={() => onAddBlock(popover.pageIdx, opt.kind)}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
              >
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {popover.kind === "lay" && (
        <div className="space-y-2 p-1">
          <p className="px-2 text-[0.68rem] font-semibold text-muted-foreground">
            Switch this page to
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {PAGE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSwitchLayout(popover.pageIdx, tpl.id)}
                className="flex flex-col items-center gap-1 rounded-xl border border-border/70 p-1.5 text-center hover:border-primary/40 hover:bg-surface-2"
              >
                <TemplateThumb blocks={tpl.build()} />
                <span className="w-full truncate text-[0.7rem]">
                  {tpl.title}
                </span>
              </button>
            ))}
          </div>
          {snapshot.ct.length > 0 && (
            <>
              <p className="px-2 pt-1 text-[0.68rem] font-semibold text-muted-foreground">
                My templates
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {snapshot.ct.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    onClick={() => onSwitchLayout(popover.pageIdx, ct.id, ct)}
                    className="flex flex-col items-center gap-1 rounded-xl border border-border/70 p-1.5 text-center hover:border-primary/40 hover:bg-surface-2"
                  >
                    <TemplateThumb blocks={ct.blocks} />
                    <span className="w-full truncate text-[0.7rem]">
                      {ct.name}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {popover.kind === "more" && (
        <div className="space-y-0.5">
          {!["L", "P"].includes(snapshot.o) && (
            <button
              type="button"
              onClick={() => onReAdaptPage(popover.pageIdx)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
            >
              <Wand2 className="h-4 w-4 text-muted-foreground" />
              <span>Re-adapt this page to {FORMAT_NAMES[snapshot.o]}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onDuplicatePage(popover.pageIdx)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
          >
            <Copy className="h-4 w-4 text-muted-foreground" />
            <span>Duplicate page</span>
          </button>
          <button
            type="button"
            onClick={() => onSavePageAsTemplate(popover.pageIdx)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-surface-2"
          >
            <Bookmark className="h-4 w-4 text-muted-foreground" />
            <span>Save as template</span>
          </button>
          <button
            type="button"
            onClick={() => onDeletePage(popover.pageIdx)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete page</span>
          </button>
        </div>
      )}
    </div>
  );
}
