import { toast } from "sonner";

export const UNDO_DURATION_MS = 6000;

export function showUndoToast(
  message: string,
  onUndo: () => void,
  options?: {
    variant?: "default" | "success";
    description?: string;
    undoLabel?: string;
  },
) {
  let undone = false;
  const payload = {
    duration: UNDO_DURATION_MS,
    ...(options?.description ? { description: options.description } : {}),
    action: {
      label: options?.undoLabel ?? "Undo",
      onClick: () => {
        if (undone) return;
        undone = true;
        onUndo();
      },
    },
  };
  if (options?.variant === "success") {
    toast.success(message, payload);
  } else {
    toast(message, payload);
  }
}
