import { useMemo, useState } from "react";
import {
  Check,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Btn, F, Modal, Sel } from "@/components/rv/ui";
import {
  getBundledCambodiaHolidays,
  getBundledKhHolidaysJson,
  getCambodiaHolidays,
  parseCustomHolidayImportJson,
  type CalendarSpecialDay,
  type HolidayKind,
} from "@/lib/kh-holidays";
import type { HolidayOverrideEntry, HolidayOverrides } from "@/lib/schemas";
import { setDB, uid, type DB } from "@/lib/store";
import { showUndoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";

interface HolidayEditorModalProps {
  open: boolean;
  onClose: () => void;
  year: number;
  db: DB;
}

export function HolidayEditorModal({
  open,
  onClose,
  year,
  db,
}: HolidayEditorModalProps) {
  const overrides: HolidayOverrides = useMemo(
    () =>
      db.settings.holidayOverrides ?? {
        hiddenIds: [],
        custom: [],
      },
    [db.settings.holidayOverrides],
  );

  const [editing, setEditing] = useState<HolidayOverrideEntry | null>(null);
  const [showHidden, setShowHidden] = useState(true);

  const bundledYearDays = useMemo(
    () => getBundledCambodiaHolidays(year),
    [year],
  );
  const mergedYearDays = useMemo(
    () => getCambodiaHolidays(year, overrides),
    [year, overrides],
  );

  const hiddenSet = useMemo(
    () => new Set(overrides.hiddenIds),
    [overrides.hiddenIds],
  );

  const customOnlyDays = useMemo(
    () =>
      mergedYearDays.filter(
        (d) => d.isCustom && !bundledYearDays.some((b) => b.id === d.id),
      ),
    [mergedYearDays, bundledYearDays],
  );

  const displayList = useMemo(() => {
    const mergedMap = new Map<string, CalendarSpecialDay>();
    for (const b of bundledYearDays) mergedMap.set(b.id, b);
    for (const m of mergedYearDays) mergedMap.set(m.id, m);
    const list = Array.from(mergedMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return showHidden ? list : list.filter((d) => !hiddenSet.has(d.id));
  }, [bundledYearDays, mergedYearDays, showHidden, hiddenSet]);

  const updateOverrides = (
    next: HolidayOverrides,
    undoLabel?: string,
    prevOverrides: HolidayOverrides = overrides,
  ) => {
    setDB((d) => ({
      ...d,
      settings: {
        ...d.settings,
        holidayOverrides: next,
      },
    }));
    if (undoLabel) {
      showUndoToast(undoLabel, () =>
        setDB((d) => ({
          ...d,
          settings: {
            ...d.settings,
            holidayOverrides: prevOverrides,
          },
        })),
      );
    }
  };

  const toggleHidden = (id: string, title: string) => {
    const isHidden = hiddenSet.has(id);
    const nextHidden = isHidden
      ? overrides.hiddenIds.filter((x) => x !== id)
      : [...overrides.hiddenIds, id];
    updateOverrides(
      { ...overrides, hiddenIds: nextHidden },
      isHidden ? `Restored "${title}".` : `Hid "${title}" from calendar.`,
    );
  };

  const saveEdit = () => {
    if (
      !editing ||
      !editing.title.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(editing.date)
    ) {
      toast.error("Enter a valid date and holiday title.");
      return;
    }
    const cleanEntry: HolidayOverrideEntry = {
      ...editing,
      title: editing.title.trim(),
      ...(editing.khTitle?.trim() ? { khTitle: editing.khTitle.trim() } : {}),
      ...(editing.detail?.trim() ? { detail: editing.detail.trim() } : {}),
    };
    const nextCustom = [
      ...overrides.custom.filter((c) => c.id !== cleanEntry.id),
      cleanEntry,
    ];
    updateOverrides(
      {
        hiddenIds: overrides.hiddenIds.filter((id) => id !== cleanEntry.id),
        custom: nextCustom,
      },
      `Saved holiday "${cleanEntry.title}".`,
    );
    setEditing(null);
  };

  const deleteCustomEntry = (id: string, title: string) => {
    updateOverrides(
      {
        hiddenIds: overrides.hiddenIds.filter((x) => x !== id),
        custom: overrides.custom.filter((c) => c.id !== id),
      },
      `Removed custom override "${title}".`,
    );
    if (editing?.id === id) setEditing(null);
  };

  const handleDownloadJson = () => {
    const payload = {
      bundled: getBundledKhHolidaysJson(),
      overrides,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rothvan-kh-holidays-${year}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast.success("Exported Cambodia Holidays JSON.");
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCustomHolidayImportJson(text);
      const merged: HolidayOverrides = {
        hiddenIds: Array.from(
          new Set([...overrides.hiddenIds, ...parsed.hiddenIds]),
        ),
        custom: [
          ...overrides.custom.filter(
            (existing) => !parsed.custom.some((inc) => inc.id === existing.id),
          ),
          ...parsed.custom,
        ],
      };
      updateOverrides(
        merged,
        `Imported ${parsed.custom.length} holiday customization(s).`,
      );
      toast.success(`Imported ${parsed.custom.length} custom holiday rule(s).`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not import holiday JSON.",
      );
    }
  };

  const handleResetAll = () => {
    if (overrides.hiddenIds.length === 0 && overrides.custom.length === 0) {
      toast.info("Already using default bundled Cambodia holidays.");
      return;
    }
    updateOverrides(
      { hiddenIds: [], custom: [] },
      "Reset Cambodia holidays to bundled defaults.",
    );
    setEditing(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Cambodia Holidays · ${year}`}
      wide
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted-foreground">
            Bundled official holidays with editable dates, Khmer titles &amp;
            custom days.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Btn
              type="button"
              onClick={() =>
                setEditing({
                  id: `kh-custom-${uid()}`,
                  date: `${year}-01-01`,
                  title: "",
                  khTitle: "",
                  detail: "",
                  kind: "kh-public",
                  repeatYearly: false,
                })
              }
              className="min-h-[38px] px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-primary" />
              Add Holiday
            </Btn>
            <Btn
              type="button"
              onClick={handleDownloadJson}
              className="min-h-[38px] px-2.5 text-xs"
              title="Download bundled + custom holiday JSON"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </Btn>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent">
              <Upload className="h-3.5 w-3.5 text-primary" />
              <span>Import</span>
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportJson(f);
                  e.target.value = "";
                }}
              />
            </label>
            <Btn
              type="button"
              onClick={handleResetAll}
              className="min-h-[38px] px-2.5 text-xs"
              title="Reset to bundled Cambodia holiday defaults"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Btn>
          </div>
        </div>

        {editing && (
          <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/8 p-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <F label="English Title">
                <input
                  className="field"
                  placeholder="e.g. Studio Closing Day"
                  value={editing.title}
                  onChange={(e) =>
                    setEditing({ ...editing, title: e.target.value })
                  }
                />
              </F>
              <F label="Khmer Title (optional)">
                <input
                  className="field"
                  placeholder="e.g. ថ្ងៃឈប់សម្រាកស្ទូឌីយោ"
                  value={editing.khTitle ?? ""}
                  onChange={(e) =>
                    setEditing({ ...editing, khTitle: e.target.value })
                  }
                />
              </F>
              <F label="Date">
                <input
                  type="date"
                  className="field font-num"
                  value={editing.date}
                  onChange={(e) =>
                    setEditing({ ...editing, date: e.target.value })
                  }
                />
              </F>
              <F label="Category">
                <Sel
                  value={editing.kind}
                  onChange={(v) =>
                    setEditing({ ...editing, kind: v as HolidayKind })
                  }
                  options={[
                    { value: "kh-public", label: "Cambodia Holiday" },
                    { value: "sel", label: "ថ្ងៃសីល / Offering" },
                    { value: "popular", label: "Popular / Studio Day" },
                  ]}
                />
              </F>
            </div>
            <F label="Detail / Note (optional)">
              <input
                className="field"
                placeholder="Note for schedule & .ics calendar feed"
                value={editing.detail ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, detail: e.target.value })
                }
              />
            </F>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editing.repeatYearly)}
                  onChange={(e) =>
                    setEditing({ ...editing, repeatYearly: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
                <span>Repeat every year</span>
              </label>
              <div className="flex items-center gap-2">
                <Btn type="button" onClick={() => setEditing(null)}>
                  Cancel
                </Btn>
                <Btn type="button" variant="gold" onClick={saveEdit}>
                  <Check className="h-3.5 w-3.5" />
                  Save Holiday
                </Btn>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between text-[0.7rem] text-muted-foreground">
          <span>
            Showing {displayList.length} holidays · {overrides.hiddenIds.length}{" "}
            hidden · {customOnlyDays.length} custom
          </span>
          <button
            type="button"
            onClick={() => setShowHidden((v) => !v)}
            className="font-semibold text-primary hover:underline"
          >
            {showHidden ? "Hide hidden rows" : "Show hidden rows"}
          </button>
        </div>

        <div className="max-h-[45vh] divide-y divide-border/70 overflow-y-auto rounded-xl border border-border bg-muted/20">
          {displayList.map((day) => {
            const isHidden = hiddenSet.has(day.id);
            const isEditedBundled = overrides.custom.some(
              (c) => c.id === day.id,
            );
            const rawId = day.id.includes(":") ? day.id.split(":")[0]! : day.id;
            const customSource = overrides.custom.find(
              (c) => c.id === day.id || c.id === rawId,
            );

            return (
              <div
                key={day.id}
                className={cn(
                  "flex min-h-[44px] items-center justify-between gap-2 px-3 py-2",
                  isHidden && "opacity-50",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-num font-semibold text-primary">
                      {day.date}
                    </span>
                    <span className="truncate font-semibold text-foreground">
                      {day.title}
                    </span>
                    {day.isCustom && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[0.62rem] font-semibold text-primary">
                        {isEditedBundled ? "Edited" : "Custom"}
                      </span>
                    )}
                  </div>
                  {day.khTitle && (
                    <p className="truncate text-[0.7rem] text-muted-foreground">
                      {day.khTitle}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Edit ${day.title}`}
                    onClick={() =>
                      setEditing(
                        customSource ?? {
                          id: day.id,
                          date: day.date,
                          title: day.title,
                          khTitle: day.khTitle ?? "",
                          detail: day.detail ?? "",
                          kind: day.kind,
                          repeatYearly: false,
                        },
                      )
                    }
                    className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {customSource && (
                    <button
                      type="button"
                      aria-label={`Delete override for ${day.title}`}
                      onClick={() =>
                        deleteCustomEntry(customSource.id, day.title)
                      }
                      className="grid h-9 w-9 place-items-center rounded-lg text-destructive hover:bg-destructive/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={
                      isHidden ? `Show ${day.title}` : `Hide ${day.title}`
                    }
                    onClick={() => toggleHidden(day.id, day.title)}
                    className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {isHidden ? (
                      <Eye className="h-3.5 w-3.5 text-primary" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
