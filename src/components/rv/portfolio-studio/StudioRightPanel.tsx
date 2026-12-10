import {
  Hash,
  Heading,
  Image as ImageIcon,
  List,
  Maximize2,
  Minus,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Sliders,
  Tag,
  Type,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  BLOCK_BASE_FONT_SIZES,
  FORMAT_NAMES,
  resolveBlockText,
} from "@/lib/portfolio-studio/layout-engine";
import { STUDIO_FONTS, STYLE_PRESETS } from "@/lib/portfolio-studio/templates";
import type {
  BackgroundMode,
  BlockKind,
  BoxStyleMode,
  NumberStyle,
  PortfolioBlock,
  PortfolioFormat,
  PortfolioStyle,
  StudioBindKey,
  StudioInfo,
} from "@/lib/portfolio-studio/types";
import { cn } from "@/lib/utils";

export type RightSidebarTab = "design" | "selected";

const BLOCK_TYPE_LABELS: Record<BlockKind, { label: string; Icon: typeof Type }> =
  {
    img: { label: "Image", Icon: ImageIcon },
    div: { label: "Divider", Icon: Minus },
    h: { label: "Heading", Icon: Heading },
    p: { label: "Text", Icon: Type },
    li: { label: "List item", Icon: List },
    eb: { label: "Label", Icon: Type },
    tag: { label: "Tag", Icon: Tag },
    stat: { label: "Stat", Icon: Hash },
  };

