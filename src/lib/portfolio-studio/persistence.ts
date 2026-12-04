import type { DB, DesignMedia } from "@/lib/domain/types";
import { loadMediaBlob } from "@/lib/media-store";
import {
  buildDefaultStudioInfoFromDB,
  uid6,
} from "./layout-engine";
import {
  BASE_STYLE,
  DEFAULT_STUDIO_STYLE,
  PAGE_TEMPLATES,
  TEMPLATE_BY_ID,
} from "./templates";
import type {
  PortfolioImageAsset,
  PortfolioPage,
  PortfolioProjectSnapshot,
  PortfolioStyle,
} from "./types";

const IDB_NAME = "pfstudio";
const IDB_STORE = "s";
const IDB_KEY = "p";

function openStudioDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadPortfolioStudioState(): Promise<Partial<PortfolioProjectSnapshot> | null> {
  const db = await openStudioDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(res && typeof res === "object" ? (res as Partial<PortfolioProjectSnapshot>) : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function savePortfolioStudioState(
  snapshot: PortfolioProjectSnapshot,
): Promise<boolean> {
  const db = await openStudioDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(snapshot, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export function createInitialPages(): PortfolioPage[] {
  const guide = TEMPLATE_BY_ID.get("guide") ?? PAGE_TEMPLATES[0]!;
  const mood = TEMPLATE_BY_ID.get("mood") ?? PAGE_TEMPLATES[1]!;
  return [
    { id: uid6(), blocks: guide.build() },
    { id: uid6(), blocks: mood.build() },
  ];
}

export function hydrateProjectSnapshot(
  raw: Partial<PortfolioProjectSnapshot> | null,
  db: DB,
): PortfolioProjectSnapshot {
  const defaultInfo = buildDefaultStudioInfoFromDB(db);
  const pages =
    Array.isArray(raw?.pages) && raw.pages.length > 0
      ? raw.pages.map((p) => ({
          ...p,
          id: p.id || uid6(),
          blocks: Array.isArray(p.blocks) ? p.blocks : [],
        }))
      : createInitialPages();

  return {
    o: raw?.o && ["L", "P", "S", "F", "T"].includes(raw.o) ? raw.o : "L",
    st: raw?.st ? { ...BASE_STYLE, ...raw.st } : { ...DEFAULT_STUDIO_STYLE },
    auto: raw?.auto === 0 ? 0 : 1,
    info: raw?.info ? { ...defaultInfo, ...raw.info } : defaultInfo,
    sw: {
      adapt: raw?.sw?.adapt === 0 ? 0 : 1,
      fit: raw?.sw?.fit === 0 ? 0 : 1,
      place: raw?.sw?.place === 0 ? 0 : 1,
    },
    ct: Array.isArray(raw?.ct) ? raw.ct : [],
    cp: raw?.cp && typeof raw.cp === "object" ? raw.cp : {},
    pk:
      Array.isArray(raw?.pk) && raw.pk.length === 2
        ? (raw.pk as ["b" | "c", string])
        : ["b", "forest"],
    lib: Array.isArray(raw?.lib) ? raw.lib : [],
    pages,
  };
}

export function readImageFileAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (!result) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 2200 / Math.max(img.width, img.height, 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(
          canvas.toDataURL(
            file.type === "image/png" ? "image/png" : "image/jpeg",
            0.88,
          ),
        );
      };
      img.onerror = () => resolve(null);
      img.src = result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export async function renderBlurredBackgroundDataUrl(
  st: Pick<PortfolioStyle, "bgm" | "bgSrc" | "blur">,
): Promise<string | null> {
  if (st.bgm !== "image" || !st.bgSrc || typeof document === "undefined") {
    return null;
  }
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = st.bgSrc!;
  });
  if (!img) return null;

  const W = 1400;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = W;
  const outCtx = out.getContext("2d");
  if (!outCtx) return null;

  const scale = Math.max(W / img.width, W / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const factor = 1 + (st.blur ?? 0) / 3;

  const tmp = document.createElement("canvas");
  tmp.width = tmp.height = Math.max(8, Math.round(W / factor));
  const tmpCtx = tmp.getContext("2d");
  if (!tmpCtx) return null;
  tmpCtx.drawImage(
    img,
    (tmp.width - w / factor) / 2,
    (tmp.height - h / factor) / 2,
    w / factor,
    h / factor,
  );
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(tmp, 0, 0, W, W);
  return out.toDataURL("image/jpeg", 0.85);
}

/**
 * Collect image artworks from RothVan Projects & Work Tasks (resolving full blobs from IndexedDB)
 * so users can drop existing studio work straight onto Portfolio Studio pages.
 */
export async function collectStudioDesignMedia(
  db: DB,
): Promise<PortfolioImageAsset[]> {
  const candidates: Array<{ media: DesignMedia; label: string }> = [];
  for (const project of db.projects) {
    for (const m of project.media ?? []) {
      if (m.kind === "image") {
        candidates.push({ media: m, label: `${project.name} · ${m.name}` });
      }
    }
  }
  for (const task of db.workTasks ?? []) {
    for (const m of task.media ?? []) {
      if (m.kind === "image") {
        candidates.push({ media: m, label: `${task.title} · ${m.name}` });
      }
    }
  }

  const assets: PortfolioImageAsset[] = [];
  for (const { media, label } of candidates) {
    const full = (await loadMediaBlob(media.id)) || media.dataUrl;
    if (full) {
      assets.push({
        id: `rv-${media.id}`,
        src: full,
        label,
        source: "studio",
        ...(media.cloudAssetId ? { cloudAssetId: media.cloudAssetId } : {}),
      });
    }
  }
  return assets;
}

export function parsePortfolioProjectJson(
  text: string,
): Partial<PortfolioProjectSnapshot> | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray((parsed as { pages?: unknown }).pages)
    ) {
      return null;
    }
    return parsed as Partial<PortfolioProjectSnapshot>;
  } catch {
    return null;
  }
}
