import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Quote,
  Redo2,
  Sparkles,
  Tag,
  TrendingUp,
  Undo2,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { Btn, SlidingTabs, Portal } from "@/components/rv/ui";
import { DesignMediaUploader } from "@/components/rv/DesignMediaTools";
import { downloadCaseStudy } from "@/lib/case-study-export";
import { deleteMediaBlob, loadMediaBlob } from "@/lib/media-store";
import {
  autoBuildCaseStudy,
  uid,
  type CaseStudyAspect,
  type CaseStudyBlock,
  type CaseStudyBlockType,
  type CaseStudyDoc,
  type CaseStudyTheme,
  type DesignMedia,
  type ShowcaseWorkItem,
} from "@/lib/store";
import { cn } from "@/lib/utils";

const BLOCK_ADDS: {
  type: CaseStudyBlockType;
  label: string;
  icon: typeof Heading1;
}[] = [
  { type: "header", label: "Header", icon: Heading1 },
  { type: "subheader", label: "Subheader", icon: Heading2 },
  { type: "paragraph", label: "Paragraph", icon: Type },
  { type: "metrics", label: "Stats", icon: Sparkles },
  { type: "image", label: "Image", icon: ImageIcon },
  { type: "gallery", label: "2-Up", icon: LayoutGrid },
  { type: "quote", label: "Note", icon: Quote },
  { type: "eyebrow", label: "Eyebrow", icon: Type },
  { type: "list", label: "List", icon: List },
  { type: "tag", label: "Tag", icon: Tag },
  { type: "stat", label: "Stat", icon: TrendingUp },
  { type: "divider", label: "Divider", icon: Minus },
];

const LAYOUT_TEMPLATES: {
  id: string;
  label: string;
  types: CaseStudyBlockType[];
}[] = [
  {
    id: "guide",
    label: "Guide",
    types: ["header", "eyebrow", "paragraph", "list", "image"],
  },
  {
    id: "mood",
    label: "Moodboard",
    types: ["header", "tag", "gallery", "quote"],
  },
  {
    id: "bento",
    label: "Bento",
    types: ["header", "metrics", "image", "paragraph", "stat"],
  },
  {
    id: "split",
    label: "Split Story",
    types: ["header", "image", "subheader", "paragraph"],
  },
  {
    id: "showcase",
    label: "Showcase",
    types: ["header", "eyebrow", "gallery", "paragraph", "tag"],
  },
];

type SavedCaseStudyTemplate = {
  id: string;
  name: string;
  blocks: CaseStudyBlock[];
};

type DesignPresetSettings = Pick<
  CaseStudyDoc,
  | "theme"
  | "backgroundMode"
  | "backgroundColor"
  | "gradientStart"
  | "gradientEnd"
  | "headingFont"
  | "bodyFont"
  | "pagePadding"
  | "blockGap"
  | "cornerRadius"
  | "stroke"
  | "shadow"
  | "frostedGlass"
>;

type SavedDesignPreset = {
  id: string;
  name: string;
  settings: DesignPresetSettings;
};

const DESIGN_PRESETS: { id: string; label: string; settings: DesignPresetSettings }[] = [
  {
    id: "rothvan-dark",
    label: "RothVan Dark",
    settings: {
      theme: "obsidian",
      backgroundMode: "solid",
      backgroundColor: "#161618",
      headingFont: "serif",
      bodyFont: "sans",
      pagePadding: 6.8,
      blockGap: 18,
      cornerRadius: 16,
      stroke: true,
      shadow: true,
      frostedGlass: false,
    },
  },
  {
    id: "paper-editorial",
    label: "Paper Editorial",
    settings: {
      theme: "paper",
      backgroundMode: "solid",
      backgroundColor: "#f7f5f0",
      headingFont: "serif",
      bodyFont: "sans",
      pagePadding: 7.2,
      blockGap: 22,
      cornerRadius: 10,
      stroke: true,
      shadow: false,
      frostedGlass: false,
    },
  },
  {
    id: "slate-frosted",
    label: "Slate Frosted",
    settings: {
      theme: "slate",
      backgroundMode: "gradient",
      gradientStart: "#101620",
      gradientEnd: "#1b2638",
      headingFont: "sans",
      bodyFont: "sans",
      pagePadding: 6.8,
      blockGap: 16,
      cornerRadius: 20,
      stroke: true,
      shadow: true,
      frostedGlass: true,
    },
  },
];

export function reorderCaseStudyBlocks(
  blocks: CaseStudyBlock[],
  fromIndex: number,
  toIndex: number,
): CaseStudyBlock[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= blocks.length ||
    toIndex >= blocks.length ||
    fromIndex === toIndex
  ) {
    return blocks;
  }
  const copy = [...blocks];
  const [moved] = copy.splice(fromIndex, 1);
  if (!moved) return blocks;
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function insertCaseStudyBlockAt(
  blocks: CaseStudyBlock[],
  block: CaseStudyBlock,
  index: number,
): CaseStudyBlock[] {
  const safeIndex = Math.max(0, Math.min(blocks.length, index));
  const copy = [...blocks];
  copy.splice(safeIndex, 0, block);
  return copy;
}

type DragPayload =
  | { kind: "block"; blockId: string; index: number; type: CaseStudyBlockType }
  | { kind: "palette"; blockType: CaseStudyBlockType; label: string }
  | { kind: "asset"; mediaId: string; name: string };

