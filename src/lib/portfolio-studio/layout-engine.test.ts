import { describe, expect, it } from "vitest";
import {
  buildPageBackgroundStyle,
  ensurePageFormatCoords,
  findFreeSpot,
  getStudioBindValue,
  hexToRgba,
  packFillPageImages,
  rectsOverlap,
  reflowPageFromPortrait,
  setStudioBindValue,
} from "./layout-engine";
import { DEFAULT_STUDIO_STYLE, TEMPLATE_BY_ID } from "./templates";
import type { PortfolioPage, StudioInfo } from "./types";

const SAMPLE_INFO: StudioInfo = {
  studio: "RothVan Design",
  tagline: "Brand & Visual Studio",
  about: "Independent studio crafting brand systems and packaging.",
  services: "Brand Identity\nPackaging\nWeb UI",
  location: "Phnom Penh",
  email: "hello@rothvan.test",
  phone: "+855 12 345 678",
  web: "rothvan.framer.ai",
  social: "@rothvandesign",
  clients: "36+",
  projects: "93+",
  doctitle: "Portfolio 2026",
  author: "Roth",
  subject: "Design",
  keywords: "branding",
  footer: 1,
};

describe("Portfolio Studio layout engine", () => {
  it("detects overlapping and adjacent grid rectangles accurately", () => {
    expect(rectsOverlap([0, 0, 4, 4], [2, 2, 4, 4])).toBe(true);
    expect(rectsOverlap([0, 0, 4, 4], [4, 0, 4, 4])).toBe(false);
    expect(rectsOverlap([0, 0, 4, 4], [0, 4, 4, 4])).toBe(false);
  });

  it("finds free non-overlapping slots on the grid", () => {
    const page: PortfolioPage = {
      id: "p1",
      blocks: [
        { id: "b1", k: "h", g: { L: [0, 0, 24, 3], P: [0, 0, 12, 3] } },
      ],
    };
    const spot = findFreeSpot(page, "L", 8, 4);
    expect(spot).toEqual([0, 3, 8, 4]);
    expect(rectsOverlap(spot, page.blocks[0]!.g.L!)).toBe(false);
  });

  it("expands unlocked image blocks into adjacent gaps without colliding", () => {
    const page: PortfolioPage = {
      id: "p2",
      blocks: [
        { id: "img1", k: "img", g: { L: [0, 0, 10, 6] } },
        { id: "txt1", k: "p", g: { L: [14, 0, 10, 12] } },
      ],
    };
    const filled = packFillPageImages(page, "L");
    const rect = filled.blocks[0]!.g.L!;
    expect(rect).toEqual([0, 0, 14, 12]);
    expect(rectsOverlap(rect, filled.blocks[1]!.g.L!)).toBe(false);
  });

  it("respects locked image blocks during gap auto-fill", () => {
    const page: PortfolioPage = {
      id: "p3",
      blocks: [
        { id: "img1", k: "img", lock: 1, g: { L: [0, 0, 6, 6] } },
      ],
    };
    const locked = packFillPageImages(page, "L");
    expect(locked.blocks[0]!.g.L).toEqual([0, 0, 6, 6]);

    const forced = packFillPageImages(page, "L", new Set(), true);
    expect(forced.blocks[0]!.g.L).toEqual([0, 0, 24, 12]);
  });

  it("reflows Portrait coordinates cleanly into Square, 4:5, and Story formats", () => {
    const splitTpl = TEMPLATE_BY_ID.get("split")!;
    const page: PortfolioPage = {
      id: "p4",
      blocks: splitTpl.build(),
    };
    for (const fmt of ["S", "F", "T"] as const) {
      const reflowed = reflowPageFromPortrait(
        page,
        fmt,
        DEFAULT_STUDIO_STYLE,
        SAMPLE_INFO,
      );
      reflowed.blocks.forEach((b) => {
        const g = b.g[fmt];
        expect(g).toBeDefined();
        expect(g![2]).toBeGreaterThan(0);
        expect(g![3]).toBeGreaterThan(0);
      });
    }

    const ensured = ensurePageFormatCoords(
      page,
      "S",
      DEFAULT_STUDIO_STYLE,
      SAMPLE_INFO,
      true,
    );
    expect(ensured.gv).toBe(2);
    expect(ensured.blocks.every((b) => Boolean(b.g.S))).toBe(true);
  });

  it("resolves and updates bound Studio fields cleanly", () => {
    expect(getStudioBindValue(SAMPLE_INFO, "svc1")).toBe("Packaging");
    expect(getStudioBindValue(SAMPLE_INFO, "contact")).toContain("Phnom Penh");

    const { nextInfo, updated } = setStudioBindValue(
      SAMPLE_INFO,
      "svc1",
      "Spatial & Packaging",
    );
    expect(updated).toBe(true);
    expect(getStudioBindValue(nextInfo, "svc1")).toBe("Spatial & Packaging");

    const contactEdit = setStudioBindValue(SAMPLE_INFO, "contact", "New text");
    expect(contactEdit.updated).toBe(false);
  });

  it("formats hex rgba and background styles without oklch", () => {
    expect(hexToRgba("#0099ff", 0.5)).toBe("rgba(0,153,255,0.5)");
    const mesh = buildPageBackgroundStyle(DEFAULT_STUDIO_STYLE, null);
    expect(mesh["backgroundColor"]).toBe(DEFAULT_STUDIO_STYLE.c0);
    expect(mesh["backgroundImage"]).toContain("radial-gradient");
  });
});
