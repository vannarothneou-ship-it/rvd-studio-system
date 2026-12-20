import { trailingMonths, uid } from "./domain/dates";
import {
  normalizeServicePillar,
  type CaseStudyBlock,
  type CaseStudyDoc,
  type DB,
  type DesignMedia,
  type Project,
  type Service,
} from "./domain/types";
import { shortDate } from "./format";

export function inferStudioDesignType(
  project: Project,
  service?: Service,
): string {
  const txt =
    `${project.name} ${service?.name ?? ""} ${(service?.tags ?? []).join(" ")}`.toLowerCase();
  const pillar = normalizeServicePillar(service?.pillar ?? "");
  if (/\bui\b|ux|web|landing|homepage|app|figma/.test(txt)) {
    return "UI & Web";
  }
  if (/deck|presentation|pitch|slide|profile/.test(txt)) {
    return "Presentation & Deck";
  }
  if (/social|campaign|post|poster|banner|promo|ad\b/.test(txt)) {
    return "Social & Campaign";
  }
  if (
    /print|brochure|flyer|folder|letterhead|card|catalog|leaflet|menu/.test(txt)
  ) {
    return "Print & Collateral";
  }
  if (/pack|box|label|bottle|pouch|dieline|bag/.test(txt)) {
    return "Marketing & Packaging";
  }
  if (pillar === "Branding Design") return "Branding & Identity";
  if (pillar === "Spatial Design") return "Spatial & Signage";
  if (pillar === "Marketing & Packaging") return "Marketing & Packaging";
  if (pillar === "Creative & Digital") return "Creative & Digital";
  return "Other";
}

export interface ShowcaseWorkItem {
  id: string;
  source: "work" | "studio";
  code: string;
  title: string;
  subtitle: string;
  projectGroup: string;
  designType: string;
  status: string;
  completed: boolean;
  date: string;
  artworkCount: number;
  media: DesignMedia[];
  notes: string;
  featured: boolean;
  version?: string;
  dimensions?: string;
  fileFormats?: string;
  productionSpec?: string;
}