function DraggablePaletteChip({
  type,
  label,
  icon: Icon,
  onClick,
}: {
  type: CaseStudyBlockType;
  label: string;
  icon: typeof Heading1;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette-${type}`,
    data: { kind: "palette", blockType: type, label } satisfies DragPayload,
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      {...listeners}
      {...attributes}
      title={`Click to add or drag ${label} into canvas`}
      className={cn(
        "inline-flex cursor-grab items-center gap-1 rounded-xl border border-border bg-secondary/75 px-2.5 py-1.5 text-[0.72rem] font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent active:cursor-grabbing",
        isDragging && "opacity-45",
      )}
    >
      <Icon className="h-3.5 w-3.5 text-primary" />
      <span>{label}</span>
    </button>
  );
}

function DraggableAssetChip({
  blockId,
  media,
  resolvedUrl,
  selected,
  onClick,
}: {
  blockId: string;
  media: DesignMedia;
  resolvedUrl?: string | undefined;
  selected: boolean;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `asset-chip-${blockId}-${media.id}`,
    data: {
      kind: "asset",
      mediaId: media.id,
      name: media.name,
    } satisfies DragPayload,
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      {...listeners}
      {...attributes}
      title="Click to toggle or drag onto an Image / 2-Up slot"
      className={cn(
        "flex cursor-grab items-center gap-1.5 rounded-xl border p-1 pr-2 text-[0.7rem] transition-colors active:cursor-grabbing",
        selected
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
        isDragging && "opacity-50",
      )}
    >
      {(resolvedUrl || media.dataUrl) && (
        <img
          src={resolvedUrl || media.dataUrl}
          alt={media.name}
          className="h-6 w-6 rounded object-cover"
        />
      )}
      <span className="max-w-28 truncate">{media.name}</span>
    </button>
  );
}

function CanvasSortableBlock({
  block,
  index,
  selected,
  children,
  onSelect,
  onDuplicate,
  onRemove,
  onToggleCaption,
  onSwitchLayout,
}: {
  block: CaseStudyBlock;
  index: number;
  selected: boolean;
  children: ReactNode;
  onSelect: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onToggleCaption: () => void;
  onSwitchLayout: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({
    id: `block-${block.id}`,
    data: {
      kind: "block",
      blockId: block.id,
      index,
      type: block.type,
    } satisfies DragPayload,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `slot-${block.id}`,
    data: {
      kind: "block-slot",
      blockId: block.id,
      index,
      blockType: block.type,
    },
  });
  const setRefs = (node: HTMLDivElement | null) => {
    setDragRef(node);
    setDropRef(node);
  };
  return (
    <div
      ref={setRefs}
      onClick={onSelect}
      style={{
        transform: transform ? CSS.Translate.toString(transform) : undefined,
      }}
      className={cn(
        "group/canvas-block relative rounded-xl border border-transparent transition-colors hover:border-current/20",
        selected && "border-primary/45 ring-1 ring-primary/20",
        isOver &&
          "border-primary/70 border-dashed bg-primary/5 before:absolute before:inset-x-3 before:top-1/2 before:border-t before:border-dashed before:border-primary/60 after:absolute after:inset-y-3 after:left-1/2 after:border-l after:border-dashed after:border-primary/40",
        isDragging && "z-20 opacity-35",
      )}
    >
      <div
        data-export-ignore
        className="absolute right-2 top-2 z-20 flex items-center gap-1 rounded-lg border border-border bg-card/95 p-1 opacity-0 shadow-lg transition-opacity group-hover/canvas-block:opacity-100 group-focus-within/canvas-block:opacity-100"
      >
        <button
          type="button"
          {...listeners}
          {...attributes}
          aria-label={`Drag block ${index + 1}`}
          className="grid h-7 w-7 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDuplicate();
          }}
          aria-label="Duplicate block"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        {(block.type === "image" || block.type === "gallery") && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCaption();
              }}
              aria-label="Toggle caption"
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent"
            >
              <Type className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSwitchLayout();
              }}
              aria-label="Switch image layout"
              title={
                block.type === "image"
                  ? "Switch to 2-Up Grid"
                  : "Switch to Full Width"
              }
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent"
            >
              {block.type === "image" ? (
                <LayoutGrid className="h-3.5 w-3.5" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label="Delete block"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      {children}
    </div>
  );
}
function CanvasTailDropzone({ active }: { active: boolean }) {
  const { setNodeRef, isOver } = useDroppable({
    id: "slot-tail",
    data: { kind: "tail" },
  });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-10 items-center justify-center rounded-lg border border-dashed text-xs",
        isOver
          ? "border-primary bg-primary/10 text-primary"
          : active
            ? "border-primary/45 text-muted-foreground"
            : "border-current/15 text-muted-foreground/70",
      )}
    >
      Drop to append
    </div>
  );
}

export function CaseStudyBuilder({
  item,
  existingDoc,
  ownerName,
  onClose,
  onSave,
}: {
  item: ShowcaseWorkItem | null;
  existingDoc?: CaseStudyDoc | undefined;
  ownerName: string;
  onClose: () => void;
  onSave: (doc: CaseStudyDoc, updatedMedia: DesignMedia[]) => void;
}) {
  const [doc, setDoc] = useState<CaseStudyDoc | null>(null);
  const [media, setMedia] = useState<DesignMedia[]>([]);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const historyRef = useRef<CaseStudyDoc[]>([]);
  const redoRef = useRef<CaseStudyDoc[]>([]);
  const previousDocRef = useRef<CaseStudyDoc | null>(null);
  const skipHistoryRef = useRef(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [previewMode, setPreviewMode] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<
    SavedCaseStudyTemplate[]
  >([]);
  const [layoutSearch, setLayoutSearch] = useState("");
  const [savedDesignPresets, setSavedDesignPresets] = useState<SavedDesignPreset[]>([]);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);
  const [insertAtIndex, setInsertAtIndex] = useState<number | null>(null);
  const [exporting, setExporting] = useState<"png" | "jpeg" | "pdf" | null>(
    null,
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 160, tolerance: 8 },
    }),
  );

  useEffect(() => {
    if (!item) {
      setDoc(null);
      setMedia([]);
      setSelectedBlockId(null);
      return;
    }
    historyRef.current = [];
    redoRef.current = [];
    previousDocRef.current = null;
    skipHistoryRef.current = false;
    setHistoryRevision((revision) => revision + 1);
    const baseMedia = [...item.media];
    setMedia(baseMedia);
    const nextDoc = existingDoc ? { ...existingDoc } : autoBuildCaseStudy(item);
    nextDoc.pages = nextDoc.pages?.length
      ? nextDoc.pages
      : [{ id: uid(), title: "Page 1", blocks: nextDoc.blocks }];
    nextDoc.blocks = nextDoc.pages[0]!.blocks;
    nextDoc.studioName ??= "RothVan Design";
    nextDoc.headingFont ??= "serif";
    nextDoc.bodyFont ??= "sans";
    nextDoc.backgroundMode ??= "solid";
    nextDoc.pagePadding ??= 6.8;
    nextDoc.blockGap ??= 18;
    nextDoc.cornerRadius ??= 16;
    nextDoc.stroke ??= true;
    nextDoc.shadow ??= true;
    nextDoc.frostedGlass ??= false;
    nextDoc.smartOptions = {
      autoAdaptLayout: true,
      autoFitText: true,
      autoPlaceImages: true,
      autoFillGaps: false,
      ...nextDoc.smartOptions,
    };
    setActivePageIndex(0);
    const assetCount = baseMedia.length;
    nextDoc.blocks = nextDoc.blocks.map((block) =>
      block.type === "metrics"
        ? {
            ...block,
            stats: (block.stats ?? []).map((stat) =>
              stat.label.toLowerCase() === "assets"
                ? { ...stat, value: `${assetCount} pcs` }
                : stat,
            ),
          }
        : block,
    );
    nextDoc.pages = (nextDoc.pages ?? []).map((page, index) =>
      index === 0 ? { ...page, blocks: nextDoc.blocks } : page,
    );
    setDoc(nextDoc);
    setSelectedBlockId(nextDoc.blocks[0]?.id ?? null);
  }, [item, existingDoc]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem("rvd-case-study-design-presets");
      if (!stored) return;
      const parsed = JSON.parse(stored) as SavedDesignPreset[];
      if (Array.isArray(parsed)) setSavedDesignPresets(parsed);
    } catch {
      window.localStorage.removeItem("rvd-case-study-design-presets");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem("rvd-case-study-templates");
      if (!stored) return;
      const parsed = JSON.parse(stored) as SavedCaseStudyTemplate[];
      if (Array.isArray(parsed)) setSavedTemplates(parsed);
    } catch {
      window.localStorage.removeItem("rvd-case-study-templates");
    }
  }, []);

  useEffect(() => {
    if (!doc) return;
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      previousDocRef.current = doc;
      setHistoryRevision((revision) => revision + 1);
      return;
    }
    if (previousDocRef.current && previousDocRef.current !== doc) {
      historyRef.current = [
        ...historyRef.current,
        previousDocRef.current,
      ].slice(-40);
      redoRef.current = [];
    }
    previousDocRef.current = doc;
    setHistoryRevision((revision) => revision + 1);
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    const currentPages = doc.pages?.length
      ? doc.pages
      : [{ id: "page-1", title: "Page 1", blocks: doc.blocks }];
    const activePage = currentPages[activePageIndex];
    if (!activePage || activePage.blocks === doc.blocks) return;
    const nextPages = currentPages.map((page, index) =>
      index === activePageIndex ? { ...page, blocks: doc.blocks } : page,
    );
    setDoc((prev) => (prev ? { ...prev, pages: nextPages } : prev));
  }, [doc?.blocks, activePageIndex]);

  useEffect(() => {
    if (media.length === 0) return;
    let cancelled = false;
    const seedMap: Record<string, string> = {};
    for (const m of media) {
      if (m.dataUrl) seedMap[m.id] = m.dataUrl;
    }
    setResolvedUrls((prev) => ({ ...seedMap, ...prev }));

    void Promise.all(
      media.map(async (m) => {
        const blob = await loadMediaBlob(m.id);
        return [m.id, blob || m.dataUrl || ""] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [id, url] of pairs) {
        if (url) next[id] = url;
      }
      setResolvedUrls(next);
    });
    return () => {
      cancelled = true;
    };
  }, [media]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewMode) {
          setPreviewMode(false);
          setMobilePane("edit");
          return;
        }
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.isContentEditable ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if (
        e.key.toLowerCase() === "p" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !isEditing
      ) {
        e.preventDefault();
        if (previewMode) {
          setPreviewMode(false);
          setMobilePane("edit");
        } else {
          setPreviewMode(true);
          setMobilePane("preview");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose, previewMode]);

  if (!item || !doc) return null;

  const pages = doc.pages?.length
    ? doc.pages
    : [{ id: "page-1", title: "Page 1", blocks: doc.blocks }];
  const selectedBlock =
    doc.blocks.find((block) => block.id === selectedBlockId) ?? null;

  const undo = () => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    redoRef.current.push(doc);
    skipHistoryRef.current = true;
    setDoc(previous);
    setHistoryRevision((revision) => revision + 1);
  };

  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(doc);
    skipHistoryRef.current = true;
    setDoc(next);
    setHistoryRevision((revision) => revision + 1);
  };

  const canUndo = historyRevision >= 0 && historyRef.current.length > 0;
  const canRedo = historyRevision >= 0 && redoRef.current.length > 0;

  const selectPage = (index: number) => {
    const nextPages = pages.map((page, pageIndex) =>
      pageIndex === activePageIndex ? { ...page, blocks: doc.blocks } : page,
    );
    const nextPage = nextPages[index];
    if (!nextPage) return;
    setDoc({ ...doc, pages: nextPages, blocks: nextPage.blocks });
    setActivePageIndex(index);
    setSelectedBlockId(nextPage.blocks[0]?.id ?? null);
  };

  const addPage = () => {
    const nextPage = {
      id: uid(),
      title: "Page " + (pages.length + 1),
      blocks: [
        {
          id: uid(),
          type: "header" as const,
          title: doc.title || "New page",
          text: doc.subtitle,
          align: "left" as const,
        },
      ],
    };
    const nextPages = [
      ...pages.map((page, index) =>
        index === activePageIndex ? { ...page, blocks: doc.blocks } : page,
      ),
      nextPage,
    ];
    setDoc({ ...doc, pages: nextPages, blocks: nextPage.blocks });
    setActivePageIndex(nextPages.length - 1);
    setSelectedBlockId(nextPage.blocks[0]?.id ?? null);
  };

  const buildNewBlock = (type: CaseStudyBlockType): CaseStudyBlock => {
    const imgs = media.filter((m) => m.kind === "image");
    if (type === "header") {
      return {
        id: uid(),
        type,
        title: "Headline",
        text: doc.subtitle,
        align: "left",
      };
    }
    if (type === "subheader") {
      return {
        id: uid(),
        type,
        title: "Key Visuals & Execution",
        text: "Section",
      };
    }
    if (type === "paragraph") {
      return {
        id: uid(),
        type,
        text: "Describe the creative objective, typographic system, and rollout deliverables.",
      };
    }
    if (type === "eyebrow") {
      return { id: uid(), type, text: "Brand direction" };
    }
    if (type === "list") {
      return {
        id: uid(),
        type,
        text: "Primary logo\nClear space\nTypography system",
        listStyle: "circle",
      };
    }
    if (type === "tag") {
      return { id: uid(), type, text: "Brand identity" };
    }
    if (type === "stat") {
      return { id: uid(), type, title: "Campaign reach", text: "250K+" };
    }
    if (type === "divider") {
      return { id: uid(), type };
    }
    if (type === "metrics") {
      return {
        id: uid(),
        type,
        stats: [
          { label: "Client", value: doc.projectGroup || "RothVan" },
          { label: "Discipline", value: doc.designType },
          { label: "Assets", value: `${media.length} pcs` },
        ],
      };
    }
    if (type === "quote") {
      return {
        id: uid(),
        type,
        title: "Design Note",
        text: "Delivered print-ready & social formats ready for launch.",
      };
    }
    if (type === "image") {
      return {
        id: uid(),
        type,
        mediaIds: imgs[0] ? [imgs[0].id] : [],
        caption: imgs[0]?.name.replace(/\.[^.]+$/, "") ?? "Mockup preview",
      };
    }
    return {
      id: uid(),
      type: "gallery",
      mediaIds: imgs.slice(0, 2).map((m) => m.id),
      caption: "Campaign Mockups",
    };
  };

  const applyLayoutTemplate = (types: CaseStudyBlockType[]) => {
    const nextBlocks = types.map((type) => buildNewBlock(type));
    setDoc({ ...doc, blocks: nextBlocks });
    setSelectedBlockId(nextBlocks[0]?.id ?? null);
    toast.success("Layout applied to current page");
  };

  const cloneTemplateBlocks = (blocks: CaseStudyBlock[]) =>
    blocks.map((block) => ({
      ...block,
      id: uid(),
      ...(block.mediaIds ? { mediaIds: [...block.mediaIds] } : {}),
      ...(block.stats
        ? { stats: block.stats.map((stat) => ({ ...stat })) }
        : {}),
    }));

  const saveCurrentTemplate = () => {
    const name = window.prompt("Name this layout template")?.trim();
    if (!name) return;
    const nextTemplates = [
      ...savedTemplates,
      { id: uid(), name, blocks: cloneTemplateBlocks(doc.blocks) },
    ];
    setSavedTemplates(nextTemplates);
    window.localStorage.setItem(
      "rvd-case-study-templates",
      JSON.stringify(nextTemplates),
    );
    toast.success("Layout template saved");
  };

  const applySavedTemplate = (template: SavedCaseStudyTemplate) => {
    const nextBlocks = cloneTemplateBlocks(template.blocks);
    setDoc({ ...doc, blocks: nextBlocks });
    setSelectedBlockId(nextBlocks[0]?.id ?? null);
    toast.success("Saved layout applied");
  };

  const removeSavedTemplate = (templateId: string) => {
    const nextTemplates = savedTemplates.filter(
      (template) => template.id !== templateId,
    );
    setSavedTemplates(nextTemplates);
    window.localStorage.setItem(
      "rvd-case-study-templates",
      JSON.stringify(nextTemplates),
    );
  };

  const getCurrentDesignSettings = (): DesignPresetSettings => {
    const settings: DesignPresetSettings = {
      theme: doc.theme,
      backgroundMode: doc.backgroundMode ?? "solid",
      headingFont: doc.headingFont ?? "serif",
      bodyFont: doc.bodyFont ?? "sans",
      pagePadding: doc.pagePadding ?? 6.8,
      blockGap: doc.blockGap ?? 18,
      cornerRadius: doc.cornerRadius ?? 16,
      stroke: doc.stroke ?? true,
      shadow: doc.shadow ?? true,
      frostedGlass: doc.frostedGlass ?? false,
    };
    if (doc.backgroundColor) settings.backgroundColor = doc.backgroundColor;
    if (doc.gradientStart) settings.gradientStart = doc.gradientStart;
    if (doc.gradientEnd) settings.gradientEnd = doc.gradientEnd;
    return settings;
  };

  const applyDesignPreset = (settings: DesignPresetSettings) => {
    setDoc({ ...doc, ...settings });
    toast.success("Design preset applied");
  };

  const saveDesignPreset = () => {
    const name = window.prompt("Name this design preset")?.trim();
    if (!name) return;
    const nextPresets = [
      ...savedDesignPresets,
      { id: uid(), name, settings: getCurrentDesignSettings() },
    ];
    setSavedDesignPresets(nextPresets);
    window.localStorage.setItem(
      "rvd-case-study-design-presets",
      JSON.stringify(nextPresets),
    );
    toast.success("Design preset saved");
  };

  const removeDesignPreset = (presetId: string) => {
    const nextPresets = savedDesignPresets.filter((preset) => preset.id !== presetId);
    setSavedDesignPresets(nextPresets);
    window.localStorage.setItem(
      "rvd-case-study-design-presets",
      JSON.stringify(nextPresets),
    );
  };

  const resetDesign = () => applyDesignPreset(DESIGN_PRESETS[0]!.settings);

  const buildPortfolioKit = () => {
    const kit = [
      {
        title: "Overview",
        types: ["header", "eyebrow", "paragraph", "image", "tag"],
      },
      {
        title: "Visual System",
        types: ["header", "subheader", "list", "gallery", "stat"],
      },
      {
        title: "Deliverables",
        types: ["header", "metrics", "paragraph", "list"],
      },
    ] as { title: string; types: CaseStudyBlockType[] }[];
    const currentPages = pages.map((page, index) =>
      index === activePageIndex ? { ...page, blocks: doc.blocks } : page,
    );
    const kitPages = kit.map((page) => ({
      id: uid(),
      title: page.title,
      blocks: page.types.map((type) => buildNewBlock(type)),
    }));
    setDoc({
      ...doc,
      pages: [...currentPages, ...kitPages],
      blocks: doc.blocks,
    });
    toast.success("Three-page portfolio kit added");
  };

  const updateBlock = (blockId: string, patch: Partial<CaseStudyBlock>) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const target = prev.blocks.find((block) => block.id === blockId);
      return {
        ...prev,
        ...(target?.type === "header" && patch.title !== undefined
          ? { title: patch.title }
          : {}),
        ...(target?.type === "header" && patch.text !== undefined
          ? { subtitle: patch.text }
          : {}),
        blocks: prev.blocks.map((block) =>
          block.id === blockId ? { ...block, ...patch } : block,
        ),
      };
    });
  };

  const moveBlock = (idx: number, dir: -1 | 1) => {
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            blocks: reorderCaseStudyBlocks(prev.blocks, idx, idx + dir),
          }
        : prev,
    );
  };

  const removeBlock = (blockId: string) => {
    setDoc((prev) =>
      prev
        ? { ...prev, blocks: prev.blocks.filter((b) => b.id !== blockId) }
        : prev,
    );
  };
  const duplicateBlock = (blockId: string) =>
    setDoc((prev) => {
      if (!prev) return prev;
      const index = prev.blocks.findIndex((block) => block.id === blockId);
      if (index < 0) return prev;
      const source = prev.blocks[index]!;
      const copy: CaseStudyBlock = {
        ...source,
        id: uid(),
        ...(source.mediaIds ? { mediaIds: [...source.mediaIds] } : {}),
        ...(source.stats
          ? { stats: source.stats.map((stat) => ({ ...stat })) }
          : {}),
      };
      return {
        ...prev,
        blocks: insertCaseStudyBlockAt(prev.blocks, copy, index + 1),
      };
    });
  const toggleBlockCaption = (blockId: string) =>
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((block) =>
              block.id === blockId
                ? { ...block, showCaption: block.showCaption === false }
                : block,
            ),
          }
        : prev,
    );
  const switchImageLayout = (blockId: string) =>
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((block) =>
              block.id !== blockId
                ? block
                : block.type === "image"
                  ? {
                      ...block,
                      type: "gallery",
                      mediaIds: (block.mediaIds ?? []).slice(0, 2),
                    }
                  : block.type === "gallery"
                    ? {
                        ...block,
                        type: "image",
                        mediaIds: (block.mediaIds ?? []).slice(0, 1),
                      }
                    : block,
            ),
          }
        : prev,
    );
  const addBlock = (type: CaseStudyBlockType, atIndex?: number) => {
    const fresh = buildNewBlock(type);
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            blocks:
              atIndex === undefined
                ? [...prev.blocks, fresh]
                : insertCaseStudyBlockAt(prev.blocks, fresh, atIndex),
          }
        : prev,
    );
    setSelectedBlockId(fresh.id);
    setInsertAtIndex(null);
  };

  const addAssetBlock = (asset: DesignMedia) => {
    const fresh: CaseStudyBlock = {
      id: uid(),
      type: "image",
      mediaIds: [asset.id],
      caption: asset.name.replace(/\\.[^.]+$/, ""),
    };
    setDoc((prev) =>
      prev ? { ...prev, blocks: [...prev.blocks, fresh] } : prev,
    );
    setSelectedBlockId(fresh.id);
  };

  const fillUnusedImageGaps = (sourceMedia: DesignMedia[] = media) => {
    const usedIds = new Set(
      doc.blocks.flatMap((block) =>
        block.type === "image" || block.type === "gallery" ? (block.mediaIds ?? []) : [],
      ),
    );
    const queue = sourceMedia.filter(
      (asset) => asset.kind === "image" && !usedIds.has(asset.id),
    );
    if (queue.length === 0) {
      toast.info("All uploaded images are already placed");
      return;
    }
    const blocks = doc.blocks.map((block) => {
      if (block.type === "image" && (block.mediaIds?.length ?? 0) === 0 && queue.length) {
        const asset = queue.shift()!;
        return { ...block, mediaIds: [asset.id], caption: block.caption || asset.name.replace(/\\.[^.]+$/, "") };
      }
      if (block.type === "gallery" && (block.mediaIds?.length ?? 0) < 2 && queue.length) {
        const nextIds = [...(block.mediaIds ?? [])];
        while (nextIds.length < 2 && queue.length) nextIds.push(queue.shift()!.id);
        return { ...block, mediaIds: nextIds };
      }
      return block;
    });
    const added: CaseStudyBlock[] = [];
    while (queue.length > 0) {
      const pair = queue.splice(0, 2);
      added.push(
        pair.length === 1
          ? {
              id: uid(),
              type: "image",
              mediaIds: [pair[0]!.id],
              caption: pair[0]!.name.replace(/\\.[^.]+$/, ""),
            }
          : {
              id: uid(),
              type: "gallery",
              mediaIds: pair.map((asset) => asset.id),
              caption: pair.map((asset) => asset.name.replace(/\\.[^.]+$/, "")).join(" · "),
            },
      );
    }
    const nextBlocks = [...blocks, ...added];
    setDoc((prev) => (prev ? { ...prev, blocks: nextBlocks } : prev));
    setSelectedBlockId(added[0]?.id ?? nextBlocks[0]?.id ?? null);
    toast.success("Unused images placed into the current page");
  };

  const handleMediaChange = (nextMedia: DesignMedia[]) => {
    const prevIds = new Set(media.map((m) => m.id));
    const newlyAdded = nextMedia.filter((m) => !prevIds.has(m.id));
    setMedia(nextMedia);
    const assetCount = nextMedia.length;
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((block) =>
              block.type === "metrics"
                ? {
                    ...block,
                    stats: (block.stats ?? []).map((stat) =>
                      stat.label.toLowerCase() === "assets"
                        ? { ...stat, value: `${assetCount} pcs` }
                        : stat,
                    ),
                  }
                : block,
            ),
          }
        : prev,
    );

    if (newlyAdded.length > 0) {
      if (doc.smartOptions?.autoFillGaps) {
        fillUnusedImageGaps(nextMedia);
        return;
      }
      if (doc.smartOptions?.autoPlaceImages === false) return;
      const addedImgs = newlyAdded.filter((m) => m.kind === "image");
      const addedPdfs = newlyAdded.filter((m) => m.kind === "pdf");
      const generated: CaseStudyBlock[] = [];

      for (let i = 0; i < addedImgs.length; i += 2) {
        const pair = addedImgs.slice(i, i + 2);
        if (pair.length === 1) {
          generated.push({
            id: uid(),
            type: "image",
            mediaIds: [pair[0]!.id],
            caption: pair[0]!.name.replace(/\.[^.]+$/, ""),
          });
        } else {
          generated.push({
            id: uid(),
            type: "gallery",
            mediaIds: pair.map((m) => m.id),
            caption: pair
              .map((m) => m.name.replace(/\.[^.]+$/, ""))
              .join(" · "),
          });
        }
      }
      if (addedPdfs.length > 0) {
        generated.push({
          id: uid(),
          type: "quote",
          title: "Client PDF Specification",
          text: `Attached deliverables: ${addedPdfs.map((p) => p.name).join(", ")}`,
        });
      }

      if (generated.length > 0) {
        setDoc((prev) =>
          prev ? { ...prev, blocks: [...prev.blocks, ...generated] } : prev,
        );
        setSelectedBlockId(generated[0]!.id);
        toast.success(
          `Auto-added ${generated.length} showcase block${generated.length === 1 ? "" : "s"} from uploaded files`,
        );
      }
    }
  };

  const removeAsset = (assetId: string) => {
    // Keep the stored blob until the user saves; cancelling must not destroy
    // media that is still referenced by the original project or work item.
    const nextMedia = media.filter((asset) => asset.id !== assetId);
    handleMediaChange(nextMedia);
  };

  const handleAutoArrange = () => {
    const rebuilt = autoBuildCaseStudy({ ...item, media }, doc);
    const assetCount = media.length;
    rebuilt.blocks = rebuilt.blocks.map((block) =>
      block.type === "metrics"
        ? {
            ...block,
            stats: (block.stats ?? []).map((stat) =>
              stat.label.toLowerCase() === "assets"
                ? { ...stat, value: `${assetCount} pcs` }
                : stat,
            ),
          }
        : block,
    );
    setDoc(rebuilt);
    setSelectedBlockId(rebuilt.blocks[0]?.id ?? null);
    toast.success("Re-generated Case Study template from uploaded files");
  };

  const handleDragStart = (event: DragStartEvent) => {
    const payload = event.active.data.current as DragPayload | undefined;
    if (payload) setActiveDrag(payload);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const payload = event.active.data.current as DragPayload | undefined;
    const overData = event.over?.data.current as
      | {
          kind?: string;
          index?: number;
          blockId?: string;
          blockType?: CaseStudyBlockType;
        }
      | undefined;

    setActiveDrag(null);
    if (!payload || !overData) return;

    if (payload.kind === "block") {
      const targetIdx =
        overData.kind === "tail"
          ? doc.blocks.length - 1
          : typeof overData.index === "number"
            ? overData.index
            : -1;
      if (targetIdx >= 0 && targetIdx !== payload.index) {
        setDoc((prev) =>
          prev
            ? {
                ...prev,
                blocks: (() => {
                  const nextBlocks = [...prev.blocks];
                  [nextBlocks[payload.index], nextBlocks[targetIdx]] = [
                    nextBlocks[targetIdx]!,
                    nextBlocks[payload.index]!,
                  ];
                  return nextBlocks;
                })(),
              }
            : prev,
        );
        setSelectedBlockId(payload.blockId);
      }
      return;
    }

    if (payload.kind === "palette") {
      const insertIdx =
        overData.kind === "block-slot" && typeof overData.index === "number"
          ? overData.index
          : doc.blocks.length;
      addBlock(payload.blockType, insertIdx);
      toast.success(`Inserted ${payload.label} block`);
      return;
    }

    if (payload.kind === "asset" && overData.kind === "tail") {
      const fresh: CaseStudyBlock = {
        id: uid(),
        type: "image",
        mediaIds: [payload.mediaId],
        caption: payload.name.replace(/\.[^.]+$/, ""),
      };
      setDoc((prev) =>
        prev ? { ...prev, blocks: [...prev.blocks, fresh] } : prev,
      );
      setSelectedBlockId(fresh.id);
      return;
    }

    if (
      payload.kind === "asset" &&
      overData.kind === "block-slot" &&
      overData.blockId
    ) {
      const target = doc.blocks.find((b) => b.id === overData.blockId);
      if (!target) return;
      if (target.type === "image") {
        updateBlock(target.id, {
          mediaIds: [payload.mediaId],
          caption: payload.name.replace(/\.[^.]+$/, ""),
        });
        toast.success(`Placed ${payload.name} in Image block`);
      } else if (target.type === "gallery") {
        const cur = target.mediaIds ?? [];
        const next = cur.includes(payload.mediaId)
          ? cur
          : [...cur, payload.mediaId].slice(-2);
        updateBlock(target.id, { mediaIds: next });
        toast.success(`Added ${payload.name} to 2-Up Gallery`);
      }
    }
  };

  const handleDownload = async (format: "png" | "jpeg" | "pdf") => {
    setExporting(format);
    try {
      await downloadCaseStudy(doc, media, ownerName, format);
      toast.success(`Exported ${format.toUpperCase()} Case Study`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Could not export ${format}`,
      );
    } finally {
      setExporting(null);
    }
  };

  const handleCopyCaption = async () => {
    const paragraphs = doc.blocks
      .filter((b) => b.type === "paragraph" && b.text)
      .map((b) => b.text)
      .join("\n\n");
    const caption = `${doc.title}\n${doc.subtitle}\n\n${paragraphs}\n\n#${doc.projectGroup.replace(/\s+/g, "")} #RothVanDesign #DesignPortfolio`;
    try {
      await navigator.clipboard.writeText(caption);
      toast.success("Copied social post caption");
    } catch {
      toast.error("Clipboard unavailable");
    }
  };

  const exportProjectJson = () => {
    const blob = new Blob([JSON.stringify(doc, null, 2)], {
      type: "application/json",
    });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download =
      (doc.title || "portfolio-case-study")
        .replace(/[^a-z0-9-_]+/gi, "-")
        .toLowerCase() + ".json";
    link.click();
    URL.revokeObjectURL(href);
    toast.success("Project JSON exported");
  };

  const importProjectJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Partial<CaseStudyDoc>;
      const validBlocks =
        Array.isArray(parsed.blocks) &&
        parsed.blocks.every(
          (block) =>
            block &&
            typeof block.id === "string" &&
            typeof block.type === "string",
        );
      if (!validBlocks) {
        throw new Error(
          "This file does not contain a valid case study block list.",
        );
      }
      const validPages =
        Array.isArray(parsed.pages) &&
        parsed.pages.length > 0 &&
        parsed.pages.every(
          (page) =>
            page && typeof page.id === "string" && Array.isArray(page.blocks),
        );
      const importedPages = validPages
        ? parsed.pages!
        : [
            {
              id: uid(),
              title: "Page 1",
              blocks: parsed.blocks as CaseStudyBlock[],
            },
          ];
      const nextDoc: CaseStudyDoc = {
        ...doc,
        title: typeof parsed.title === "string" ? parsed.title : doc.title,
        subtitle:
          typeof parsed.subtitle === "string" ? parsed.subtitle : doc.subtitle,
        projectGroup:
          typeof parsed.projectGroup === "string"
            ? parsed.projectGroup
            : doc.projectGroup,
        designType:
          typeof parsed.designType === "string"
            ? parsed.designType
            : doc.designType,
        preparedBy:
          typeof parsed.preparedBy === "string"
            ? parsed.preparedBy
            : (doc.preparedBy ?? ""),
        theme: (["obsidian", "paper", "slate"] as const).includes(
          parsed.theme as CaseStudyTheme,
        )
          ? (parsed.theme as CaseStudyTheme)
          : doc.theme,
        aspect: (
          [
            "sheet",
            "social-4x5",
            "square-1x1",
            "slide-16x9",
            "story-9x16",
          ] as const
        ).includes(parsed.aspect as CaseStudyAspect)
          ? (parsed.aspect as CaseStudyAspect)
          : doc.aspect,
        showFooter:
          typeof parsed.showFooter === "boolean"
            ? parsed.showFooter
            : (doc.showFooter ?? true),
        studioName:
          typeof parsed.studioName === "string"
            ? parsed.studioName
            : (doc.studioName ?? "RothVan Design"),
        studioWebsite:
          typeof parsed.studioWebsite === "string"
            ? parsed.studioWebsite
            : (doc.studioWebsite ?? ""),
        pdfTitle: typeof parsed.pdfTitle === "string" ? parsed.pdfTitle : (doc.pdfTitle ?? doc.title),
        pdfAuthor:
          typeof parsed.pdfAuthor === "string"
            ? parsed.pdfAuthor
            : (doc.pdfAuthor ?? doc.preparedBy ?? ownerName),
        pdfSubject:
          typeof parsed.pdfSubject === "string"
            ? parsed.pdfSubject
            : (doc.pdfSubject ?? doc.projectGroup),
        backgroundMode:
          parsed.backgroundMode === "gradient" || parsed.backgroundMode === "solid"
            ? parsed.backgroundMode
            : (doc.backgroundMode ?? "solid"),
        backgroundColor:
          typeof parsed.backgroundColor === "string"
            ? parsed.backgroundColor
            : (doc.backgroundColor ?? ""),
        gradientStart:
          typeof parsed.gradientStart === "string"
            ? parsed.gradientStart
            : (doc.gradientStart ?? "#161618"),
        gradientEnd:
          typeof parsed.gradientEnd === "string"
            ? parsed.gradientEnd
            : (doc.gradientEnd ?? "#232328"),
        headingFont:
          parsed.headingFont === "sans" || parsed.headingFont === "serif"
            ? parsed.headingFont
            : (doc.headingFont ?? "serif"),
        bodyFont:
          parsed.bodyFont === "serif" || parsed.bodyFont === "sans"
            ? parsed.bodyFont
            : (doc.bodyFont ?? "sans"),
        pagePadding: typeof parsed.pagePadding === "number" ? parsed.pagePadding : (doc.pagePadding ?? 6.8),
        blockGap: typeof parsed.blockGap === "number" ? parsed.blockGap : (doc.blockGap ?? 18),
        cornerRadius: typeof parsed.cornerRadius === "number" ? parsed.cornerRadius : (doc.cornerRadius ?? 16),
        stroke: typeof parsed.stroke === "boolean" ? parsed.stroke : (doc.stroke ?? true),
        shadow: typeof parsed.shadow === "boolean" ? parsed.shadow : (doc.shadow ?? true),
        frostedGlass: typeof parsed.frostedGlass === "boolean" ? parsed.frostedGlass : (doc.frostedGlass ?? false),
        smartOptions: {
          autoAdaptLayout: true,
          autoFitText: true,
          autoPlaceImages: true,
          autoFillGaps: false,
          ...doc.smartOptions,
          ...parsed.smartOptions,
        },
        blocks: importedPages[0]!.blocks,
        pages: importedPages,
        id: doc.id,
        itemId: doc.itemId,
        source: doc.source,
        updatedAt: new Date().toISOString(),
      };
      setDoc(nextDoc);
      setActivePageIndex(0);
      setSelectedBlockId(nextDoc.blocks[0]?.id ?? null);
      toast.success("Project JSON imported");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not import project JSON",
      );
    }
  };

  const imageFiles = media.filter((m) => m.kind === "image");

  const themeClass =
    doc.theme === "paper"
      ? "bg-[#f7f5f0] text-[#1c1c1e] border-[#dcd6ca]"
      : doc.theme === "slate"
        ? "bg-[#101620] text-[#edf2fa] border-[#26344a]"
        : "bg-[#161618] text-[#f4efe6] border-white/10";

  const accentText =
    doc.theme === "paper"
      ? "text-[#8a5a0a]"
      : doc.theme === "slate"
        ? "text-[#59c19c]"
        : "text-[#e2b857]";

  const mutedText =
    doc.theme === "paper"
      ? "text-[#64615a]"
      : doc.theme === "slate"
        ? "text-[#95a5bd]"
        : "text-[#a9a398]";

  const cardSurface = cn(
    doc.frostedGlass
      ? "border-white/20 bg-white/10 backdrop-blur-xl"
      : doc.theme === "paper"
        ? "bg-white border-black/10"
        : doc.theme === "slate"
          ? "bg-[#1b2638] border-white/10"
          : "bg-[#232328] border-white/10",
    doc.stroke === false ? "border-transparent" : "border",
    doc.shadow === false ? "shadow-none" : "shadow-sm",
  );

  const overlay = (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Case Study Studio"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-strong flex h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-border shadow-2xl"
      >
        {/* Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="font-num text-[0.7rem] font-semibold uppercase tracking-wider text-primary">
              Drag &amp; Drop Case Study Builder · {doc.projectGroup} · Page{" "}
              {activePageIndex + 1}/{pages.length}
            </p>
            <h2 className="truncate font-display text-base font-bold sm:text-lg">
              {doc.title || item.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="lg:hidden">
              <SlidingTabs
                size="xs"
                layoutGroup="cs-mobile-pane"
                value={mobilePane}
                onChange={setMobilePane}
                options={[
                  { id: "edit", label: "Builder" },
                  { id: "preview", label: "Preview" },
                ]}
              />
            </div>

            <input
              ref={jsonInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void importProjectJson(file);
                event.currentTarget.value = "";
              }}
            />
            <Btn
              type="button"
              onClick={exportProjectJson}
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">JSON</span>
            </Btn>
            <Btn
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Load</span>
            </Btn>
            <Btn
              type="button"
              onClick={() => {
                if (previewMode) {
                  setPreviewMode(false);
                  setMobilePane("edit");
                } else {
                  setPreviewMode(true);
                  setMobilePane("preview");
                }
              }}
              aria-label={
                previewMode ? "Exit preview mode" : "Enter preview mode"
              }
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              {previewMode ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">
                {previewMode ? "Exit Preview" : "Preview"}
              </span>
            </Btn>
            <Btn
              type="button"
              onClick={undo}
              disabled={!canUndo}
              aria-label="Undo last edit"
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Undo</span>
            </Btn>
            <Btn
              type="button"
              onClick={redo}
              disabled={!canRedo}
              aria-label="Redo last edit"
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Redo</span>
            </Btn>
            <Btn
              type="button"
              onClick={() => void handleCopyCaption()}
              className="hidden min-h-[34px] px-3 py-1 text-xs sm:inline-flex"
            >
              <Copy className="h-3.5 w-3.5" />
              Caption
            </Btn>
            <Btn
              type="button"
              onClick={() => void handleDownload("png")}
              disabled={exporting !== null}
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting === "png" ? "Exporting…" : "PNG"}
            </Btn>
            <Btn
              type="button"
              onClick={() => void handleDownload("jpeg")}
              disabled={exporting !== null}
              className="min-h-[34px] px-2.5 py-1 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting === "jpeg" ? "Exporting…" : "JPEG"}
            </Btn>
            <Btn
              type="button"
              variant="gold"
              onClick={() => void handleDownload("pdf")}
              disabled={exporting !== null}
              className="min-h-[34px] px-3 py-1 text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              {exporting === "pdf" ? "Exporting…" : "Export PDF"}
            </Btn>
            <Btn
              type="button"
              onClick={() => {
                const removedMedia = item.media.filter(
                  (asset) => !media.some((current) => current.id === asset.id),
                );
                onSave(doc, media);
                for (const asset of removedMedia) {
                  void deleteMediaBlob(asset.id);
                }
                toast.success("Saved Case Study");
                onClose();
              }}
              className="min-h-[34px] px-3.5 py-1 text-xs"
            >
              Save
            </Btn>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Case Study Studio"
              className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Split Drag-and-Drop Builder + Live Presentation Preview */}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveDrag(null)}
        >
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
            {/* Left Dock: Page Setup, Asset Tray and Block Palette */}
            <div
              data-export-ignore
              className={cn(
                "min-h-0 overflow-y-auto border-border/80 p-3 lg:col-span-4 lg:border-r",
                previewMode
                  ? "hidden"
                  : mobilePane === "preview"
                    ? "hidden lg:block"
                    : "block",
              )}
            >
              <div className="space-y-4">
                <section className="space-y-2 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="label-mono">Pages · {pages.length}</p>
                    <Btn
                      type="button"
                      onClick={addPage}
                      className="h-8 px-2.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add page
                    </Btn>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {pages.map((page, index) => (
                      <button
                        key={page.id}
                        type="button"
                        onClick={() => selectPage(index)}
                        aria-pressed={activePageIndex === index}
                        className={cn(
                          "min-h-8 rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors",
                          activePageIndex === index
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {page.title}
                      </button>
                    ))}
                  </div>
                </section>
                <div className="space-y-2">
                  <p className="label-mono">Page Setup</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-muted/35 p-3">
                    <div className="space-y-1.5">
                      <span className="label-mono block">Theme</span>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ["obsidian", "Obsidian Gold"],
                            ["paper", "Editorial Paper"],
                            ["slate", "Minimal Slate"],
                          ] as [CaseStudyTheme, string][]
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDoc({ ...doc, theme: id })}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
                              doc.theme === id
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="label-mono block">Export Ratio</span>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ["sheet", "Vertical"],
                            ["social-4x5", "Portrait 4:5"],
                            ["square-1x1", "Square"],
                            ["slide-16x9", "Horizontal"],
                            ["story-9x16", "Story 9:16"],
                          ] as [CaseStudyAspect, string][]
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDoc({ ...doc, aspect: id })}
                            className={cn(
                              "font-num rounded-lg border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
                              doc.aspect === id
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <label className="flex min-h-9 items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3 text-xs">
                    <span className="font-medium text-foreground">
                      Page footer
                    </span>
                    <input
                      type="checkbox"
                      checked={doc.showFooter !== false}
                      onChange={(event) =>
                        setDoc({ ...doc, showFooter: event.target.checked })
                      }
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                </div>

                <section className="space-y-3 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="label-mono">Design</p>
                    <button type="button" onClick={resetDesign} className="text-xs font-semibold text-primary hover:underline">
                      Reset
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {DESIGN_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyDesignPreset(preset.settings)}
                        className="min-h-9 rounded-lg border border-border bg-background px-2 text-xs font-medium hover:border-primary/50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-xs text-muted-foreground">
                      Heading font
                      <select
                        value={doc.headingFont ?? "serif"}
                        onChange={(event) => setDoc({ ...doc, headingFont: event.target.value as "serif" | "sans" })}
                        className="field h-9 w-full"
                      >
                        <option value="serif">Editorial serif</option>
                        <option value="sans">Modern sans</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-xs text-muted-foreground">
                      Body font
                      <select
                        value={doc.bodyFont ?? "sans"}
                        onChange={(event) => setDoc({ ...doc, bodyFont: event.target.value as "serif" | "sans" })}
                        className="field h-9 w-full"
                      >
                        <option value="sans">Modern sans</option>
                        <option value="serif">Editorial serif</option>
                      </select>
                    </label>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs text-muted-foreground">Background</span>
                    <div className="flex gap-1.5">
                      {(["solid", "gradient"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setDoc({ ...doc, backgroundMode: mode })}
                          aria-pressed={(doc.backgroundMode ?? "solid") === mode}
                          className={cn("flex-1 rounded-lg border px-2 py-1.5 text-xs capitalize", (doc.backgroundMode ?? "solid") === mode ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground")}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                    {doc.backgroundMode === "gradient" ? (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1 text-xs text-muted-foreground">
                          Start
                          <input type="color" value={doc.gradientStart ?? "#161618"} onChange={(event) => setDoc({ ...doc, gradientStart: event.target.value })} className="h-9 w-full rounded-lg border border-border bg-background p-1" />
                        </label>
                        <label className="space-y-1 text-xs text-muted-foreground">
                          End
                          <input type="color" value={doc.gradientEnd ?? "#232328"} onChange={(event) => setDoc({ ...doc, gradientEnd: event.target.value })} className="h-9 w-full rounded-lg border border-border bg-background p-1" />
                        </label>
                      </div>
                    ) : (
                      <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        Solid color
                        <input type="color" value={doc.backgroundColor ?? (doc.theme === "paper" ? "#f7f5f0" : doc.theme === "slate" ? "#101620" : "#161618")} onChange={(event) => setDoc({ ...doc, backgroundColor: event.target.value })} className="h-9 w-16 rounded-lg border border-border bg-background p-1" />
                      </label>
                    )}
                  </div>
                  {([
                    ["Page padding", "pagePadding", doc.pagePadding ?? 6.8, 4, 12, 0.2, "%"],
                    ["Block gap", "blockGap", doc.blockGap ?? 18, 0, 48, 1, " px"],
                    ["Corner radius", "cornerRadius", doc.cornerRadius ?? 16, 0, 32, 1, " px"],
                  ] as const).map(([label, key, value, min, max, step, suffix]) => (
                    <label key={key} className="block space-y-1.5">
                      <span className="flex items-center justify-between text-xs text-muted-foreground">
                        {label}
                        <span className="font-num tabular-nums">{value}{suffix}</span>
                      </span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={value}
                        onChange={(event) => setDoc({ ...doc, [key]: Number(event.target.value) })}
                        className="w-full accent-primary"
                      />
                    </label>
                  ))}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    {([
                      ["stroke", "Crisp borders", doc.stroke !== false],
                      ["shadow", "Soft shadows", doc.shadow !== false],
                      ["frostedGlass", "Frosted cards", doc.frostedGlass === true],
                    ] as const).map(([key, label, checked]) => (
                      <label key={key} className="flex min-h-8 items-center justify-between gap-2 text-xs">
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => setDoc({ ...doc, [key]: event.target.checked })}
                          className="h-4 w-4 accent-primary"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                    <span className="label-mono">Saved presets · {savedDesignPresets.length}</span>
                    <button type="button" onClick={saveDesignPreset} className="text-xs font-semibold text-primary hover:underline">
                      Save preset
                    </button>
                  </div>
                  {savedDesignPresets.map((preset) => (
                    <div key={preset.id} className="flex items-center gap-1.5">
                      <button type="button" onClick={() => applyDesignPreset(preset.settings)} className="min-h-8 min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2.5 text-left text-xs">
                        {preset.name}
                      </button>
                      <button type="button" onClick={() => removeDesignPreset(preset.id)} aria-label={"Delete " + preset.name} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </section>

                <section className="space-y-3 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <p className="label-mono">Studio</p>
                  {([
                    ["Studio name", "studioName", doc.studioName ?? "RothVan Design"],
                    ["Website", "studioWebsite", doc.studioWebsite ?? ""],
                    ["Prepared by", "preparedBy", doc.preparedBy ?? ownerName],
                    ["PDF title", "pdfTitle", doc.pdfTitle ?? doc.title],
                    ["PDF author", "pdfAuthor", doc.pdfAuthor ?? doc.preparedBy ?? ownerName],
                    ["PDF subject", "pdfSubject", doc.pdfSubject ?? doc.projectGroup],
                  ] as const).map(([label, key, value]) => (
                    <label key={key} className="block space-y-1 text-xs text-muted-foreground">
                      {label}
                      <input
                        value={value}
                        onChange={(event) => setDoc({ ...doc, [key]: event.target.value })}
                        className="field h-9 w-full"
                      />
                    </label>
                  ))}
                </section>

                {selectedBlock?.type === "image" && (
                  <section className="space-y-3 rounded-2xl border border-border/70 bg-muted/25 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="label-mono">Selected · Image</p>
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(selectedBlock.id, {
                            imageFlipX: !selectedBlock.imageFlipX,
                          })
                        }
                        className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
                      >
                        {selectedBlock.imageFlipX ? "Unflip" : "Flip"}
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      {(["contain", "cover"] as const).map((fit) => (
                        <button
                          key={fit}
                          type="button"
                          onClick={() =>
                            updateBlock(selectedBlock.id, { imageFit: fit })
                          }
                          aria-pressed={
                            (selectedBlock.imageFit ?? "contain") === fit
                          }
                          className={cn(
                            "flex-1 rounded-lg border px-2 py-1.5 text-xs capitalize",
                            (selectedBlock.imageFit ?? "contain") === fit
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border text-muted-foreground",
                          )}
                        >
                          {fit}
                        </button>
                      ))}
                    </div>
                    {(
                      [
                        [
                          "Zoom",
                          "imageZoom",
                          selectedBlock.imageZoom ?? 1,
                          1,
                          2,
                          0.05,
                        ],
                        [
                          "Pan X",
                          "imageX",
                          selectedBlock.imageX ?? 0,
                          -50,
                          50,
                          1,
                        ],
                        [
                          "Pan Y",
                          "imageY",
                          selectedBlock.imageY ?? 0,
                          -50,
                          50,
                          1,
                        ],
                        [
                          "Corner radius",
                          "imageRadius",
                          selectedBlock.imageRadius ?? 12,
                          0,
                          32,
                          1,
                        ],
                        [
                          "Image width",
                          "imageWidth",
                          selectedBlock.imageWidth ?? 100,
                          50,
                          100,
                          1,
                        ],
                        [
                          "Image height",
                          "imageHeight",
                          selectedBlock.imageHeight ?? 320,
                          180,
                          640,
                          10,
                        ],
                      ] as const
                    ).map(([label, key, value, min, max, step]) => (
                      <label key={key} className="block space-y-1.5">
                        <span className="flex items-center justify-between text-xs text-muted-foreground">
                          {label}
                          <span className="font-num tabular-nums">
                            {key === "imageZoom"
                              ? Math.round(value * 100) + "%"
                              : key === "imageWidth"
                                ? value + "%"
                                : value + (key === "imageRadius" || key === "imageHeight" ? " px" : "")}
                          </span>
                        </span>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={value}
                          onChange={(event) =>
                            updateBlock(selectedBlock.id, {
                              [key]: Number(event.target.value),
                            })
                          }
                          className="w-full accent-primary"
                        />
                      </label>
                    ))}
                  </section>
                )}

                {/* Dropzone / Auto Template Builder */}
                <div className="space-y-2 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="label-mono">
                      Uploaded Mockups &amp; PDFs ({media.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAutoArrange}
                      className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/12 px-2.5 py-1 text-[0.7rem] font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                    >
                      <Sparkles className="h-3 w-3" />
                      Auto-Build Template
                    </button>
                  </div>
                  <DesignMediaUploader
                    compact
                    media={media}
                    onChange={handleMediaChange}
                    hideMediaList
                  />
                </div>

                {/* Quick Block Palette */}
                <div>
                  <p className="label-mono mb-2">
                    Drag onto canvas or click to add block
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {BLOCK_ADDS.map((b) => (
                      <DraggablePaletteChip
                        key={b.type}
                        type={b.type}
                        label={b.label}
                        icon={b.icon}
                        onClick={() => addBlock(b.type)}
                      />
                    ))}
                  </div>
                </div>

                <section className="space-y-3 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="label-mono">Layouts</p>
                    <Btn
                      type="button"
                      onClick={buildPortfolioKit}
                      className="h-8 px-2.5 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Build portfolio kit
                    </Btn>
                  </div>
                  <input
                    value={layoutSearch}
                    onChange={(event) => setLayoutSearch(event.target.value)}
                    placeholder="Search layouts"
                    aria-label="Search layout templates"
                    className="field h-9 w-full"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    {LAYOUT_TEMPLATES.filter((template) =>
                      template.label
                        .toLowerCase()
                        .includes(layoutSearch.toLowerCase()),
                    ).map((template) => (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => applyLayoutTemplate(template.types)}
                        className="min-h-9 rounded-lg border border-border bg-background px-2 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
                      >
                        {template.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                    <span className="label-mono">
                      Saved templates · {savedTemplates.length}
                    </span>
                    <button
                      type="button"
                      onClick={saveCurrentTemplate}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Save current
                    </button>
                  </div>
                  {savedTemplates.length > 0 ? (
                    <div className="space-y-1.5">
                      {savedTemplates.map((template) => (
                        <div
                          key={template.id}
                          className="flex items-center gap-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => applySavedTemplate(template)}
                            className="min-h-8 min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2.5 text-left text-xs text-foreground hover:border-primary/50"
                          >
                            {template.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSavedTemplate(template.id)}
                            aria-label={"Delete " + template.name}
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Save a page layout to reuse it in future case studies on
                      this device.
                    </p>
                  )}
                </section>

                <section className="space-y-3 rounded-2xl border border-border/70 bg-muted/25 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="label-mono">Smart</p>
                    <button
                      type="button"
                      onClick={() => fillUnusedImageGaps()}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Fill gaps now
                    </button>
                  </div>
                  {([
                    ["autoAdaptLayout", "Auto-adapt layout"],
                    ["autoFitText", "Auto-fit text"],
                    ["autoPlaceImages", "Auto-place new images"],
                    ["autoFillGaps", "Auto-fill gaps on upload"],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex min-h-8 items-center justify-between gap-3 text-xs">
                      <span className="text-foreground">{label}</span>
                      <input
                        type="checkbox"
                        checked={doc.smartOptions?.[key] !== false && (key !== "autoFillGaps" || doc.smartOptions?.autoFillGaps === true)}
                        onChange={(event) =>
                          setDoc((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  smartOptions: {
                                    autoAdaptLayout: true,
                                    autoFitText: true,
                                    autoPlaceImages: true,
                                    autoFillGaps: false,
                                    ...prev.smartOptions,
                                    [key]: event.target.checked,
                                  },
                                }
                              : prev,
                          )
                        }
                        className="h-4 w-4 accent-primary"
                      />
                    </label>
                  ))}
                </section>

                <div className="space-y-2">
                  <p className="label-mono">
                    Asset Tray · {imageFiles.length} images /{" "}
                    {media.filter((m) => m.kind === "pdf").length} PDFs
                  </p>
                  {imageFiles.length === 0 &&
                  media.filter((m) => m.kind !== "image").length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      Uploaded images appear here. Drag onto the canvas or click
                      to append.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {imageFiles.map((asset) => (
                        <div
                          key={asset.id}
                          className="flex min-w-0 items-center gap-1"
                        >
                          <div className="min-w-0 flex-1">
                            <DraggableAssetChip
                              blockId="asset-tray"
                              media={asset}
                              resolvedUrl={resolvedUrls[asset.id]}
                              selected={false}
                              onClick={() => addAssetBlock(asset)}
                            />
                          </div>
                          <button
                            type="button"
                            data-export-ignore
                            onClick={() => removeAsset(asset.id)}
                            aria-label={`Remove ${asset.name}`}
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {media
                    .filter((m) => m.kind !== "image")
                    .map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-xs text-muted-foreground"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {asset.name}
                        </span>
                        <button
                          type="button"
                          data-export-ignore
                          onClick={() => removeAsset(asset.id)}
                          aria-label={`Remove ${asset.name}`}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-md hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                </div>
                <div className="space-y-2">
                  <p className="label-mono">Quick Block Palette</p>
                  <div className="flex flex-wrap gap-1.5">
                    {BLOCK_ADDS.map((b) => (
                      <DraggablePaletteChip
                        key={b.type}
                        type={b.type}
                        label={
                          b.type === "header"
                            ? "H1"
                            : b.type === "subheader"
                              ? "H2"
                              : b.type === "paragraph"
                                ? "Text"
                                : b.type === "metrics"
                                  ? "Metrics"
                                  : b.type === "image"
                                    ? "Image"
                                    : b.type === "gallery"
                                      ? "2-Up"
                                      : b.type === "quote"
                                        ? "Note"
                                        : "Divider"
                        }
                        icon={b.icon}
                        onClick={() => addBlock(b.type)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Pane: Interactive Live Sheet Presentation Preview */}
            <div
              className={cn(
                "min-h-0 overflow-y-auto bg-background/60 p-4 sm:p-6",
                previewMode ? "lg:col-span-12" : "lg:col-span-8",
                mobilePane === "edit" && !previewMode
                  ? "hidden lg:block"
                  : "block",
              )}
            >
              <div
                className={cn(
                  "mx-auto overflow-hidden border transition-colors",
                  doc.shadow === false ? "shadow-none" : "shadow-xl",
                  doc.aspect === "story-9x16"
                    ? "max-w-xs"
                    : doc.aspect === "square-1x1"
                      ? "max-w-xl"
                      : doc.aspect === "social-4x5" || doc.aspect === "sheet"
                        ? "max-w-lg"
                        : "max-w-3xl",
                  themeClass,
                )}
                style={{
                  background:
                    doc.backgroundMode === "gradient"
                      ? `linear-gradient(135deg, ${doc.gradientStart ?? "#161618"}, ${doc.gradientEnd ?? "#232328"})`
                      : doc.backgroundColor || undefined,
                  borderRadius: `${doc.cornerRadius ?? 16}px`,
                  borderColor: doc.stroke === false ? "transparent" : undefined,
                  padding: `${doc.pagePadding ?? 6.8}%`,
                  fontFamily: doc.bodyFont === "serif" ? "Georgia, serif" : undefined,
                }}
              >
                <div
                  className={cn(
                    "font-num mb-6 flex items-center justify-between text-[0.68rem] font-bold uppercase tracking-widest",
                    mutedText,
                  )}
                >
                  <span className={accentText}>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      role="textbox"
                      aria-label="Edit project group"
                      onInput={(e) =>
                        setDoc((prev) =>
                          prev
                            ? {
                                ...prev,
                                projectGroup: e.currentTarget.textContent ?? "",
                              }
                            : prev,
                        )
                      }
                      className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                    >
                      {doc.projectGroup}
                    </span>{" "}
                    · CASE STUDY
                  </span>
                  <span
                    contentEditable
                    suppressContentEditableWarning
                    role="textbox"
                    aria-label="Edit design type"
                    onInput={(e) =>
                      setDoc((prev) =>
                        prev
                          ? {
                              ...prev,
                              designType: e.currentTarget.textContent ?? "",
                            }
                          : prev,
                      )
                    }
                    className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                  >
                    {doc.designType}
                  </span>
                </div>

                <div className="flex flex-col" style={{ gap: `${doc.blockGap ?? 18}px` }}>
                  {doc.blocks.map((block, index) => {
                    const isSelected = selectedBlockId === block.id;
                    const wrap = (content: ReactNode) => (
                      <div key={block.id} className="group/insert relative">
                        <CanvasSortableBlock
                          block={block}
                          index={index}
                          selected={isSelected}
                          onSelect={() => setSelectedBlockId(block.id)}
                          onDuplicate={() => duplicateBlock(block.id)}
                          onRemove={() => removeBlock(block.id)}
                          onToggleCaption={() => toggleBlockCaption(block.id)}
                          onSwitchLayout={() => switchImageLayout(block.id)}
                        >
                          {content}
                        </CanvasSortableBlock>
                        <div
                          data-export-ignore
                          className="flex justify-center py-1 opacity-0 transition-opacity group-hover/insert:opacity-100 group-focus-within/insert:opacity-100"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setInsertAtIndex(
                                insertAtIndex === index + 1 ? null : index + 1,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[0.65rem] text-muted-foreground hover:border-primary/50"
                          >
                            <Plus className="h-3 w-3" /> Insert Block
                          </button>
                        </div>
                        {insertAtIndex === index + 1 && (
                          <div
                            data-export-ignore
                            className="flex flex-wrap justify-center gap-1.5 py-2"
                          >
                            {BLOCK_ADDS.map((entry) => (
                              <button
                                key={entry.type}
                                type="button"
                                onClick={() => addBlock(entry.type, index + 1)}
                                className="rounded-md border border-border bg-card px-2 py-1 text-[0.65rem] text-muted-foreground"
                              >
                                {entry.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );

                    if (block.type === "header") {
                      return wrap(
                        <div
                          className={
                            block.align === "center" ? "text-center" : ""
                          }
                        >
                          <h3
                            className="font-display text-2xl font-bold tracking-tight sm:text-3xl"
                            style={{ fontFamily: doc.headingFont === "sans" ? "'Plus Jakarta Sans', Inter, sans-serif" : "Georgia, serif" }}
                          >
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit case study headline"
                              onInput={(e) => {
                                const value = e.currentTarget.textContent ?? "";
                                updateBlock(block.id, { title: value });
                                setDoc((prev) =>
                                  prev ? { ...prev, title: value } : prev,
                                );
                              }}
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.title || doc.title}
                            </span>
                          </h3>
                          {block.text && (
                            <p className={cn("mt-1.5 text-sm", mutedText)}>
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                role="textbox"
                                aria-label="Edit header subtitle"
                                onInput={(e) =>
                                  updateBlock(block.id, {
                                    text: e.currentTarget.textContent ?? "",
                                  })
                                }
                                className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                              >
                                {block.text}
                              </span>
                            </p>
                          )}
                        </div>,
                      );
                    }
                    if (block.type === "subheader") {
                      return wrap(
                        <div className="pt-2">
                          {block.text && (
                            <p
                              className={cn(
                                "font-num text-[0.68rem] font-bold uppercase tracking-widest",
                                accentText,
                              )}
                            >
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                role="textbox"
                                aria-label="Edit section eyebrow"
                                onInput={(e) =>
                                  updateBlock(block.id, {
                                    text: e.currentTarget.textContent ?? "",
                                  })
                                }
                                className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                              >
                                {block.text}
                              </span>
                            </p>
                          )}
                          <h4 className="mt-0.5 font-display text-xl font-bold">
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit section heading"
                              onInput={(e) =>
                                updateBlock(block.id, {
                                  title: e.currentTarget.textContent ?? "",
                                })
                              }
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.title}
                            </span>
                          </h4>
                        </div>,
                      );
                    }
                    if (block.type === "paragraph") {
                      return wrap(
                        <p className="whitespace-pre-line text-sm leading-relaxed opacity-90">
                          <span
                            contentEditable
                            suppressContentEditableWarning
                            role="textbox"
                            aria-label="Edit paragraph"
                            onInput={(e) =>
                              updateBlock(block.id, {
                                text: e.currentTarget.innerText ?? "",
                              })
                            }
                            className="block whitespace-pre-wrap outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                          >
                            {block.text}
                          </span>
                        </p>,
                      );
                    }
                    if (block.type === "eyebrow") {
                      return wrap(
                        <p
                          className={cn(
                            "font-num text-xs font-bold uppercase tracking-[0.18em]",
                            accentText,
                          )}
                        >
                          <span
                            contentEditable
                            suppressContentEditableWarning
                            role="textbox"
                            aria-label="Edit eyebrow"
                            onInput={(e) =>
                              updateBlock(block.id, {
                                text: e.currentTarget.textContent ?? "",
                              })
                            }
                            className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                          >
                            {block.text}
                          </span>
                        </p>,
                      );
                    }
                    if (block.type === "tag") {
                      return wrap(
                        <div>
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-3 py-1 text-xs font-semibold",
                              cardSurface,
                              accentText,
                            )}
                          >
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit tag"
                              onInput={(e) =>
                                updateBlock(block.id, {
                                  text: e.currentTarget.textContent ?? "",
                                })
                              }
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.text}
                            </span>
                          </span>
                        </div>,
                      );
                    }
                    if (block.type === "list") {
                      const listItems = (block.text ?? "")
                        .split("\n")
                        .filter((line) => line.length > 0);
                      const listStyle = block.listStyle ?? "circle";
                      return wrap(
                        <div className="space-y-2">
                          <div
                            data-export-ignore
                            className="flex flex-wrap gap-1"
                          >
                            {(["circle", "outline", "plain"] as const).map(
                              (style) => (
                                <button
                                  key={style}
                                  type="button"
                                  onClick={() =>
                                    updateBlock(block.id, { listStyle: style })
                                  }
                                  aria-pressed={listStyle === style}
                                  className={cn(
                                    "rounded-md border px-2 py-1 text-[0.65rem] capitalize",
                                    listStyle === style
                                      ? "border-primary bg-primary/10 text-foreground"
                                      : "border-border text-muted-foreground",
                                  )}
                                >
                                  {style}
                                </button>
                              ),
                            )}
                          </div>
                          <div className="space-y-2">
                            {listItems.map((line, itemIndex) => (
                              <div
                                key={itemIndex}
                                className="flex items-start gap-2 text-sm leading-relaxed"
                              >
                                <span
                                  className={cn(
                                    "mt-0.5 inline-flex h-5 min-w-5 items-center justify-center text-xs font-semibold",
                                    accentText,
                                  )}
                                >
                                  {listStyle === "plain"
                                    ? itemIndex + 1 + "."
                                    : listStyle === "outline"
                                      ? "○"
                                      : "●"}
                                </span>
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  role="textbox"
                                  aria-label={
                                    "Edit list item " + (itemIndex + 1)
                                  }
                                  onInput={(e) => {
                                    const nextItems = [...listItems];
                                    nextItems[itemIndex] =
                                      e.currentTarget.textContent ?? "";
                                    updateBlock(block.id, {
                                      text: nextItems.join("\n"),
                                    });
                                  }}
                                  className="min-w-0 flex-1 outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                                >
                                  {line}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>,
                      );
                    }
                    if (block.type === "divider") {
                      return wrap(
                        <div className="py-1">
                          <hr className="border-t border-current/20" />
                        </div>,
                      );
                    }
                    if (block.type === "metrics") {
                      return wrap(
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {(block.stats ?? []).map((st, sIdx) => (
                            <div
                              key={sIdx}
                              className={cn(
                                "rounded-2xl border p-3",
                                cardSurface,
                              )}
                            >
                              <p
                                className={cn(
                                  "font-num text-[0.62rem] font-semibold uppercase tracking-wider",
                                  mutedText,
                                )}
                              >
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  role="textbox"
                                  aria-label={`Edit metric label ${sIdx + 1}`}
                                  onInput={(e) => {
                                    const next = [...(block.stats ?? [])];
                                    next[sIdx] = {
                                      ...st,
                                      label: e.currentTarget.textContent ?? "",
                                    };
                                    updateBlock(block.id, { stats: next });
                                  }}
                                  className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                                >
                                  {st.label}
                                </span>
                              </p>
                              <p
                                className={cn(
                                  "font-num mt-1 truncate text-sm font-bold",
                                  sIdx === 0 && accentText,
                                )}
                              >
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  role="textbox"
                                  aria-label={`Edit metric value ${sIdx + 1}`}
                                  onInput={(e) => {
                                    const next = [...(block.stats ?? [])];
                                    next[sIdx] = {
                                      ...st,
                                      value: e.currentTarget.textContent ?? "",
                                    };
                                    updateBlock(block.id, { stats: next });
                                  }}
                                  className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                                >
                                  {st.value}
                                </span>
                              </p>
                            </div>
                          ))}
                        </div>,
                      );
                    }
                    if (block.type === "stat") {
                      return wrap(
                        <div
                          className={cn("rounded-2xl border p-4", cardSurface)}
                        >
                          <p
                            className={cn(
                              "font-num text-xs font-semibold uppercase tracking-wider",
                              mutedText,
                            )}
                          >
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit stat label"
                              onInput={(e) =>
                                updateBlock(block.id, {
                                  title: e.currentTarget.textContent ?? "",
                                })
                              }
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.title}
                            </span>
                          </p>
                          <p
                            className={cn(
                              "font-num mt-2 text-2xl font-bold tabular-nums",
                              accentText,
                            )}
                          >
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit stat value"
                              onInput={(e) =>
                                updateBlock(block.id, {
                                  text: e.currentTarget.textContent ?? "",
                                })
                              }
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.text}
                            </span>
                          </p>
                        </div>,
                      );
                    }
                    if (block.type === "quote") {
                      return wrap(
                        <div
                          className={cn(
                            "rounded-2xl border border-current/15 p-4",
                            cardSurface,
                          )}
                        >
                          {block.title && (
                            <p
                              className={cn(
                                "font-num mb-1.5 text-[0.68rem] font-bold uppercase tracking-wider",
                                accentText,
                              )}
                            >
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                role="textbox"
                                aria-label="Edit note label"
                                onInput={(e) =>
                                  updateBlock(block.id, {
                                    title: e.currentTarget.textContent ?? "",
                                  })
                                }
                                className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                              >
                                {block.title}
                              </span>
                            </p>
                          )}
                          <p className="font-display text-sm italic leading-relaxed opacity-90">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "mr-1.5 font-serif text-base not-italic",
                                accentText,
                              )}
                            >
                              “
                            </span>
                            <span
                              contentEditable
                              suppressContentEditableWarning
                              role="textbox"
                              aria-label="Edit note text"
                              onInput={(e) =>
                                updateBlock(block.id, {
                                  text: e.currentTarget.innerText ?? "",
                                })
                              }
                              className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                            >
                              {block.text}
                            </span>
                          </p>
                        </div>,
                      );
                    }
                    if (block.type === "image") {
                      const mid = block.mediaIds?.[0];
                      const url = mid ? resolvedUrls[mid] : undefined;
                      return wrap(
                        <figure className="space-y-1.5">
                          <div
                            className={cn(
                              "flex items-center justify-center overflow-hidden rounded-2xl border p-3",
                              cardSurface,
                            )}
                            style={{
                              width: `${block.imageWidth ?? 100}%`,
                              height: `${block.imageHeight ?? 320}px`,
                              marginInline: "auto",
                              borderRadius: `${block.imageRadius ?? doc.cornerRadius ?? 16}px`,
                              resize: "both",
                              overflow: "auto",
                            }}
                            onPointerUp={(event) => {
                              const rect = event.currentTarget.getBoundingClientRect();
                              const parentWidth = event.currentTarget.parentElement?.clientWidth ?? rect.width;
                              updateBlock(block.id, {
                                imageWidth: Math.max(50, Math.min(100, Math.round((rect.width / parentWidth) * 100))),
                                imageHeight: Math.max(180, Math.min(640, Math.round(rect.height))),
                              });
                            }}
                          >
                            {url ? (
                              <img
                                src={url}
                                alt={block.caption || doc.title}
                                className={cn(
                                  "h-full w-full",
                                  block.imageFit === "cover"
                                    ? "object-cover"
                                    : "object-contain",
                                )}
                                style={{
                                  objectPosition: `${50 + (block.imageX ?? 0)}% ${50 + (block.imageY ?? 0)}%`,
                                  transform: `scale(${block.imageZoom ?? 1}) ${block.imageFlipX ? "scaleX(-1)" : ""}`,
                                  borderRadius: `${block.imageRadius ?? 12}px`,
                                }}
                              />
                            ) : (
                              <span className={cn("text-xs", mutedText)}>
                                Drop or select an image asset
                              </span>
                            )}
                          </div>
                          {block.caption && block.showCaption !== false && (
                            <figcaption className={cn("text-xs", mutedText)}>
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                role="textbox"
                                aria-label="Edit caption"
                                onInput={(e) =>
                                  updateBlock(block.id, {
                                    caption: e.currentTarget.textContent ?? "",
                                  })
                                }
                                className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                              >
                                {block.caption}
                              </span>
                            </figcaption>
                          )}
                        </figure>,
                      );
                    }
                    if (block.type === "gallery") {
                      const ids = (block.mediaIds ?? []).slice(0, 2);
                      return wrap(
                        <figure className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-3">
                            {[0, 1].map((slot) => {
                              const mid = ids[slot];
                              const url = mid ? resolvedUrls[mid] : undefined;
                              return (
                                <div
                                  key={slot}
                                  className={cn(
                                    "flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl border p-2.5",
                                    cardSurface,
                                  )}
                                >
                                  {url ? (
                                    <img
                                      src={url}
                                      alt={
                                        block.caption || `Visual ${slot + 1}`
                                      }
                                      className="max-h-full max-w-full rounded-lg object-contain"
                                    />
                                  ) : (
                                    <span className={cn("text-xs", mutedText)}>
                                      Slot {slot + 1}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {block.caption && block.showCaption !== false && (
                            <figcaption className={cn("text-xs", mutedText)}>
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                role="textbox"
                                aria-label="Edit caption"
                                onInput={(e) =>
                                  updateBlock(block.id, {
                                    caption: e.currentTarget.textContent ?? "",
                                  })
                                }
                                className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                              >
                                {block.caption}
                              </span>
                            </figcaption>
                          )}
                        </figure>,
                      );
                    }
                    return null;
                  })}
                  <CanvasTailDropzone active={activeDrag !== null} />
                </div>

                {doc.showFooter !== false && (
                  <div
                    className={cn(
                      "mt-8 flex items-center justify-between border-t border-current/15 pt-4 text-xs",
                      mutedText,
                    )}
                  >
                    <span>
                      Prepared by{" "}
                      <span
                        contentEditable
                        suppressContentEditableWarning
                        role="textbox"
                        aria-label="Edit byline"
                        onInput={(e) =>
                          setDoc((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  preparedBy: e.currentTarget.textContent ?? "",
                                }
                              : prev,
                          )
                        }
                        className="outline-none focus-visible:ring-1 focus-visible:ring-primary/40"
                      >
                        {doc.preparedBy || ownerName}
                      </span>
                    </span>
                    <span
                      className={cn("font-semibold", accentText)}
                      contentEditable
                      suppressContentEditableWarning
                      role="textbox"
                      aria-label="Edit footer project group"
                      onInput={(e) =>
                        setDoc((prev) =>
                          prev
                            ? {
                                ...prev,
                                projectGroup: e.currentTarget.textContent ?? "",
                              }
                            : prev,
                        )
                      }
                    >
                      {doc.projectGroup}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <DragOverlay>
            {activeDrag ? (
              <div className="rounded-xl border border-primary bg-popover px-3 py-1.5 text-xs font-semibold text-foreground shadow-2xl">
                {activeDrag.kind === "block"
                  ? `Moving ${activeDrag.type.toUpperCase()} block`
                  : activeDrag.kind === "palette"
                    ? `Insert ${activeDrag.label}`
                    : `Place ${activeDrag.name}`}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>
    </div>
  );
  return <Portal>{overlay}</Portal>;
}
