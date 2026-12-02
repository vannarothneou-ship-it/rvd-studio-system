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
      Discount (
      <NumField
        label="Discount percent"
        value={value}
        max={100}
        onCommit={onCommit}
        className="mx-0 !w-9 text-center"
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
