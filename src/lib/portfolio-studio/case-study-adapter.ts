import type {
  CaseStudyAspect,
  CaseStudyBlock,
  CaseStudyDoc,
  CaseStudyTheme,
  DB,
  DesignMedia,
} from "@/lib/domain/types";
import { loadMediaBlob } from "@/lib/media-store";
import {
  autoBuildCaseStudy,
  caseStudyKey,
  uid,
  type ShowcaseWorkItem,
} from "@/lib/store";
import {
  buildDefaultStudioInfoFromDB,
  resolveBlockText,
  uid6,
} from "./layout-engine";
import { BASE_STYLE, buildPresetStyle } from "./templates";
import type {
  PortfolioBlock,
  PortfolioFormat,
  PortfolioImageAsset,
  PortfolioPage,
  PortfolioProjectSnapshot,
  StudioInfo,
} from "./types";

const ASPECT_TO_FORMAT: Record<CaseStudyAspect, PortfolioFormat> = {
  "slide-16x9": "L",
  sheet: "P",
  "square-1x1": "S",
  "social-4x5": "F",
  "story-9x16": "T",
};

const FORMAT_TO_ASPECT: Record<PortfolioFormat, CaseStudyAspect> = {
  L: "slide-16x9",
  P: "sheet",
  S: "square-1x1",
  F: "social-4x5",
  T: "story-9x16",
};

const THEME_TO_PRESET: Record<CaseStudyTheme, string> = {
  obsidian: "obsidian",
  paper: "paper-editorial",
  slate: "slate-minimal",
};