export function designOutputSummary(
  db: Pick<DB, "services" | "clients" | "workTasks" | "projects">,
) {
  const svcMap = new Map(db.services.map((s) => [s.id, s]));
  const clientMap = new Map(db.clients.map((c) => [c.id, c]));
  const items: ShowcaseWorkItem[] = [];

  for (const t of db.workTasks ?? []) {
    const projectGroup = (t.projectName || t.company || "General").trim();
    items.push({
      id: t.id,
      source: "work",
      code: t.code,
      title: t.title || "Untitled task",
      subtitle:
        t.projectName && t.company && t.projectName !== t.company
          ? `${t.projectName} · ${t.company}`
          : projectGroup,
      projectGroup,
      designType: t.designType || "Other",
      status: t.status,
      completed: t.status === "Completed",
      date: t.completedDate || t.dueDate || t.startDate || "",
      artworkCount: Math.max(1, Number(t.artworkCount) || 1),
      media: Array.isArray(t.media) ? t.media : [],
      notes: t.notes || "",
      featured: Boolean(t.featured),
      ...(t.version ? { version: t.version } : {}),
      ...(t.dimensions ? { dimensions: t.dimensions } : {}),
      ...(t.fileFormats ? { fileFormats: t.fileFormats } : {}),
      ...(t.productionSpec ? { productionSpec: t.productionSpec } : {}),
    });
  }

  for (const p of db.projects) {
    if (p.status === "Lost") continue;
    const svc = p.serviceId ? svcMap.get(p.serviceId) : undefined;
    const client = p.clientId ? clientMap.get(p.clientId) : undefined;
    const completed = p.status === "Delivered" || p.status === "Closed";
    const clientLabel = client?.name || "Freelance Studio";
    items.push({
      id: p.id,
      source: "studio",
      code: p.code,
      title: p.name || p.code,
      subtitle: clientLabel,
      projectGroup: clientLabel,
      designType: inferStudioDesignType(p, svc),
      status: p.status,
      completed,
      date: p.delivered || p.due || p.start || "",
      artworkCount: Math.max(1, Number(p.artworkCount) || 1),
      media: Array.isArray(p.media) ? p.media : [],
      notes: svc?.name ?? "",
      featured: Boolean(p.featured),
    });
  }

  const byTypeMap = new Map<
    string,
    {
      designType: string;
      workProjects: number;
      studioProjects: number;
      totalProjects: number;
      completedProjects: number;
      artworkCount: number;
    }
  >();

  const byProjectMap = new Map<
    string,
    {
      projectGroup: string;
      workProjects: number;
      studioProjects: number;
      totalProjects: number;
      completedProjects: number;
      artworkCount: number;
      mediaCount: number;
      latestDate: string;
    }
  >();

  let completedTotal = 0;
  let activeTotal = 0;
  let totalArtworks = 0;
  let mediaCount = 0;
  let workCompleted = 0;
  let workActive = 0;
  let studioCompleted = 0;
  let studioActive = 0;
  let featuredCount = 0;

  for (const it of items) {
    totalArtworks += it.artworkCount;
    mediaCount += it.media.length;
    if (it.featured) featuredCount += 1;
    if (it.completed) {
      completedTotal += 1;
      if (it.source === "work") workCompleted += 1;
      else studioCompleted += 1;
    } else if (it.status !== "Backlog" && it.status !== "On hold") {
      activeTotal += 1;
      if (it.source === "work") workActive += 1;
      else studioActive += 1;
    }

    const row = byTypeMap.get(it.designType) ?? {
      designType: it.designType,
      workProjects: 0,
      studioProjects: 0,
      totalProjects: 0,
      completedProjects: 0,
      artworkCount: 0,
    };
    if (it.source === "work") row.workProjects += 1;
    else row.studioProjects += 1;
    row.totalProjects += 1;
    if (it.completed) row.completedProjects += 1;
    row.artworkCount += it.artworkCount;
    byTypeMap.set(it.designType, row);

    const groupRow = byProjectMap.get(it.projectGroup) ?? {
      projectGroup: it.projectGroup,
      workProjects: 0,
      studioProjects: 0,
      totalProjects: 0,
      completedProjects: 0,
      artworkCount: 0,
      mediaCount: 0,
      latestDate: "",
    };
    if (it.source === "work") groupRow.workProjects += 1;
    else groupRow.studioProjects += 1;
    groupRow.totalProjects += 1;
    if (it.completed) groupRow.completedProjects += 1;
    groupRow.artworkCount += it.artworkCount;
    groupRow.mediaCount += it.media.length;
    if (it.date && it.date > groupRow.latestDate) {
      groupRow.latestDate = it.date;
    }
    byProjectMap.set(it.projectGroup, groupRow);
  }

  const months = trailingMonths(12);
  const monthMap = new Map<
    string,
    { work: number; studio: number; artworks: number }
  >();
  for (const m of months) {
    monthMap.set(m, { work: 0, studio: 0, artworks: 0 });
  }
  for (const it of items) {
    if (!it.completed || !it.date) continue;
    const ym = it.date.slice(0, 7);
    const bucket = monthMap.get(ym);
    if (!bucket) continue;
    if (it.source === "work") bucket.work += 1;
    else bucket.studio += 1;
    bucket.artworks += it.artworkCount;
  }

  const monthlyTrend = months.map((m) => {
    const b = monthMap.get(m)!;
    const dt = new Date(m + "-01T00:00:00Z");
    return {
      m,
      label: dt.toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      fullDate: dt.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      work: b.work,
      studio: b.studio,
      total: b.work + b.studio,
      artworks: b.artworks,
    };
  });

  const byType = Array.from(byTypeMap.values()).sort(
    (a, b) =>
      b.totalProjects - a.totalProjects || b.artworkCount - a.artworkCount,
  );

  const byProjectGroup = Array.from(byProjectMap.values()).sort(
    (a, b) =>
      b.artworkCount - a.artworkCount || b.totalProjects - a.totalProjects,
  );

  const sortedItems = [...items].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const hasMediaA = a.media.length > 0 ? 1 : 0;
    const hasMediaB = b.media.length > 0 ? 1 : 0;
    if (hasMediaA !== hasMediaB) return hasMediaB - hasMediaA;
    return (b.date || "").localeCompare(a.date || "");
  });

  return {
    items: sortedItems,
    completedTotal,
    activeTotal,
    totalProjects: items.length,
    totalArtworks,
    mediaCount,
    featuredCount,
    workCompleted,
    workActive,
    studioCompleted,
    studioActive,
    byType,
    byProjectGroup,
    monthlyTrend,
  };
}

