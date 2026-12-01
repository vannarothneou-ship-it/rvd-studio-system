import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { UNDO_DURATION_MS, showUndoToast } from "./undo";

vi.mock("sonner", () => {
  const fn = vi.fn() as ReturnType<typeof vi.fn> & {
    success: ReturnType<typeof vi.fn>;
  };
  fn.success = vi.fn();
  return { toast: fn };
});

describe("showUndoToast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses a 6-second duration and guards against double-clicking Undo", () => {
    const onUndo = vi.fn();
    showUndoToast("Deleted item", onUndo);

    expect(toast).toHaveBeenCalledTimes(1);
    const [message, options] = (toast as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]!;
    expect(message).toBe("Deleted item");
    expect(options.duration).toBe(UNDO_DURATION_MS);
    expect(UNDO_DURATION_MS).toBe(6000);
    expect(options.action.label).toBe("Undo");

    options.action.onClick();
    options.action.onClick();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("supports success variant for status transitions", () => {
    const onUndo = vi.fn();
    showUndoToast("Project → Delivered", onUndo, { variant: "success" });

    expect(toast.success).toHaveBeenCalledTimes(1);
    const [, options] = vi.mocked(toast.success).mock.calls[0]!;
    expect(options?.duration).toBe(6000);
    (options?.action as { onClick: () => void } | undefined)?.onClick();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
