import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { EditModal, type Field } from "@/components/rv/Crud";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
  }),
}));

type ClientDraft = { id: string; name: string | number | null };
type SaveHandler = (
  value: ClientDraft,
) => void | boolean | Promise<void | boolean>;
const fields: Field<ClientDraft>[] = [
  { k: "name", label: "Business name", required: true, wide: true },
];

function renderEditor(
  onSave: SaveHandler = vi.fn(),
  onClose: () => void = vi.fn(),
  fieldsToRender: Field<ClientDraft>[] = fields,
) {
  render(
    <EditModal
      item={{ id: "client-1", name: "Acme" }}
      fields={fieldsToRender}
      title="Client"
      successMessage="Client saved."
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { onSave, onClose };
}

describe("EditModal interaction feedback", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exposes a labelled modal dialog", () => {
    renderEditor();
    expect(screen.getByRole("dialog", { name: "Client" })).toHaveAttribute(
      "aria-modal",
      "true",
    );
  });

  it("renders grouped form metadata and connects helper text", () => {
    renderEditor(
      vi.fn(),
      vi.fn(),
      [
        {
          k: "name",
          label: "Business email",
          section: "Contact details",
          inputType: "email",
          autoComplete: "email",
          placeholder: "name@company.com",
          hint: "Use the address for project correspondence.",
        },
      ],
    );

    const field = screen.getByRole("textbox", { name: /Business email/ });
    expect(field).toHaveAttribute("type", "email");
    expect(field).toHaveAttribute("autocomplete", "email");
    expect(field).toHaveAttribute("placeholder", "name@company.com");
    expect(field).toHaveAttribute("aria-describedby", "edit-field-name-hint");
    expect(
      screen.getByText("Use the address for project correspondence."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Contact details" }),
    ).toBeInTheDocument();
  });

  it("does not treat an emptied required number as zero", () => {
    const onSave = vi.fn();
    renderEditor(onSave, vi.fn(), [
      { k: "name", label: "Amount", type: "number", required: true },
    ]);

    fireEvent.change(screen.getByRole("spinbutton", { name: /Amount/ }), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Amount is required");
    expect(
      screen.getByRole("spinbutton", { name: /Amount/ }),
    ).toHaveAttribute("aria-invalid", "true");
  });

  it("requires a business name and focuses the invalid field", () => {
    const { onSave, onClose } = renderEditor();
    fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Business name is required");
    expect(
      screen.getByRole("textbox", { name: /Business name/ }),
    ).toHaveAttribute("aria-invalid", "true");
  });

  it("asks before discarding edits and lets the user keep editing", () => {
    const { onClose } = renderEditor();
    fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
      target: { value: "Acme Studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("alertdialog", { name: "Discard unsaved changes?" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Client" }),
    ).toBeInTheDocument();
  });

  it("Escape dismisses the discard prompt without closing the editor", () => {
    const { onClose } = renderEditor();
    fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
      target: { value: "Changed" },
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Client" }),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("saves once, reports success, and closes", () => {
    const { onSave, onClose } = renderEditor();
    fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
      target: { value: "Acme Studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      id: "client-1",
      name: "Acme Studio",
    });
    expect(toast.success).toHaveBeenCalledWith("Client saved.");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it(
    "shows a pending state and blocks repeat submits while saving",
    async () => {
      let finish: (() => void) | undefined;
      const onSave = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const { onClose } = renderEditor(onSave);
      fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
        target: { value: "Acme Studio" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      const pending = screen.getByRole("button", { name: "Saving…" });
      expect(pending).toBeDisabled();
      fireEvent.click(pending);
      expect(onSave).toHaveBeenCalledTimes(1);

      finish?.();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(toast.success).toHaveBeenCalledWith("Client saved.");
    },
  );

  it(
    "keeps the editor open when the save handler rejects validation",
    async () => {
      const onSave = vi.fn(() => false);
      const { onClose } = renderEditor(onSave);
      fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
        target: { value: "Acme Studio" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() =>
        expect(
          screen.getByRole("dialog", { name: "Client" }),
        ).toBeInTheDocument(),
      );
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it("keeps the editor open and reports a save failure", () => {
    const { onClose } = renderEditor(() => {
      throw new Error("Storage unavailable");
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Business name/ }), {
      target: { value: "Acme Studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Storage unavailable");
    expect(screen.getByRole("dialog", { name: "Client" })).toBeInTheDocument();
  });
});