function convertBlockListToGridPage(
  blocks: CaseStudyBlock[],
  imageUrlByMediaId: Map<string, string>,
  cloudAssetIdByMediaId: Map<string, string>,
): PortfolioBlock[] {
  const out: PortfolioBlock[] = [];
  let yL = 0;
  let yP = 0;

  // Separate hero intro vs remaining media-heavy blocks
  const pushL = (hL: number, hP: number, make: (curYL: number, curYP: number) => PortfolioBlock[]) => {
    out.push(...make(yL, yP));
    yL += hL;
    yP += hP;
  };

  for (const b of blocks) {
    if (b.type === "header") {
      if (yL >= 11) yL = 0;
      pushL(2.8, 2.5, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "h",
          g: { L: [0, yl, 14, 2.6], P: [0, yp, 12, 2.3] },
          t: b.title || "Case Study",
          t2: b.text || "",
          ...(b.align === "center" ? { al: "center" as const } : {}),
        },
      ]);
    } else if (b.type === "eyebrow") {
      pushL(0.8, 0.7, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "eb",
          g: { L: [0, yl, 14, 0.7], P: [0, yp, 12, 0.65] },
          t: b.text || "Section",
        },
      ]);
    } else if (b.type === "subheader") {
      pushL(1.8, 1.7, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "h",
          g: { L: [0, yl, 14, 1.7], P: [0, yp, 12, 1.6] },
          t: b.title || "Overview",
          t2: b.text || "",
          fs: 36,
        },
      ]);
    } else if (b.type === "paragraph") {
      pushL(2.2, 2.4, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "p",
          g: { L: [0, yl, 14, 2.0], P: [0, yp, 12, 2.2] },
          t: b.text || "",
        },
      ]);
    } else if (b.type === "quote") {
      pushL(2.2, 2.2, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "p",
          g: { L: [0, yl, 14, 2.0], P: [0, yp, 12, 2.0] },
          t: `${b.title ? `${b.title}: ` : ""}${b.text || ""}`,
          cs: "card",
        },
      ]);
    } else if (b.type === "list") {
      const lines = (b.text || "").split("\n").filter(Boolean).slice(0, 4);
      lines.forEach((line, idx) => {
        pushL(1.2, 1.1, (yl, yp) => [
          {
            id: idx === 0 ? b.id || uid6() : uid6(),
            k: "li",
            g: { L: [0, yl, 14, 1.1], P: [0, yp, 12, 1.0] },
            n: idx + 1,
            t: line,
          },
        ]);
      });
    } else if (b.type === "tag") {
      pushL(1.0, 0.9, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "tag",
          g: { L: [0, yl, 5, 0.9], P: [0, yp, 5, 0.85] },
          t: b.text || "Tag",
        },
      ]);
    } else if (b.type === "stat") {
      pushL(2.2, 2.0, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "stat",
          g: { L: [0, yl, 6, 2.1], P: [0, yp, 6, 2.0] },
          t: b.text || "100%",
          t2: b.title || "Metric",
        },
      ]);
    } else if (b.type === "metrics" && b.stats?.length) {
      const items = b.stats.slice(0, 3);
      const colWL = +(14 / items.length).toFixed(2);
      const colWP = +(12 / items.length).toFixed(2);
      pushL(2.2, 2.1, (yl, yp) =>
        items.map((st, idx) => ({
          id: idx === 0 ? b.id || uid6() : uid6(),
          k: "stat" as const,
          g: {
            L: [+(idx * colWL).toFixed(2), yl, colWL, 2.0],
            P: [+(idx * colWP).toFixed(2), yp, colWP, 2.0],
          },
          t: st.value,
          t2: st.label,
          fs: 36,
        })),
      );
    } else if (b.type === "divider") {
      pushL(0.45, 0.45, (yl, yp) => [
        {
          id: b.id || uid6(),
          k: "div",
          g: { L: [0, yl, 14, 0.4], P: [0, yp, 12, 0.4] },
          th: 2,
        },
      ]);
    } else if (b.type === "image") {
      const mid = b.mediaIds?.[0];
      const src = mid ? imageUrlByMediaId.get(mid) : undefined;
      out.push({
        id: b.id || uid6(),
        k: "img",
        g: {
          L: [14.5, 0, 9.5, 12],
          P: [0, Math.min(11, Math.max(8, yP)), 12, 7.2],
        },
        ...(src ? { src } : {}),
        ...(mid && cloudAssetIdByMediaId.get(mid) ? { cloudAssetId: cloudAssetIdByMediaId.get(mid) } : {}),
        ...(b.imageFit === "contain" ? { fit: true } : {}),
        ...(b.imageZoom && b.imageZoom !== 1
          ? { zoom: Math.round(b.imageZoom * 100) }
          : {}),
        ...(b.imageX != null ? { px: 50 + b.imageX } : {}),
        ...(b.imageY != null ? { py: 50 + b.imageY } : {}),
        ...(b.imageFlipX ? { fx: true } : {}),
        ...(b.imageRadius != null ? { rad: b.imageRadius } : {}),
      });
    } else if (b.type === "gallery") {
      const ids = (b.mediaIds ?? []).slice(0, 2);
      const src0 = ids[0] ? imageUrlByMediaId.get(ids[0]) : undefined;
      const src1 = ids[1] ? imageUrlByMediaId.get(ids[1]) : undefined;
      const gYL = Math.min(6, yL);
      const gYP = Math.min(11, Math.max(7.5, yP));
      out.push(
        {
          id: b.id || uid6(),
          k: "img",
          g: { L: [14.5, gYL, 9.5, 5.8], P: [0, gYP, 6, 6] },
          ...(src0 ? { src: src0 } : {}),
          ...(ids[0] && cloudAssetIdByMediaId.get(ids[0]) ? { cloudAssetId: cloudAssetIdByMediaId.get(ids[0]) } : {}),
        },
        {
          id: uid6(),
          k: "img",
          g: { L: [14.5, gYL + 6.1, 9.5, 5.9], P: [6, gYP, 6, 6] },
          ...(src1 ? { src: src1 } : {}),
          ...(ids[1] && cloudAssetIdByMediaId.get(ids[1]) ? { cloudAssetId: cloudAssetIdByMediaId.get(ids[1]) } : {}),
        },
      );
      yP += 6.2;
    }
  }

  return out;
}

