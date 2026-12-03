import {
  useEffect,
  useRef,
  useState,
  type HTMLInputTypeAttribute,
  type ReactNode,
} from "react";
import { Upload, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Btn, F, Modal, Sel, SlideDrawer } from "@/components/rv/ui";
import { ConfirmDialog } from "@/components/rv/ConfirmDialog";
import { fileToDataUrl } from "@/lib/store";
import { cn } from "@/lib/utils";

export type FieldOption =
  | string
  | { value: string; label: string; icon?: LucideIcon; dot?: string };

export type Field<T> = {
  k: keyof T & string;
  label: string;
  type?: "text" | "number" | "date" | "textarea" | "select" | "chips" | "image";
  options?: FieldOption[];
  allowCustom?: boolean;
  customPlaceholder?: string;
  wide?: boolean;
  required?: boolean;
  section?: string;
  hint?: string;
  placeholder?: string;
  inputType?: HTMLInputTypeAttribute;
  autoComplete?: string;
};

export function EditModal<T extends { id: string }>({
  item,
  fields,
  title,
  subtitle,
  presentation = "modal",
  side = "right",
  onSave,
  onDelete,
  onClose,
  onFieldChange,
  footerExtra,
  successMessage,
}: {
  item: T | null;
  fields: Field<T>[] | ((v: T) => Field<T>[]);
  title: string;
  subtitle?: string | undefined;
  presentation?: "modal" | "drawer" | undefined;
  side?: "right" | "left" | undefined;
  onSave: (v: T) => void | boolean | Promise<void | boolean>;
  onDelete?: ((v: T) => void | boolean) | undefined;
  onClose: () => void;
  onFieldChange?: (next: T, key: string) => T;
  footerExtra?: (v: T, patch: (p: Partial<T>) => void) => ReactNode;
  successMessage?: string;
}) {
  const [v, setV] = useState<T | null>(item);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const savingRef = useRef(false);
  useEffect(() => {
    setV(item);
    setConfirmDiscard(false);
    setSaving(false);
    setInvalidField(null);
    savingRef.current = false;
  }, [item]);

  if (!item || !v) return null;
  const dirty = JSON.stringify(v) !== JSON.stringify(item);
  const requestClose = () => {
    if (savingRef.current) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  const resolvedFields = typeof fields === "function" ? fields(v) : fields;
  const set = (k: string, x: unknown) => {
    const rawNext = { ...v, [k]: x } as T;
    setV(onFieldChange ? onFieldChange(rawNext, k) : rawNext);
    if (invalidField === k) setInvalidField(null);
  };
  const saveForm = async () => {
    if (savingRef.current) return;
    const missing = resolvedFields.find((field) => {
      if (!field.required) return false;
      const value = (v as Record<string, unknown>)[field.k];
      return value == null || String(value).trim() === "";
    });
    if (missing) {
      setInvalidField(missing.k);
      toast.error(`${missing.label} is required`);
      document.getElementById(`edit-field-${missing.k}`)?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await onSave(v);
      if (result === false) return;
      if (successMessage) toast.success(successMessage);
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to save changes",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const formContent = (
    <form
      aria-busy={saving}
      className="grid grid-cols-2 gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void saveForm();
      }}
    >
      <fieldset disabled={saving} className="contents">
        {resolvedFields.map((f, index) => {
          const val = (v as Record<string, unknown>)[f.k];
          const fieldId = `edit-field-${f.k}`;
          const invalid = invalidField === f.k;
          const hintId = f.hint ? `${fieldId}-hint` : undefined;
          return (
            <div key={f.k} className="contents">
              {f.section &&
              (index === 0 ||
                resolvedFields[index - 1]?.section !== f.section) ? (
                <h3
                  className="col-span-2 mt-2 border-b border-border/70 pb-1 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
                >
                  {f.section}
                </h3>
              ) : null}
              <F
                label={f.required ? `${f.label} *` : f.label}
                className={
                  f.wide || f.type === "textarea" || f.type === "chips"
                    ? "col-span-2"
                    : "col-span-2 sm:col-span-1"
                }
              >
                {f.type === "image" ? (
                  <div className="flex flex-wrap items-center gap-3">
                    {val ? (
                      <img
                        src={String(val)}
                        alt={f.label}
                        className="h-20 w-20 rounded-lg object-cover"
                      />
                    ) : null}
                    <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-secondary px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent active:scale-95">
                      <Upload className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span>{val ? "Replace image" : "Upload image"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              set(f.k, await fileToDataUrl(file, 400));
                            } catch {
                              toast.error("Please choose a valid image.");
                            }
                          }
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {val ? (
                      <Btn
                        type="button"
                        variant="danger"
                        onClick={() => set(f.k, "")}
                      >
                        Remove image
                      </Btn>
                    ) : null}
                  </div>
                ) : f.type === "chips" ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                      {(f.options ?? []).map((opt, optionIndex) => {
                        const o =
                          typeof opt === "string"
                            ? { value: opt, label: opt }
                            : opt;
                        const active = String(val ?? "") === o.value;
                        const Icon = o.icon;
                        return (
                          <button
                            key={o.value}
                            id={optionIndex === 0 ? fieldId : undefined}
                            type="button"
                            aria-label={o.label}
                            aria-pressed={active}
                            aria-invalid={
                              optionIndex === 0 && invalid ? true : undefined
                            }
                            aria-describedby={
                            optionIndex === 0 ? hintId : undefined
                          }
                            onClick={() => set(f.k, o.value)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-all",
                              active
                                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                                : "border-border bg-muted/45 text-muted-foreground hover:border-primary/45 hover:text-foreground",
                            )}
                          >
                            {o.dot && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: active ? "currentColor" : o.dot,
                                }}
                              />
                            )}
                            {Icon && (
                              <Icon
                                className={cn(
                                  "h-3.5 w-3.5 shrink-0",
                                  active
                                    ? "text-primary-foreground"
                                    : "text-primary",
                                )}
                              />
                            )}
                            <span className="truncate">{o.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {f.allowCustom && (
                      <input
                        id={fieldId}
                        aria-label={f.label}
                        aria-describedby={hintId}
                        className="field h-9 text-base sm:h-8 sm:text-xs"
                        placeholder={f.customPlaceholder ?? "Or type custom…"}
                        value={String(val ?? "")}
                        onChange={(e) => set(f.k, e.target.value)}
                      />
                    )}
                  </div>
                ) : f.type === "select" ? (
                  <Sel
                    id={fieldId}
                    ariaLabel={f.label}
                    ariaInvalid={invalid}
                    ariaDescribedBy={hintId}
                    required={f.required}
                    value={String(val ?? "")}
                    onChange={(x) => set(f.k, x)}
                    options={f.options ?? []}
                    placeholder={f.placeholder ?? "—"}
                  />
                ) : f.type === "textarea" ? (
                  <textarea
                    id={fieldId}
                    className={cn(
                      "field min-h-24",
                      invalid && "border-destructive ring-1 ring-destructive",
                    )}
                    placeholder={f.placeholder}
                    aria-invalid={invalid || undefined}
                    aria-describedby={hintId}
                    aria-required={f.required || undefined}
                    value={String(val ?? "")}
                    onChange={(e) => set(f.k, e.target.value)}
                  />
                ) : (
                  <input
                    id={fieldId}
                    className={cn(
                      "field",
                      invalid && "border-destructive ring-1 ring-destructive",
                    )}
                    type={f.inputType ?? f.type ?? "text"}
                    step={f.type === "number" ? "any" : undefined}
                    autoComplete={f.autoComplete}
                    placeholder={f.placeholder}
                    required={f.required}
                    aria-required={f.required || undefined}
                    aria-invalid={invalid || undefined}
                    aria-describedby={hintId}
                    value={String(val ?? "")}
                    onChange={(e) =>
                      set(
                        f.k,
                        f.type === "number"
                          ? e.target.value === "" && f.required
                            ? null
                            : Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )}
                {f.hint ? (
                  <span
                    id={hintId}
                    className="block text-xs leading-relaxed text-muted-foreground"
                  >
                    {f.hint}
                  </span>
                ) : null}
              </F>
            </div>
          );
        })}
        {footerExtra ? (
          <div className="col-span-2">
            {footerExtra(v, (patch) =>
              setV((cur) => (cur ? { ...cur, ...patch } : cur)),
            )}
          </div>
        ) : null}
      </fieldset>
      <div className="col-span-2 mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
        {onDelete ? (
          <Btn
            type="button"
            variant="danger"
            disabled={saving}
            onClick={() => {
              const deleted = onDelete(v);
              if (deleted !== false) onClose();
            }}
          >
            Delete
          </Btn>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Btn type="button" onClick={requestClose} disabled={saving}>
            Cancel
          </Btn>
          <Btn type="submit" variant="gold" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Btn>
        </div>
      </div>
    </form>
  );

  const discardDialog = (
    <ConfirmDialog
      open={confirmDiscard}
      title="Discard unsaved changes?"
      description="Your edits haven't been saved. You can keep editing or discard them."
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      destructive
      onCancel={() => setConfirmDiscard(false)}
      onConfirm={() => {
        setConfirmDiscard(false);
        onClose();
      }}
    />
  );

  if (presentation === "drawer") {
    return (
      <>
        <SlideDrawer
          open
          title={title}
          subtitle={subtitle}
          side={side}
          onClose={requestClose}
        >
          {formContent}
        </SlideDrawer>
        {discardDialog}
      </>
    );
  }

  return (
    <>
      <Modal open title={title} onClose={requestClose}>
        {formContent}
      </Modal>
      {discardDialog}
    </>
  );
}

export function upsert<T extends { id: string }>(list: T[], v: T) {
  return list.some((x) => x.id === v.id)
    ? list.map((x) => (x.id === v.id ? v : x))
    : [...list, v];
}
export function nextCode(prefix: string, codes: string[], start = 1, pad = 2) {
  const n = codes
    .map((c) => Number(c.replace(prefix, "")))
    .filter((x) => !isNaN(x));
  return prefix + String(Math.max(start - 1, ...n) + 1).padStart(pad, "0");
}
