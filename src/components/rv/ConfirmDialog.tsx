import { useEffect, useId, useRef, type ReactNode } from "react";
import { Btn, Portal } from "@/components/rv/ui";
import { useDialogFocus } from "@/hooks/useDialogFocus";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  confirmDisabled = false,
  cancelDisabled = false,
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  cancelDisabled?: boolean;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useDialogFocus(ref, open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      event.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <Portal>
      <div
        className="no-print fixed inset-0 z-[60] flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-4"
        onClick={onCancel}
      >
        <div
          ref={ref}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
          className="w-full rounded-t-2xl border border-border bg-popover p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl outline-none sm:max-w-sm sm:rounded-2xl"
        >
          <h2
            id={titleId}
            className="font-display text-lg font-semibold"
          >
            {title}
          </h2>
          {description ? (
            <p
              id={descriptionId}
              className="mt-1.5 text-sm leading-relaxed text-muted-foreground"
            >
              {description}
            </p>
          ) : null}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Btn
              type="button"
              onClick={onCancel}
              disabled={cancelDisabled}
            >
              {cancelLabel}
            </Btn>
            <Btn
              type="button"
              variant={destructive ? "danger" : "gold"}
              onClick={onConfirm}
              disabled={confirmDisabled}
            >
              {confirmLabel}
            </Btn>
          </div>
        </div>
      </div>
    </Portal>
  );
}