/**
 * Resolve all DesignMedia URLs (IndexedDB blobs + inline dataUrls) and build a unified
 * PortfolioProjectSnapshot for editing any ShowcaseWorkItem inside the unified Studio.
 */
export async function buildCaseStudyStudioSnapshot(options: {
  item: ShowcaseWorkItem;
  existingDoc?: CaseStudyDoc | undefined;
  mediaList: DesignMedia[];
  db: DB;
}): Promise<{
  snapshot: PortfolioProjectSnapshot;
  resolvedUrlMap: Map<string, string>;
}> {
  const { item, existingDoc, mediaList, db } = options;
  const resolvedUrlMap = new Map<string, string>();
  const cloudAssetIdByMediaId = new Map<string, string>(
    mediaList.filter((media) => media.cloudAssetId).map((media): [string, string] => [media.id, media.cloudAssetId!]),
  );
  const lib: PortfolioImageAsset[] = [];

  for (const m of mediaList) {
    if (m.kind !== "image") continue;
    const blobUrl = (await loadMediaBlob(m.id)) || m.dataUrl;
    if (blobUrl) {
      resolvedUrlMap.set(m.id, blobUrl);
      lib.push({
        id: `rv-${m.id}`,
        src: blobUrl,
        label: m.name.replace(/\.[^.]+$/, ""),
        source: "studio",
        ...(m.cloudAssetId ? { cloudAssetId: m.cloudAssetId } : {}),
      });
    }
  }

  const defaultInfo = buildDefaultStudioInfoFromDB(db);
  const projectInfo: StudioInfo = {
    ...defaultInfo,
    studio: item.projectGroup || defaultInfo.studio,
    tagline: `${item.designType || "Design"} · Case Study`,
    about:
      existingDoc?.subtitle ||
      `Case study showcasing creative direction, typography, and deliverable execution for ${item.title}.`,
    doctitle: `${item.title} – Case Study`,
    footer: existingDoc?.showFooter === false ? 0 : 1,
    projects: `${mediaList.length} assets`,
    clients: item.projectGroup || defaultInfo.clients,
  };

  // If this CaseStudyDoc already has an up-to-date unified studioSnapshot, hydrate it cleanly
  if (
    existingDoc?.studioSnapshot &&
    typeof existingDoc.studioSnapshot === "object" &&
    Array.isArray((existingDoc.studioSnapshot as Partial<PortfolioProjectSnapshot>).pages)
  ) {
    const saved = existingDoc.studioSnapshot as PortfolioProjectSnapshot;
    const savedLibById = new Map((saved.lib ?? []).map((a) => [a.id, a]));
    const mergedLib: PortfolioImageAsset[] = [...lib];
    for (const asset of saved.lib ?? []) {
      const existingIndex = mergedLib.findIndex((x) => x.id === asset.id || (asset.src && x.src === asset.src));
      if (existingIndex < 0) {
        mergedLib.push(asset);
      } else {
        const current = mergedLib[existingIndex]!;
        mergedLib[existingIndex] = {
          ...asset,
          ...current,
          cloudAssetId: current.cloudAssetId || asset.cloudAssetId,
        };
      }
    }
    const mergedUrlById = new Map(mergedLib.map((a) => [a.id, a.src]));

    const hydratedPages: PortfolioPage[] = saved.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => {
        if (block.k !== "img" || !block.src) return block;
        // Resolve lightweight asset-id reference (`rv-...`) back into image URL
        const resolved =
          mergedUrlById.get(block.src) ||
          savedLibById.get(block.src)?.src ||
          block.src;
        return { ...block, src: resolved };
      }),
    }));

    return {
      snapshot: {
        ...saved,
        info: { ...projectInfo, ...saved.info },
        lib: mergedLib,
        pages: hydratedPages,
      },
      resolvedUrlMap,
    };
  }

  // Convert legacy CaseStudyDoc or auto-built CaseStudyDoc into rich Portfolio Studio pages
  const sourceDoc = existingDoc ?? autoBuildCaseStudy(item);
  const presetId = THEME_TO_PRESET[sourceDoc.theme] ?? "obsidian";
  const format = ASPECT_TO_FORMAT[sourceDoc.aspect] ?? "L";
  const docPages =
    sourceDoc.pages && sourceDoc.pages.length > 0
      ? sourceDoc.pages
      : [{ id: uid(), title: "Page 1", blocks: sourceDoc.blocks }];

  const gridPages: PortfolioPage[] = docPages.map((pg) => {
    const blocks = convertBlockListToGridPage(pg.blocks, resolvedUrlMap, cloudAssetIdByMediaId);
    // Ensure at least one clean hero showcase page if empty
    if (blocks.length === 0) {
      return {
        id: pg.id || uid6(),
        blocks: [
          {
            id: uid6(),
            k: "eb",
            g: { L: [0, 0, 12, 0.8], P: [0, 0, 12, 0.7] },
            t: `${item.projectGroup || "RothVan"} · Case Study`,
          },
          {
            id: uid6(),
            k: "h",
            g: { L: [0, 1, 12, 3], P: [0, 0.9, 12, 2.2] },
            t: item.title,
            t2: item.designType,
          },
          {
            id: uid6(),
            k: "img",
            g: { L: [13, 0, 11, 12], P: [0, 4, 12, 9] },
            ...(lib[0]?.src ? { src: lib[0].src } : {}),
            ...(lib[0]?.cloudAssetId ? { cloudAssetId: lib[0].cloudAssetId } : {}),
          },
        ],
      };
    }
    return {
      id: pg.id || uid6(),
      blocks,
    };
  });

  return {
    snapshot: {
      o: format,
      st: buildPresetStyle(presetId),
      auto: 0,
      info: projectInfo,
      sw: { adapt: 1, fit: 1, place: 1 },
      ct: [],
      cp: {},
      pk: ["b", presetId],
      lib,
      pages: gridPages,
    },
    resolvedUrlMap,
  };
}

