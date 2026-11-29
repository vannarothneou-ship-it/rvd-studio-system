import { useMemo, useState } from "react";
import { Check, Eye, EyeOff, Layers, Search, X } from "lucide-react";
import { Modal } from "@/components/rv/ui";
import { PILLARS, money, type Service } from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

/**
 * Reusable Service Picker with Pillar filter, instant search, and Rate Eye-Toggle
 * synced with global privacyHidden state. Keeps mobile targets >= 44px & inputs >= 16px.
 */
export function ServicePicker({
  services,
  selectedId,
  onSelect,
  triggerLabel = "+ From services",
  title = "Pick a studio service",
  compact = false,
  className,
}: {
  services: Service[];
  selectedId?: string | undefined;
  onSelect: (service: Service) => void;
  triggerLabel?: string | undefined;
  title?: string | undefined;
  compact?: boolean | undefined;
  className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pillar, setPillar] = useState<string>("All");
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);

  const selected = useMemo(
    () => services.find((s) => s.id === selectedId),
    [services, selectedId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((s) => {
      if (pillar !== "All" && s.pillar !== pillar) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.scope.toLowerCase().includes(q) ||
        (s.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [services, pillar, query]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "ios-tap inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border bg-secondary px-3 text-left text-sm font-medium text-foreground transition-colors hover:border-primary/45 hover:bg-accent sm:min-h-[38px]",
          compact && "px-2.5 text-xs",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate">
            {selected ? `${selected.code} · ${selected.name}` : triggerLabel}
          </span>
        </span>
        {selected && (
          <span className="font-num shrink-0 text-xs font-semibold text-primary">
            {privacyHidden ? "••••" : money(selected.rate)}
          </span>
        )}
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search service, code, deliverable…"
                className="field pl-9 pr-8 text-base sm:text-sm"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={togglePrivacyHidden}
              aria-label={
                privacyHidden ? "Show service rates" : "Hide service rates"
              }
              title={privacyHidden ? "Show rates" : "Hide rates"}
              className="ios-tap inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-foreground hover:border-primary/45 sm:h-10"
            >
              {privacyHidden ? (
                <Eye className="h-4 w-4 text-primary" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
              <span>{privacyHidden ? "Show" : "Hide"}</span>
            </button>
          </div>

          <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
            {["All", ...PILLARS].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPillar(p)}
                className={cn(
                  "min-h-[44px] shrink-0 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-[32px]",
                  pillar === p
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                )}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="max-h-[54vh] space-y-2 overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No services match "{query}".
              </p>
            ) : (
              filtered.map((s) => {
                const isSelected = s.id === selectedId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onSelect(s);
                      setOpen(false);
                    }}
                    className={cn(
                      "ios-card-tap flex w-full items-start justify-between gap-3 rounded-2xl border p-3 text-left transition-colors",
                      isSelected
                        ? "border-primary bg-primary/10"
                        : "border-border bg-secondary/45 hover:border-primary/45 hover:bg-secondary",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-num text-[0.68rem] font-semibold text-primary">
                          {s.code}
                        </span>
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[0.66rem] text-muted-foreground">
                          {s.pillar}
                        </span>
                        {s.timeline && (
                          <span className="text-[0.66rem] text-muted-foreground">
                            · {s.timeline}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm font-semibold text-foreground">
                        {s.name}
                      </p>
                      {s.scope && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {s.scope}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-num text-sm font-bold text-foreground">
                        {privacyHidden ? "••••" : money(s.rate)}
                      </span>
                      <span className="text-[0.66rem] text-muted-foreground">
                        / {s.unit}
                      </span>
                      {isSelected && <Check className="h-4 w-4 text-primary" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
