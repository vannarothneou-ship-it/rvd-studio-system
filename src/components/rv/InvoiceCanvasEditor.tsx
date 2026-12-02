import { useEffect, useState, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2, Wand2 } from "lucide-react";
import { ServicePicker } from "@/components/rv/ServicePicker";
import {
  lineTotal,
  longDate,
  money,
  type Currency,
  type Item,
  type Service,
} from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Inline "edit on the paper" controls for the invoice canvas. They are passed
 * to <InvoiceDoc slots={...}> so the paper looks the same as the printed page
 * while every text/number on it is directly editable.
 */

const ghost =
  "-mx-1 w-[calc(100%+0.5rem)] rounded border border-transparent bg-transparent px-1 py-0.5 outline-none transition-colors hover:border-[#d6d6d6] focus:border-[#c99a2e] focus:bg-[#fffbee] placeholder:text-[#b5b5b5]";

/** Numeric field that lets the user clear / type "1." without fighting them. */
export function NumField({
  value,
  onCommit,
  max,
  className,
  label,
}: {
  value: number;
  onCommit: (n: number) => void;
  max?: number;
  className?: string;
  label: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(value));
  }, [value, focused]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        setText(String(value));
      }}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (t.trim() === "") return onCommit(0);
        const n = Number(t);
        if (Number.isFinite(n)) {
          const clamped = Math.max(0, max !== undefined ? Math.min(max, n) : n);
          onCommit(clamped);
        }
      }}
      className={cn(ghost, className)}
    />
  );
}

function ItemRow({
  item,
  index,
  currency,
  delivery,
  onChange,
  onRemove,
}: {
  item: Item;
  index: number;
  currency: Currency;
  delivery: boolean;
  onChange: (patch: Partial<Item>) => void;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({ id: item.id });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: item.id });
  const lines = Math.max(2, item.scope.split("\n").length);
  return (
    <tr
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      style={
        transform ? { transform: CSS.Translate.toString(transform) } : undefined
      }
      className={cn(
        "group align-top border-b border-[#eee]",
        isOver && "bg-[#fffbee]",
        isDragging && "relative z-20 bg-white opacity-70 shadow-xl",
      )}
    >
      <td className="py-2.5">
        <div>{String(index + 1).padStart(2, "0")}</div>
        <div className="no-print mt-1 flex flex-col items-start gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            {...listeners}
            {...attributes}
            aria-label={`Drag item ${index + 1}`}
            className="cursor-grab touch-none rounded p-0.5 text-[#999] hover:bg-[#eee] hover:text-[#333] active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove item ${index + 1}`}
            className="rounded p-0.5 text-[#999] hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
      <td className="py-2.5 pr-3">
        <input
          aria-label={`Item ${index + 1} description`}
          value={item.description}
          placeholder="Item description"
          onChange={(e) => onChange({ description: e.target.value })}
          className={cn(ghost, "font-bold")}
        />
        <textarea
          aria-label={`Item ${index + 1} scope of work`}
          value={item.scope}
          rows={lines}
          placeholder={"Scope of work — one bullet per line"}
          onChange={(e) => onChange({ scope: e.target.value })}
          className={cn(ghost, "mt-1 resize-none")}
        />
        <div className="mt-1 flex items-center gap-1">
          <span className="grey whitespace-nowrap">Timeline:</span>
          <input
            aria-label={`Item ${index + 1} timeline`}
            value={item.timeline}
            placeholder="e.g. 2 Days"
            onChange={(e) => onChange({ timeline: e.target.value })}
            className={cn(ghost, "max-w-[40mm]")}
          />
        </div>
      </td>
      <td className="py-2.5 text-center">
        <NumField
          label={`Item ${index + 1} quantity`}
          value={item.qty}
          onCommit={(n) => onChange({ qty: n })}
          className="text-center"
        />
      </td>
      {!delivery && (
        <>
          <td className="py-2.5 text-right">
            <NumField
              label={`Item ${index + 1} price`}
              value={item.price}
              onCommit={(n) => onChange({ price: n })}
              className="text-right"
            />
          </td>
          <td className="py-2.5 text-right font-semibold">
            {money(lineTotal(item, currency), currency)}
          </td>
        </>
      )}
    </tr>
  );
}

/**
 * Drag-and-drop provider. It must wrap the whole paper (not the <tbody>):
 * dnd-kit renders hidden helper <div>s that are invalid inside a table.
 */
