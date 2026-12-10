export type PortfolioFormat = "L" | "P" | "S" | "F" | "T";

export type BlockKind =
  | "img"
  | "h"
  | "p"
  | "eb"
  | "li"
  | "div"
  | "tag"
  | "stat";

export type BoxStyleMode =
  | ""
  | "plain"
  | "card"
  | "glass"
  | "outline"
  | "solid";

export type NumberStyle = "circle" | "outline" | "plain";

export type BackgroundMode = "solid" | "grad" | "mesh" | "image";

export type TextAlign = "" | "center" | "right";

export type StudioBindKey =
  | "studio"
  | "tagline"
  | "about"
  | "contact"
  | "location"
  | "email"
  | "phone"
  | "web"
  | "social"
  | "clients"
  | "projects"
  | "svc0"
  | "svc1"
  | "svc2"
  | "svc3"
  | "svc4"
  | "svc5";

/** Grid rectangle in grid units: [x, y, width, height] */
export type GridRect = [number, number, number, number];

export interface PortfolioBlock {
  id: string;
  k: BlockKind;
  g: Partial<Record<PortfolioFormat, GridRect>>;
  src?: string | undefined;
  cloudAssetId?: string | undefined;
  t?: string | undefined;
  t2?: string | undefined;
  n?: number | string | undefined;
  bind?: StudioBindKey | undefined;
  lock?: 1 | undefined;
  fit?: boolean | undefined;
  rad?: number | undefined;
  rc?: [number, number, number, number] | undefined;
  zoom?: number | undefined;
  px?: number | undefined;
  py?: number | undefined;
  fx?: boolean | undefined;
  fy?: boolean | undefined;
  op?: number | undefined;
  th?: number | undefined;
  dash?: boolean | undefined;
  col?: string | undefined;
  bg?: string | undefined;
  ff?: string | undefined;
  fs?: number | undefined;
  fw?: number | undefined;
  al?: TextAlign | undefined;
  it?: boolean | undefined;
  un?: boolean | undefined;
  uc?: boolean | undefined;
  ls?: number | undefined;
  lh?: number | undefined;
  cs?: BoxStyleMode | undefined;
  bl?: number | undefined;
  sf?: Partial<Record<PortfolioFormat, number>> | undefined;
}

export interface PortfolioPage {
  id: string;
  blocks: PortfolioBlock[];
  man?: Partial<Record<PortfolioFormat, 1>> | undefined;
  gv?: number | undefined;
}

export interface PortfolioImageAsset {
  id: string;
  src: string;
  label?: string | undefined;
  source?: "upload" | "studio" | undefined;
  cloudAssetId?: string | undefined;
}

export interface StudioInfo {
  studio: string;
  tagline: string;
  about: string;
  services: string;
  location: string;
  email: string;
  phone: string;
  web: string;
  social: string;
  clients: string;
  projects: string;
  doctitle: string;
  author: string;
  subject: string;
  keywords: string;
  footer: 0 | 1;
}

export interface PortfolioStyle {
  bgm: BackgroundMode;
  c0: string;
  c1: string;
  c2: string;
  c3: string;
  fg: string;
  mu: string;
  pad: number;
  gap: number;
  rad: number;
  sw: number;
  sc: string;
  sl: number;
  fc: string;
  fa: number;
  sh: number;
  sa: number;
  shc: string;
  panel: 0 | 1;
  num: NumberStyle;
  bl: number;
  cp: number;
  nc: string;
  ts: number;
  tlh: number;
  hw: number;
  ht: number;
  blur: number;
  fh: string;
  fb: string;
  bgSrc?: string | undefined;
}

export interface StylePresetDefinition {
  id: string;
  name: string;
  style: Partial<PortfolioStyle>;
}

export interface CustomTemplate {
  id: string;
  name: string;
  blocks: PortfolioBlock[];
}

export interface SmartSwitches {
  adapt: 0 | 1;
  fit: 0 | 1;
  place: 0 | 1;
}

export type ZoomSetting = "fit" | "0.5" | "0.75" | "1";

export interface PortfolioProjectSnapshot {
  /** Database-generated UUID for the durable cloud deck record. */
  cloudDocumentId?: string | undefined;
  o: PortfolioFormat;
  st: PortfolioStyle;
  auto: 0 | 1;
  info: StudioInfo;
  sw: SmartSwitches;
  ct: CustomTemplate[];
  cp: Record<string, Omit<PortfolioStyle, "bgSrc">>;
  pk: ["b" | "c", string];
  lib: PortfolioImageAsset[];
  pages: PortfolioPage[];
}

export type SocialExportFormat = "pdf" | "pdf-vector" | "png" | "jpg";
export type SocialExportLayoutMode = "adapt" | "fit" | "fill";
export type ExportPageScope = "all" | "cur";