export function StudioRightPanel({
  activeTab,
  onTabChange,
  style,
  format,
  info,
  selectedBlock,
  selectedPageIndex,
  customPresets,
  selectedPresetKey,
  onUpdateStyle,
  onSelectPreset,
  onSelectCustomPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onResetToSelectedPreset,
  onUploadBgImage,
  onUpdateSelectedBlock,
  onResetSelectedBlock,
  onReplaceSelectedImage,
  onDuplicateSelectedBlock,
  onDeleteSelectedBlock,
  onDeselectBlock,
}: {
  activeTab: RightSidebarTab;
  onTabChange: (tab: RightSidebarTab) => void;
  style: PortfolioStyle;
  format: PortfolioFormat;
  info: StudioInfo;
  selectedBlock: PortfolioBlock | null;
  selectedPageIndex: number;
  customPresets: Record<string, Omit<PortfolioStyle, "bgSrc">>;
  selectedPresetKey: ["b" | "c", string];
  onUpdateStyle: (patch: Partial<PortfolioStyle>, rebuildBg?: boolean) => void;
  onSelectPreset: (id: string) => void;
  onSelectCustomPreset: (name: string) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (name: string) => void;
  onResetToSelectedPreset: () => void;
  onUploadBgImage: (file: File) => void;
  onUpdateSelectedBlock: (patch: Partial<PortfolioBlock>) => void;
  onResetSelectedBlock: () => void;
  onReplaceSelectedImage: (blockId: string) => void;
  onDuplicateSelectedBlock?: (blockId: string) => void;
  onDeleteSelectedBlock?: (blockId: string) => void;
  onDeselectBlock: () => void;
}) {
  const [presetName, setPresetName] = useState("");
  const bgFileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col">
      <div
        role="tablist"
        aria-label="Inspector tabs"
        className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/60 p-1"
      >
        {(
          [
            { id: "design", label: "Design", Icon: Sliders },
            { id: "selected", label: "Selected", Icon: MousePointerClick },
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
                "flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors sm:min-h-[34px]",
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

      {activeTab === "design" ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 border-b border-border/70 pb-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent-blue/35 bg-accent-blue/15 text-accent-blue">
              <Sliders className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Design</p>
              <p className="text-[0.72rem] text-muted-foreground">
                Applies to every page
              </p>
            </div>
          </div>

          <InspectorSection title="Presets" defaultOpen>
            <div className="flex flex-wrap gap-1.5">
              {STYLE_PRESETS.map((preset) => {
                const active =
                  selectedPresetKey[0] === "b" &&
                  selectedPresetKey[1] === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectPreset(preset.id)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-[0.72rem] font-medium transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface-2 text-foreground hover:border-foreground/40",
                    )}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>

            {Object.keys(customPresets).length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Object.keys(customPresets).map((name) => {
                  const active =
                    selectedPresetKey[0] === "c" &&
                    selectedPresetKey[1] === name;
                  return (
                    <span
                      key={name}
                      className="inline-flex items-center overflow-hidden rounded-lg border border-border bg-surface-2"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectCustomPreset(name)}
                        className={cn(
                          "px-2 py-1 text-[0.72rem] font-medium",
                          active && "bg-primary text-primary-foreground",
                        )}
                      >
                        {name}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete preset ${name}`}
                        onClick={() => onDeleteCustomPreset(name)}
                        className="border-l border-border px-1.5 py-1 text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Name a new preset"
                aria-label="New preset name"
                className="field min-h-[36px] flex-1 px-2.5 py-1 text-base sm:min-h-[34px] sm:text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = presetName.trim();
                  if (!trimmed) return;
                  onSaveCustomPreset(trimmed);
                  setPresetName("");
                }}
                className="rounded-lg border border-border bg-surface-2 px-3 text-xs font-medium text-foreground hover:border-foreground/40"
              >
                Save
              </button>
            </div>

            <button
              type="button"
              onClick={onResetToSelectedPreset}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset to selected preset</span>
            </button>
          </InspectorSection>

          <InspectorSection title="Typography" defaultOpen={false}>
            <SelectRow
              label="Headings"
              value={style.fh || "Inter"}
              options={STUDIO_FONTS.map((f) => [f, f])}
              onChange={(v) => onUpdateStyle({ fh: v })}
            />
            <SelectRow
              label="Body"
              value={style.fb || "Inter"}
              options={STUDIO_FONTS.map((f) => [f, f])}
              onChange={(v) => onUpdateStyle({ fb: v })}
            />
          </InspectorSection>

          <InspectorSection title="Background" defaultOpen={false}>
            <SelectRow
              label="Type"
              value={style.bgm}
              options={[
                ["solid", "Solid"],
                ["grad", "Gradient"],
                ["mesh", "Mesh"],
                ["image", "Image"],
              ]}
              onChange={(v) =>
                onUpdateStyle({ bgm: v as BackgroundMode }, true)
              }
            />
            <button
              type="button"
              onClick={() => bgFileRef.current?.click()}
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/40"
            >
              Upload background image
            </button>
            <input
              ref={bgFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadBgImage(file);
                e.target.value = "";
              }}
            />
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1">
              <ColorItem
                label="Base"
                value={style.c0}
                onChange={(v) => onUpdateStyle({ c0: v })}
              />
              <ColorItem
                label="Color 1"
                value={style.c1}
                onChange={(v) => onUpdateStyle({ c1: v })}
              />
              <ColorItem
                label="Color 2"
                value={style.c2}
                onChange={(v) => onUpdateStyle({ c2: v })}
              />
              <ColorItem
                label="Color 3"
                value={style.c3}
                onChange={(v) => onUpdateStyle({ c3: v })}
              />
            </div>
            <RangeRow
              label="Image blur"
              min={0}
              max={60}
              step={1}
              value={style.blur}
              onChange={(v) => onUpdateStyle({ blur: v }, true)}
            />
          </InspectorSection>

          <InspectorSection title="Layout" defaultOpen={false}>
            <RangeRow
              label="Page padding"
              min={16}
              max={120}
              step={1}
              value={style.pad}
              onChange={(v) => onUpdateStyle({ pad: v })}
            />
            <RangeRow
              label="Box gap"
              min={0}
              max={40}
              step={1}
              value={style.gap}
              onChange={(v) => onUpdateStyle({ gap: v })}
            />
            <RangeRow
              label="Corner radius"
              min={0}
              max={60}
              step={1}
              value={style.rad}
              onChange={(v) => onUpdateStyle({ rad: v })}
            />
          </InspectorSection>

          <InspectorSection title="Boxes" defaultOpen={false}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <ColorItem
                label="Fill"
                value={style.fc}
                onChange={(v) => onUpdateStyle({ fc: v })}
              />
              <ColorItem
                label="Stroke"
                value={style.sc}
                onChange={(v) => onUpdateStyle({ sc: v })}
              />
              <ColorItem
                label="Shadow"
                value={style.shc || "#000000"}
                onChange={(v) => onUpdateStyle({ shc: v })}
              />
            </div>
            <RangeRow
              label="Stroke width"
              min={0}
              max={8}
              step={0.5}
              value={style.sw}
              onChange={(v) => onUpdateStyle({ sw: v })}
            />
            <RangeRow
              label="Stroke opacity"
              min={0}
              max={1}
              step={0.05}
              value={style.sl}
              onChange={(v) => onUpdateStyle({ sl: v })}
            />
            <RangeRow
              label="Shadow blur"
              min={0}
              max={80}
              step={1}
              value={style.sh}
              onChange={(v) => onUpdateStyle({ sh: v })}
            />
            <RangeRow
              label="Shadow opacity"
              min={0}
              max={0.6}
              step={0.02}
              value={style.sa}
              onChange={(v) => onUpdateStyle({ sa: v })}
            />
            <RangeRow
              label="Fill opacity"
              min={0}
              max={1}
              step={0.05}
              value={style.fa}
              onChange={(v) => onUpdateStyle({ fa: v })}
            />
            <RangeRow
              label="Card padding"
              min={0}
              max={40}
              step={1}
              value={style.cp ?? 14}
              onChange={(v) => onUpdateStyle({ cp: v })}
            />
            <RangeRow
              label="Glass blur"
              min={0}
              max={40}
              step={1}
              value={style.bl ?? 0}
              onChange={(v) => onUpdateStyle({ bl: v })}
            />
          </InspectorSection>

          <InspectorSection title="Text & lists" defaultOpen={false}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <ColorItem
                label="Text"
                value={style.fg}
                onChange={(v) => onUpdateStyle({ fg: v })}
              />
              <ColorItem
                label="Muted"
                value={style.mu}
                onChange={(v) => onUpdateStyle({ mu: v })}
              />
              <ColorItem
                label="Numbers"
                value={style.nc || style.mu}
                onChange={(v) => onUpdateStyle({ nc: v })}
              />
            </div>
            <SelectRow
              label="Numbers"
              value={style.num}
              options={[
                ["circle", "Circle"],
                ["outline", "Outline"],
                ["plain", "Plain 01"],
              ]}
              onChange={(v) => onUpdateStyle({ num: v as NumberStyle })}
            />
            <CheckboxRow
              label="Text cards"
              checked={Boolean(style.panel)}
              onChange={(v) => onUpdateStyle({ panel: v ? 1 : 0 })}
            />
            <RangeRow
              label="Text size %"
              min={60}
              max={150}
              step={5}
              value={style.ts ?? 100}
              onChange={(v) => onUpdateStyle({ ts: v })}
            />
            <RangeRow
              label="Line height"
              min={1}
              max={2}
              step={0.05}
              value={style.tlh ?? 1.45}
              onChange={(v) => onUpdateStyle({ tlh: v })}
            />
            <RangeRow
              label="Heading weight"
              min={400}
              max={700}
              step={100}
              value={style.hw ?? 600}
              onChange={(v) => onUpdateStyle({ hw: v })}
            />
            <RangeRow
              label="Heading track"
              min={-8}
              max={6}
              step={0.5}
              value={style.ht ?? -2}
              onChange={(v) => onUpdateStyle({ ht: v })}
            />
          </InspectorSection>
        </div>
      ) : !selectedBlock ? (
        <p className="rounded-xl border border-border/60 bg-background/40 p-3 text-xs leading-relaxed text-muted-foreground">
          Select a box on the canvas to edit its font, size, color, corner radius, crop, or data binding.
        </p>
      ) : (
        <SelectedBlockInspector
          block={selectedBlock}
          style={style}
          format={format}
          info={info}
          pageIndex={selectedPageIndex}
          onUpdate={onUpdateSelectedBlock}
          onUpdateGlobalRadius={(rad) => onUpdateStyle({ rad })}
          onReset={onResetSelectedBlock}
          onReplaceImage={() => onReplaceSelectedImage(selectedBlock.id)}
          onDuplicate={
            onDuplicateSelectedBlock
              ? () => onDuplicateSelectedBlock(selectedBlock.id)
              : undefined
          }
          onDelete={
            onDeleteSelectedBlock
              ? () => onDeleteSelectedBlock(selectedBlock.id)
              : undefined
          }
          onDeselect={onDeselectBlock}
        />
      )}
    </div>
  );
}

function SelectedBlockInspector({
  block,
  style,
  format,
  info,
  pageIndex,
  onUpdate,
  onUpdateGlobalRadius,
  onReset,
  onReplaceImage,
  onDuplicate,
  onDelete,
  onDeselect,
}: {
  block: PortfolioBlock;
  style: PortfolioStyle;
  format: PortfolioFormat;
  info: StudioInfo;
  pageIndex: number;
  onUpdate: (patch: Partial<PortfolioBlock>) => void;
  onUpdateGlobalRadius: (rad: number) => void;
  onReset: () => void;
  onReplaceImage: () => void;
  onDuplicate?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onDeselect: () => void;
}) {
  const meta = BLOCK_TYPE_LABELS[block.k] ?? { label: "Box", Icon: Type };
  const Icon = meta.Icon;

  const r0 = block.rad ?? style.rad;
  const isLinkedRad = block.rad == null && !block.rc;
  const rc = block.rc ?? [r0, r0, r0, r0];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2.5 border-b border-border/70 pb-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent-blue/35 bg-accent-blue/15 text-accent-blue">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{meta.label}</p>
          <p className="text-[0.72rem] text-muted-foreground">
            Page {pageIndex + 1} · {FORMAT_NAMES[format]}
          </p>
        </div>
        <button
          type="button"
          onClick={onDeselect}
          aria-label="Deselect box"
          className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {(onDuplicate || onDelete) && (
        <div className="grid grid-cols-2 gap-1.5">
          {onDuplicate && (
            <button
              type="button"
              onClick={onDuplicate}
              className="flex min-h-[34px] items-center justify-center rounded-lg border border-border bg-surface-2 px-2 text-xs font-medium text-foreground hover:border-primary/40"
            >
              Duplicate
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="flex min-h-[34px] items-center justify-center rounded-lg border border-border bg-surface-2 px-2 text-xs font-medium text-destructive hover:border-destructive/40"
            >
              Delete block
            </button>
          )}
        </div>
      )}

      {block.k === "img" ? (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-background/70 p-1">
              <button
                type="button"
                onClick={() => onUpdate({ fit: undefined })}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium",
                  !block.fit
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Fill
              </button>
              <button
                type="button"
                onClick={() => onUpdate({ fit: true })}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium",
                  block.fit
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Fit
              </button>
            </div>

            <RangeRow
              label="Zoom"
              min={100}
              max={300}
              step={5}
              value={block.zoom ?? 100}
              onChange={(v) => onUpdate({ zoom: v })}
            />
            <RangeRow
              label="Position X"
              min={0}
              max={100}
              step={1}
              value={block.px ?? 50}
              onChange={(v) => onUpdate({ px: v })}
            />
            <RangeRow
              label="Position Y"
              min={0}
              max={100}
              step={1}
              value={block.py ?? 50}
              onChange={(v) => onUpdate({ py: v })}
            />

            <div className="flex items-center justify-between gap-2 pt-1 text-xs">
              <span className="text-muted-foreground">Flip</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onUpdate({ fx: !block.fx || undefined })}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[0.7rem] font-medium",
                    block.fx
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-2 text-foreground",
                  )}
                >
                  Horizontal
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ fy: !block.fy || undefined })}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[0.7rem] font-medium",
                    block.fy
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-2 text-foreground",
                  )}
                >
                  Vertical
                </button>
              </div>
            </div>

            <RangeRow
              label="Opacity"
              min={10}
              max={100}
              step={5}
              value={block.op ?? 100}
              onChange={(v) => onUpdate({ op: v })}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
            <CheckboxRow
              label="Same as all images"
              checked={isLinkedRad}
              onChange={(checked) => {
                if (checked) {
                  onUpdate({ rad: undefined, rc: undefined });
                } else {
                  onUpdate({ rad: style.rad });
                }
              }}
            />
            <RangeRow
              label="Corner radius"
              min={0}
              max={80}
              step={1}
              value={isLinkedRad ? style.rad : r0}
              onChange={(v) => {
                if (isLinkedRad) {
                  onUpdateGlobalRadius(v);
                } else if (block.rc) {
                  onUpdate({ rad: v, rc: [v, v, v, v] });
                } else {
                  onUpdate({ rad: v });
                }
              }}
            />

            {!isLinkedRad && (
              <>
                <CheckboxRow
                  label="Each corner separately"
                  checked={Boolean(block.rc)}
                  onChange={(checked) =>
                    onUpdate({
                      rc: checked ? [r0, r0, r0, r0] : undefined,
                    })
                  }
                />
                {block.rc && (
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {(["Top L", "Top R", "Bot R", "Bot L"] as const).map(
                      (lbl, idx) => (
                        <label key={lbl} className="space-y-1 text-[0.65rem]">
                          <span className="block text-muted-foreground">
                            {lbl}
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={120}
                            value={rc[idx] ?? 0}
                            onChange={(e) => {
                              const next: [number, number, number, number] = [
                                ...rc,
                              ] as [number, number, number, number];
                              next[idx] = Number(e.target.value) || 0;
                              onUpdate({ rc: next });
                            }}
                            className="field min-h-[30px] px-1.5 py-1 text-center text-base sm:text-xs"
                          />
                        </label>
                      ),
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onReplaceImage}
            className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-2 px-3 text-xs font-medium text-foreground hover:border-foreground/40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Replace image</span>
          </button>
          <button
            type="button"
            onClick={onReset}
            className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-background/60 px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset image</span>
          </button>
        </div>
      ) : block.k === "div" ? (
        <div className="space-y-2.5 rounded-xl border border-border/70 bg-background/40 p-3">
          <RangeRow
            label="Thickness"
            min={1}
            max={12}
            step={1}
            value={block.th || 2}
            onChange={(v) => onUpdate({ th: v })}
          />
          <ColorRow
            label="Color"
            value={block.col || style.mu}
            onChange={(v) => onUpdate({ col: v })}
          />
          <CheckboxRow
            label="Dashed"
            checked={Boolean(block.dash)}
            onChange={(v) => onUpdate({ dash: v || undefined })}
          />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
            <span className="block text-xs text-muted-foreground">Box style</span>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["", "Auto"],
                  ["plain", "Plain"],
                  ["card", "Card"],
                  ["glass", "Frosted"],
                  ["outline", "Outline"],
                  ["solid", "Solid"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode || "auto"}
                  type="button"
                  onClick={() =>
                    onUpdate({ cs: (mode || undefined) as BoxStyleMode | undefined })
                  }
                  className={cn(
                    "rounded-lg border py-1.5 text-[0.7rem] font-medium transition-colors",
                    (block.cs || "") === mode
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-2 text-foreground hover:border-foreground/40",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <RangeRow
              label="Glass blur"
              min={0}
              max={40}
              step={1}
              value={block.bl ?? (style.bl > 0 ? style.bl : 16)}
              onChange={(v) => onUpdate({ bl: v })}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
            <SelectRow
              label="Font"
              value={block.ff || ""}
              options={[
                ["", "Default"],
                ...STUDIO_FONTS.map((f) => [f, f] as [string, string]),
              ]}
              onChange={(v) => onUpdate({ ff: v || undefined })}
            />
            <RangeRow
              label="Size"
              min={10}
              max={220}
              step={1}
              value={block.fs || BLOCK_BASE_FONT_SIZES[block.k] || 21}
              onChange={(v) => onUpdate({ fs: v })}
            />
            <SelectRow
              label="Weight"
              value={String(block.fw || "")}
              options={[
                ["", "Auto"],
                ["400", "Regular"],
                ["500", "Medium"],
                ["600", "Semibold"],
                ["700", "Bold"],
              ]}
              onChange={(v) =>
                onUpdate({ fw: v ? Number(v) : undefined })
              }
            />
            <SelectRow
              label="Align"
              value={block.al || ""}
              options={[
                ["", "Left"],
                ["center", "Center"],
                ["right", "Right"],
              ]}
              onChange={(v) =>
                onUpdate({
                  al: (v || undefined) as PortfolioBlock["al"],
                })
              }
            />
            <ColorRow
              label="Color"
              value={block.col || style.fg}
              onChange={(v) => onUpdate({ col: v })}
            />
            <ColorRow
              label="Box fill"
              value={block.bg || "#000000"}
              onChange={(v) => onUpdate({ bg: v })}
            />
            <CheckboxRow
              label="Italic"
              checked={Boolean(block.it)}
              onChange={(v) => onUpdate({ it: v || undefined })}
            />
            <CheckboxRow
              label="Underline"
              checked={Boolean(block.un)}
              onChange={(v) => onUpdate({ un: v || undefined })}
            />
            <CheckboxRow
              label="UPPERCASE"
              checked={Boolean(block.uc)}
              onChange={(v) => onUpdate({ uc: v || undefined })}
            />
            <RangeRow
              label="Letter space"
              min={-2}
              max={20}
              step={0.5}
              value={block.ls ?? 0}
              onChange={(v) => onUpdate({ ls: v })}
            />
            <RangeRow
              label="Line height"
              min={0.8}
              max={2.4}
              step={0.05}
              value={block.lh ?? 1.3}
              onChange={(v) => onUpdate({ lh: v })}
            />
            <SelectRow
              label="Linked to"
              value={block.bind || ""}
              options={[
                ["", "Custom text"],
                ["studio", "Studio name"],
                ["tagline", "Tagline"],
                ["about", "About"],
                ["contact", "Contact"],
                ["location", "Location"],
                ["clients", "Clients"],
                ["projects", "Projects"],
                ...[0, 1, 2, 3, 4, 5].map(
                  (i) => [`svc${i}`, `Service ${i + 1}`] as [string, string],
                ),
              ]}
              onChange={(v) => {
                if (!v && block.bind) {
                  onUpdate({
                    t: resolveBlockText(block, info),
                    bind: undefined,
                  });
                } else {
                  onUpdate({
                    bind: (v || undefined) as StudioBindKey | undefined,
                  });
                }
              }}
            />
          </div>

          <button
            type="button"
            onClick={onReset}
            className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-2 px-3 text-xs font-medium text-foreground hover:border-foreground/40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset text style</span>
          </button>
        </div>
      )}
    </div>
  );
}

function InspectorSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className="rounded-xl border border-border/70 bg-background/40 px-3 py-2.5"
    >
      <summary className="cursor-pointer text-[0.72rem] font-semibold text-muted-foreground">
        {title}
      </summary>
      <div className="mt-2.5 space-y-2">{children}</div>
    </details>
  );
}

function RangeRow({
  label,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)_52px] items-center gap-2 text-xs">
      <span className="truncate text-muted-foreground">{label}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-foreground"
      />
      <input
        type="number"
        aria-label={`${label} numeric value`}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="field min-h-[28px] px-1.5 py-0.5 text-right text-base sm:text-xs"
      />
    </div>
  );
}

function SelectRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field max-w-[60%] min-h-[36px] px-2.5 py-1 text-base sm:min-h-[32px] sm:text-xs"
      >
        {options.map(([val, text]) => (
          <option key={val || "__empty"} value={val}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="color"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-9 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
      />
    </div>
  );
}

function ColorItem({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-[0.72rem] text-muted-foreground">
      <span>{label}</span>
      <input
        type="color"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent p-0.5"
      />
    </label>
  );
}

function CheckboxRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-foreground"
      />
    </label>
  );
}