export function caseStudyKey(source: "work" | "studio", itemId: string) {
  return `${source}:${itemId}`;
}

export function autoBuildCaseStudy(
  item: ShowcaseWorkItem,
  existing?: CaseStudyDoc,
): CaseStudyDoc {
  const id = caseStudyKey(item.source, item.id);
  const imgs = item.media.filter((m) => m.kind === "image");
  const pdfs = item.media.filter((m) => m.kind === "pdf");
  const blocks: CaseStudyBlock[] = [
    {
      id: uid(),
      type: "header",
      title: item.title || "Design Case Study",
      text: `${item.projectGroup} · ${item.designType}`,
      align: "left",
    },
    {
      id: uid(),
      type: "metrics",
      stats: [
        { label: "Client / Brand", value: item.projectGroup || "RothVan" },
        { label: "Discipline", value: item.designType },
        {
          label: "Deliverables",
          value: `${item.artworkCount} ${item.artworkCount === 1 ? "piece" : "pieces"}`,
        },
        {
          label: "Status",
          value: item.date ? shortDate(item.date) : item.status,
        },
      ],
    },
    {
      id: uid(),
      type: "subheader",
      title: "Project Brief & Creative Direction",
      text: "Overview & Visual Execution",
    },
    {
      id: uid(),
      type: "paragraph",
      text:
        item.notes.trim() ||
        `Crafted for ${item.projectGroup} under ${item.designType}, delivering ${item.artworkCount} production-ready ${item.artworkCount === 1 ? "asset" : "assets"} aligned with brand consistency and campaign impact.`,
    },
    { id: uid(), type: "divider" },
  ];

  if (imgs.length === 1) {
    blocks.push({
      id: uid(),
      type: "image",
      mediaIds: [imgs[0]!.id],
      caption: imgs[0]!.name.replace(/\.[^.]+$/, ""),
    });
  } else if (imgs.length === 2) {
    blocks.push({
      id: uid(),
      type: "gallery",
      mediaIds: imgs.map((m) => m.id),
      caption: "Visual Showcase",
    });
  } else if (imgs.length > 2) {
    blocks.push({
      id: uid(),
      type: "image",
      mediaIds: [imgs[0]!.id],
      caption: `Hero Visual — ${imgs[0]!.name.replace(/\.[^.]+$/, "")}`,
    });
    for (let i = 1; i < imgs.length; i += 2) {
      const pair = imgs.slice(i, i + 2);
      blocks.push({
        id: uid(),
        type: pair.length > 1 ? "gallery" : "image",
        mediaIds: pair.map((m) => m.id),
        caption: pair.map((m) => m.name.replace(/\.[^.]+$/, "")).join(" · "),
      });
    }
  }

  if (pdfs.length > 0) {
    blocks.push({
      id: uid(),
      type: "quote",
      title: "Attached Documentation",
      text: `${pdfs.length} print/presentation PDF ${pdfs.length === 1 ? "document" : "documents"} included: ${pdfs.map((p) => p.name).join(", ")}`,
    });
  }

  return {
    id,
    itemId: item.id,
    source: item.source,
    title: existing?.title || item.title || "Design Case Study",
    subtitle: existing?.subtitle || `${item.projectGroup} · ${item.designType}`,
    projectGroup: item.projectGroup,
    designType: item.designType,
    theme: existing?.theme ?? "obsidian",
    aspect: existing?.aspect ?? "sheet",
    blocks,
    updatedAt: new Date().toISOString(),
  };
}

export function saveCaseStudy(db: DB, doc: CaseStudyDoc): DB {
  return {
    ...db,
    caseStudies: {
      ...(db.caseStudies ?? {}),
      [doc.id]: { ...doc, updatedAt: new Date().toISOString() },
    },
  };
}