export function CanvasDndProvider({
  items,
  scale,
  onReorder,
  children,
}: {
  items: Item[];
  /** Canvas zoom, so drag distance matches the pointer on a scaled page. */
  scale: number;
  onReorder: (fromIndex: number, toIndex: number) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const unscale: Modifier = ({ transform }) => ({
    ...transform,
    x: transform.x / scale,
    y: transform.y / scale,
  });
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = items.findIndex((it) => it.id === String(e.active.id));
    const to = items.findIndex((it) => it.id === String(e.over?.id));
    if (from >= 0 && to >= 0) onReorder(from, to);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[unscale]}
      onDragEnd={onDragEnd}
    >
      {children}
    </DndContext>
  );
}

/** Editable <tr> rows; render inside <CanvasDndProvider>. */
export function CanvasItemRows({
  items,
  currency,
  delivery,
  onChange,
  onRemove,
}: {
  items: Item[];
  currency: Currency;
  delivery: boolean;
  onChange: (id: string, patch: Partial<Item>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <>
      {items.map((it, i) => (
        <ItemRow
          key={it.id}
          item={it}
          index={i}
          currency={currency}
          delivery={delivery}
          onChange={(patch) => onChange(it.id, patch)}
          onRemove={() => onRemove(it.id)}
        />
      ))}
    </>
  );
}

export function CanvasAddLine({
  services,
  onPickService,
  onAddBlank,
}: {
  services: Service[];
  onPickService: (s: Service) => void;
  onAddBlank: () => void;
}) {
  return (
    <div className="no-print mt-2 flex flex-wrap items-center gap-2">
      <div className="min-w-[180px]">
        <ServicePicker
          services={services}
          triggerLabel="+ Add from services"
          title="Add service to document"
          onSelect={onPickService}
        />
      </div>
      <button
        type="button"
        onClick={onAddBlank}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-[#c99a2e] px-3 text-[9pt] font-medium text-[#8a6a1c] hover:bg-[#fffbee]"
      >
        <Plus className="h-3.5 w-3.5" />
        Custom line
      </button>
    </div>
  );
}

export function CanvasDiscountLabel({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (n: number) => void;
}) {
  return (
    <span className="flex items-center">
      Discount&nbsp;(
      <NumField
        label="Discount percent"
        value={value}
        max={100}
        onCommit={onCommit}
        className="!mx-0.5 !w-7 !px-0 text-center"
      />
      %)
    </span>
  );
}

export function CanvasNotes({
  value,
  onChange,
  onWrite,
  busy,
}: {
  value: string;
  onChange: (v: string) => void;
  onWrite: () => void;
  busy: boolean;
}) {
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-2">
        <b>Notes:</b>
        <button
          type="button"
          onClick={onWrite}
          disabled={busy}
          className="no-print inline-flex items-center gap-1 rounded-md border border-[#c99a2e]/50 px-2 py-0.5 text-[8pt] font-medium text-[#8a6a1c] hover:bg-[#fffbee] disabled:opacity-60"
        >
          <Wand2 className="h-3 w-3" />
          {busy ? "Writing…" : value.trim() ? "Polish note" : "Write note"}
        </button>
      </div>
      <textarea
        aria-label="Document notes"
        value={value}
        rows={Math.max(2, value.split("\n").length)}
        placeholder="Add a note for the client…"
        onChange={(e) => onChange(e.target.value)}
        className={cn(ghost, "mt-0.5 resize-none")}
      />
    </div>
  );
}

const plainBtn =
  "no-print inline-flex items-center gap-1 rounded-md border border-dashed border-[#c99a2e]/60 px-2 py-0.5 text-[8pt] font-medium text-[#8a6a1c] hover:bg-[#fffbee]";
const rowDelete =
  "no-print shrink-0 rounded p-0.5 text-[#aaa] opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100";

/** Design terms: bold label + sentence, one bullet each. */
export function CanvasTermsEditor({
  value,
  onChange,
}: {
  value: { label: string; text: string }[];
  onChange: (next: { label: string; text: string }[]) => void;
}) {
  const set = (i: number, patch: Partial<{ label: string; text: string }>) =>
    onChange(value.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div className="mt-1 space-y-1.5">
      {value.map((d, i) => (
        <div key={i} className="group flex items-start gap-1">
          <span className="pt-0.5">•</span>
          <div className="min-w-0 flex-1">
            <input
              aria-label={`Term ${i + 1} title`}
              value={d.label}
              placeholder="Term title"
              onChange={(e) => set(i, { label: e.target.value })}
              className={cn(ghost, "font-bold")}
            />
            <textarea
              aria-label={`Term ${i + 1} text`}
              value={d.text}
              rows={Math.max(2, Math.ceil(d.text.length / 70))}
              placeholder="Term wording"
              onChange={(e) => set(i, { text: e.target.value })}
              className={cn(ghost, "resize-none")}
            />
          </div>
          <button
            type="button"
            aria-label={`Remove term ${i + 1}`}
            onClick={() => onChange(value.filter((_, k) => k !== i))}
            className={rowDelete}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...value, { label: "", text: "" }])}
        className={plainBtn}
      >
        <Plus className="h-3 w-3" />
        Add term
      </button>
    </div>
  );
}

/** Extra service rates: label, detail and price per row. */
export function CanvasRatesEditor({
  value,
  onChange,
}: {
  value: { label: string; detail: string; price: string }[];
  onChange: (next: { label: string; detail: string; price: string }[]) => void;
}) {
  const set = (
    i: number,
    patch: Partial<{ label: string; detail: string; price: string }>,
  ) => onChange(value.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div className="mt-3 space-y-2.5">
      {value.map((r, i) => (
        <div key={i} className="group flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <textarea
              aria-label={`Rate ${i + 1} name`}
              value={r.label}
              rows={Math.max(1, Math.ceil(r.label.length / 22))}
              placeholder="Service name"
              onChange={(e) => set(i, { label: e.target.value })}
              className={cn(
                ghost,
                "resize-none font-bold [field-sizing:content]",
              )}
            />
            <textarea
              aria-label={`Rate ${i + 1} detail`}
              value={r.detail}
              rows={Math.max(1, Math.ceil(r.detail.length / 30))}
              placeholder="When it applies"
              onChange={(e) => set(i, { detail: e.target.value })}
              className={cn(
                ghost,
                "grey resize-none text-[8pt] [field-sizing:content]",
              )}
            />
          </div>
          <input
            aria-label={`Rate ${i + 1} price`}
            value={r.price}
            placeholder="$0.00"
            onChange={(e) => set(i, { price: e.target.value })}
            style={{ width: `${Math.max(10, r.price.length + 3)}ch` }}
            className={cn(ghost, "!mx-0 shrink-0 !px-1 text-right font-bold")}
          />
          <button
            type="button"
            aria-label={`Remove rate ${i + 1}`}
            onClick={() => onChange(value.filter((_, k) => k !== i))}
            className={rowDelete}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([...value, { label: "", detail: "", price: "" }])
        }
        className={plainBtn}
      >
        <Plus className="h-3 w-3" />
        Add rate
      </button>
    </div>
  );
}

/** Payment terms: one editable bullet per line. */
export function CanvasPaymentTermsEditor({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="mt-1 space-y-1">
      {value.map((t, i) => (
        <div key={i} className="group flex items-start gap-1">
          <span className="pt-0.5">•</span>
          <textarea
            aria-label={`Payment term ${i + 1}`}
            value={t}
            rows={Math.max(1, Math.ceil(t.length / 48))}
            placeholder="Payment term"
            onChange={(e) =>
              onChange(value.map((x, k) => (k === i ? e.target.value : x)))
            }
            className={cn(ghost, "flex-1 resize-none")}
          />
          <button
            type="button"
            aria-label={`Remove payment term ${i + 1}`}
            onClick={() => onChange(value.filter((_, k) => k !== i))}
            className={rowDelete}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...value, ""])}
        className={plainBtn}
      >
        <Plus className="h-3 w-3" />
        Add term
      </button>
    </div>
  );
}

export function CanvasThankYou({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <textarea
      aria-label="Thank-you message"
      value={value}
      rows={Math.max(2, Math.ceil(value.length / 38))}
      placeholder="Closing message"
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        ghost,
        "mx-auto mt-12 block max-w-[75mm] resize-none text-center italic",
      )}
    />
  );
}

/**
 * Date shown exactly as printed ("February 7, 2026"). Clicking it opens the
 * native date picker; the real input is invisible but fully accessible.
 */
export function CanvasDate({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (iso: string) => void;
  label: string;
}) {
  return (
    <span className="relative -mr-1 ml-auto inline-block cursor-pointer rounded border border-transparent px-1 py-0.5 font-bold transition-colors hover:border-[#d6d6d6] focus-within:border-[#c99a2e] focus-within:bg-[#fffbee]">
      {longDate(value)}
      <input
        type="date"
        aria-label={label}
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            /* picker needs a user gesture; the field still works by keyboard */
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </span>
  );
}

/** Client picker that lives on the paper's "To" line. */
export function CanvasClientSelect({
  value,
  clients,
  onChange,
}: {
  value: string;
  clients: { id: string; name: string }[];
  onChange: (id: string) => void;
}) {
  return (
    <select
      aria-label="Client"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        ghost,
        "cursor-pointer appearance-none font-bold",
        !value && "text-[#b5b5b5]",
      )}
    >
      <option value="">Choose a client…</option>
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