/**
 * Convert a unified PortfolioProjectSnapshot back into a CaseStudyDoc so
 * db.caseStudies remains 100% compatible with PortfolioShowcase cards, search, and sync.
 */
export function snapshotToCaseStudyDoc(options: {
  snapshot: PortfolioProjectSnapshot;
  item: ShowcaseWorkItem;
  existingDoc?: CaseStudyDoc | undefined;
  mediaList: DesignMedia[];
  ownerName: string;
}): CaseStudyDoc {
  const { snapshot, item, existingDoc, mediaList, ownerName } = options;

  // Map active style brightness / preset to CaseStudyTheme
  const presetId = snapshot.pk[0] === "b" ? snapshot.pk[1] : "";
  const theme: CaseStudyTheme =
    presetId === "paper-editorial" ||
    presetId === "refw" ||
    presetId === "ios" ||
    snapshot.st.c0.toLowerCase().startsWith("#f")
      ? "paper"
      : presetId === "slate-minimal"
        ? "slate"
        : "obsidian";

  const srcToMediaId = new Map<string, string>();
  const srcToAssetId = new Map<string, string>();
  const srcToCloudAssetId = new Map<string, string>();
  for (const a of snapshot.lib) {
    srcToAssetId.set(a.src, a.id);
    if (a.cloudAssetId) srcToCloudAssetId.set(a.src, a.cloudAssetId);
    if (a.id.startsWith("rv-")) {
      srcToMediaId.set(a.src, a.id.slice(3));
    }
  }
  for (const m of mediaList) {
    if (m.dataUrl && !srcToMediaId.has(m.dataUrl)) {
      srcToMediaId.set(m.dataUrl, m.id);
    }
  }

  const mapPageBlocksToSummary = (blocks: PortfolioBlock[]): CaseStudyBlock[] =>
    blocks.map((b): CaseStudyBlock => {
      const text = resolveBlockText(b, snapshot.info);
      if (b.k === "h") {
        return {
          id: b.id,
          type: "header",
          title: text,
          ...(b.t2 ? { text: b.t2 } : {}),
        };
      }
      if (b.k === "eb") return { id: b.id, type: "eyebrow", text };
      if (b.k === "li") return { id: b.id, type: "list", text };
      if (b.k === "tag") return { id: b.id, type: "tag", text };
      if (b.k === "stat") {
        return { id: b.id, type: "stat", text, title: b.t2 || "Metric" };
      }
      if (b.k === "div") return { id: b.id, type: "divider" };
      if (b.k === "img") {
        const matchedMediaId = b.src ? srcToMediaId.get(b.src) : undefined;
        return {
          id: b.id,
          type: "image",
          mediaIds: matchedMediaId ? [matchedMediaId] : [],
          showCaption: false,
        };
      }
      return { id: b.id, type: "paragraph", text };
    });

  const legacyPages = snapshot.pages.map((pg, idx) => ({
    id: pg.id,
    title: `Page ${idx + 1}`,
    blocks: mapPageBlocksToSummary(pg.blocks),
  }));

  const firstHeading = snapshot.pages[0]?.blocks.find((b) => b.k === "h");
  const firstHeadingText = firstHeading
    ? resolveBlockText(firstHeading, snapshot.info)
    : "";

  // Strip heavy base64 strings inside studioSnapshot when linked to known asset IDs (`rv-...`)
  const leanSnapshot: PortfolioProjectSnapshot = {
    ...snapshot,
    st: { ...BASE_STYLE, ...snapshot.st },
    lib: snapshot.lib.map((a) =>
      a.cloudAssetId || a.id.startsWith("rv-") ? { ...a, src: "" } : a,
    ),
    pages: snapshot.pages.map((pg) => ({
      ...pg,
      blocks: pg.blocks.map((b) => {
        if (b.k !== "img" || !b.src) return b;
        const cloudAssetId = b.cloudAssetId || srcToCloudAssetId.get(b.src);
        if (cloudAssetId) {
          return { ...b, src: "", cloudAssetId };
        }
        const assetId = srcToAssetId.get(b.src);
        if (assetId && assetId.startsWith("rv-")) {
          return { ...b, src: assetId };
        }
        return b;
      }),
    })),
  };

  return {
    id: existingDoc?.id || caseStudyKey(item.source, item.id),
    itemId: item.id,
    source: item.source,
    title: firstHeadingText || item.title,
    subtitle:
      firstHeading?.t2 ||
      snapshot.info.tagline ||
      `${item.projectGroup} · ${item.designType}`,
    projectGroup: snapshot.info.studio || item.projectGroup || "RothVan",
    designType: item.designType || "Design Portfolio",
    preparedBy: snapshot.info.author || ownerName || "RothVan Design",
    theme,
    aspect: FORMAT_TO_ASPECT[snapshot.o] ?? "slide-16x9",
    showFooter: snapshot.info.footer !== 0,
    blocks: legacyPages[0]?.blocks ?? [],
    pages: legacyPages,
    studioSnapshot: leanSnapshot,
    ...(existingDoc?.cloudDocumentId ? { cloudDocumentId: existingDoc.cloudDocumentId } : {}),
    ...(existingDoc?.cloudDocumentVersion ? { cloudDocumentVersion: existingDoc.cloudDocumentVersion } : {}),
    updatedAt: new Date().toISOString(),
  };
}


/**
 * Prepare a case study for durable cloud storage. Only stable asset UUIDs are
 * serialized; local previews, blob/data URLs and local-only media defer sync.
 */
export function prepareCloudCaseStudyDocument(
  snapshot: PortfolioProjectSnapshot,
  doc: CaseStudyDoc,
): {
  id: string | null;
  documentVersion: number;
  slug: string;
  title: string;
  description: string;
  summary: string;
  featuredAssetId: string | null;
  documentData: Record<string, unknown>;
  assets: Array<{ assetId: string; role: "cover" | "hero" | "gallery"; caption: string }>;
} | null {
  const cloudAssetIdBySrc = new Map<string, string>(
    snapshot.lib.filter((asset) => asset.cloudAssetId && asset.src).map((asset): [string, string] => [asset.src, asset.cloudAssetId!]),
  );
  const relationships = new Map<string, { assetId: string; role: "cover" | "hero" | "gallery"; caption: string }>();
  let hasLocalOnlyMedia = false;

  for (const asset of snapshot.lib) {
    if (asset.cloudAssetId) {
      relationships.set(asset.cloudAssetId, {
        assetId: asset.cloudAssetId,
        role: relationships.size === 0 ? "cover" : "gallery",
        caption: asset.label || "",
      });
    } else if (asset.src) {
      hasLocalOnlyMedia = true;
    }
  }

  const pages = snapshot.pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => {
      if (block.k !== "img") return block;
      const cloudAssetId = block.cloudAssetId || (block.src ? cloudAssetIdBySrc.get(block.src) : undefined);
      if (block.src && !cloudAssetId) hasLocalOnlyMedia = true;
      if (!cloudAssetId) {
        const { src: _localPreview, ...stableBlock } = block;
        return stableBlock;
      }
      if (!relationships.has(cloudAssetId)) {
        relationships.set(cloudAssetId, {
          assetId: cloudAssetId,
          role: relationships.size === 0 ? "cover" : "gallery",
          caption: "",
        });
      }
      const { src: _temporaryPreview, ...stableBlock } = block;
      return { ...stableBlock, cloudAssetId };
    }),
  }));

  if (hasLocalOnlyMedia || (snapshot.st.bgm === "image" && snapshot.st.bgSrc)) return null;

  const documentData = {
    schemaVersion: 1,
    itemKey: [doc.source, doc.itemId].join(":"),
    source: doc.source,
    itemId: doc.itemId,
    title: doc.title,
    subtitle: doc.subtitle,
    projectGroup: doc.projectGroup,
    designType: doc.designType,
    preparedBy: doc.preparedBy || "",
    theme: doc.theme,
    aspect: doc.aspect,
    showFooter: doc.showFooter !== false,
    studioSnapshot: (() => {
      const { bgSrc: _temporaryBackground, ...stableStyle } = snapshot.st;
      return {
        ...snapshot,
        st: stableStyle,
        lib: snapshot.lib.map((asset) => ({ ...asset, src: "" })),
        pages,
      };
    })(),
  };
  const slugBase = [doc.title, doc.source, doc.itemId].join("-")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180)
    .replace(/-+$/g, "");
  const assets = Array.from(relationships.values());
  return {
    id: doc.cloudDocumentId || null,
    documentVersion: Math.max(1, (doc.cloudDocumentVersion || 0) + 1),
    slug: slugBase || ["case-study", doc.source].join("-"),
    title: doc.title.trim() || "Untitled case study",
    description: doc.subtitle || "",
    summary: doc.subtitle || "",
    featuredAssetId: assets[0]?.assetId || null,
    documentData,
    assets,
  };
}

export function buildSocialCaptionFromSnapshot(
  snapshot: PortfolioProjectSnapshot,
): string {
  const headings = snapshot.pages
    .flatMap((p) => p.blocks)
    .filter((b) => b.k === "h")
    .slice(0, 2)
    .map((b) => resolveBlockText(b, snapshot.info))
    .filter(Boolean);
  const paragraphs = snapshot.pages
    .flatMap((p) => p.blocks)
    .filter((b) => b.k === "p")
    .slice(0, 3)
    .map((b) => resolveBlockText(b, snapshot.info))
    .filter(Boolean);
  const tags = snapshot.pages
    .flatMap((p) => p.blocks)
    .filter((b) => b.k === "tag")
    .map((b) => `#${resolveBlockText(b, snapshot.info).replace(/\s+/g, "")}`)
    .filter((t) => t.length > 1)
    .slice(0, 4);

  const studioTag = snapshot.info.studio
    ? `#${snapshot.info.studio.replace(/\s+/g, "")}`
    : "#RothVanDesign";

  return [
    headings.join(" — ") || snapshot.info.studio,
    ...paragraphs,
    [studioTag, ...tags, "#DesignPortfolio"].join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");
}
