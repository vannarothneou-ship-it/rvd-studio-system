import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Calendar, Check, ExternalLink, Trash2, Wallet } from "lucide-react";
import { SlideDrawer } from "@/components/rv/ui";
import {
  PAY_METHODS,
  PAYMENT_STATUSES,
  money,
  safeKhrRate,
  today,
  type Currency,
  type Invoice,
  type Payment,
  type PaymentStatus,
} from "@/lib/store";
import { cn } from "@/lib/utils";

export function PaymentEditorDrawer({
  payment,
  invoice,
  clientName,
  invoiceTotal = 0,
  remainingWithoutSelf = 0,
  isExisting = false,
  onClose,
  onSave,
  onDelete,
}: {
  payment: Payment | null;
  invoice?: Invoice | undefined;
  clientName?: string | undefined;
  invoiceTotal?: number | undefined;
  remainingWithoutSelf?: number | undefined;
  isExisting?: boolean | undefined;
  onClose: () => void;
  onSave: (next: Payment) => void | boolean;
  onDelete?: ((p: Payment) => void) | undefined;
}) {
  const [draft, setDraft] = useState<Payment | null>(payment);
  const [amtText, setAmtText] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(payment);
    setAmtText(payment && payment.amount > 0 ? String(payment.amount) : "");
  }, [payment]);

  if (!payment || !draft) return null;

  const cur: Currency = draft.currency || invoice?.currency || "USD";
  const roundAmt = (val: number) =>
    cur === "KHR" ? Math.round(val) : Math.round(val * 100) / 100;

  const pctPresets: {
    label: string;
    amount: number;
    status: PaymentStatus;
    ref: string;
  }[] =
    invoiceTotal > 0.005
      ? [
          {
            label: "30% Deposit",
            amount: roundAmt(
              Math.min(
                remainingWithoutSelf || invoiceTotal,
                invoiceTotal * 0.3,
              ),
            ),
            status: "Deposit",
            ref: "30% deposit",
          },
          {
            label: "50% Deposit",
            amount: roundAmt(
              Math.min(
                remainingWithoutSelf || invoiceTotal,
                invoiceTotal * 0.5,
              ),
            ),
            status: "Deposit",
            ref: "50% deposit",
          },
          {
            label: "Full Balance",
            amount: roundAmt(remainingWithoutSelf || invoiceTotal),
            status: "Final Balance",
            ref: isExisting
              ? draft.reference || "Final balance"
              : "Final balance",
          },
        ]
      : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(amtText.replace(/,/g, "")) || draft.amount || 0;
    if (!(numericAmt > 0)) {
      setValidationError("Enter a payment amount greater than 0.");
      toast.error("Enter a payment amount greater than 0.");
      return;
    }
    const maxAllowed =
      remainingWithoutSelf > 0 ? remainingWithoutSelf : numericAmt;
    if (remainingWithoutSelf > 0 && numericAmt > maxAllowed + 0.005) {
      const message = `Amount exceeds available invoice balance (${money(maxAllowed, cur)}).`;
      setValidationError(message);
      toast.error(message);
      return;
    }
    const cleanAmount = roundAmt(numericAmt);
    setValidationError(null);
    const saved = onSave({
      ...draft,
      date: draft.date || today(),
      amount: cleanAmount,
      currency: cur,
      exchangeRate: safeKhrRate(
        draft.exchangeRate ?? invoice?.exchangeRate ?? 4100,
      ),
      method: draft.method || "KHQR",
      reference: draft.reference ?? "",
      status: draft.status ?? "Completed",
      note: draft.note ?? "",
    });
    if (saved === false) return;
    onClose();
  };

  return (
    <SlideDrawer
      open
      onClose={onClose}
      title={isExisting ? "Edit Client Payment" : "Record Client Payment"}
      subtitle={`${clientName ? `${clientName} · ` : ""}${invoice?.no ?? "Invoice"}`}
      side="right"
      widthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        {/* Amount card */}
        <div className="rounded-2xl border border-positive/35 bg-positive/8 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-positive" />
              Payment Amount ({cur})
            </span>
            {invoice && (
              <Link
                to="/invoices/$id"
                params={{ id: invoice.id }}
                onClick={onClose}
                className="font-num inline-flex items-center gap-1 rounded-lg border border-border bg-background/70 px-2 py-1 text-[0.7rem] font-medium text-foreground hover:border-primary/50 hover:text-primary"
              >
                <span>{invoice.no}</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>

          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className="font-num text-3xl font-bold text-positive">
              {cur === "KHR" ? "៛" : "$"}
            </span>
            <input
              type="text"
              inputMode="decimal"
              autoFocus={!isExisting}
              placeholder={cur === "KHR" ? "200,000" : "0.00"}
              aria-label="Payment amount"
              aria-invalid={Boolean(validationError)}
              aria-describedby={validationError ? "payment-amount-error" : undefined}
              value={amtText}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "");
                setAmtText(raw);
                setDraft({ ...draft, amount: Number(raw) || 0 });
                setValidationError(null);
              }}
              className="font-num w-full bg-transparent text-4xl font-extrabold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/45"
            />
          </div>
          {validationError && (
            <p id="payment-amount-error" role="alert" className="mt-2 text-xs font-medium text-destructive">
              {validationError}
            </p>
          )}

          {remainingWithoutSelf > 0 && (
            <p className="font-num mt-1.5 text-xs text-muted-foreground">
              Available invoice balance: {money(remainingWithoutSelf, cur)}
              {invoiceTotal > 0 ? ` of ${money(invoiceTotal, cur)}` : ""}
            </p>
          )}

          {pctPresets.length > 0 && (
            <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto">
              {pctPresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setAmtText(String(preset.amount));
                    setDraft({
                      ...draft,
                      amount: preset.amount,
                      status: preset.status,
                      reference: draft.reference || preset.ref,
                    });
                  }}
                  className="font-num min-h-[36px] shrink-0 rounded-lg border border-border bg-background/80 px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-positive/50 hover:text-foreground"
                >
                  {preset.label} ({money(preset.amount, cur)})
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Editable Payment Date */}
        <label className="block space-y-1.5">
          <span className="label-mono flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-positive" />
            Payment Date (Studio Income Date)
          </span>
          <input
            type="date"
            aria-label="Payment Date"
            value={draft.date}
            onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            className="field font-num h-12 w-full rounded-xl text-base sm:text-sm"
          />
        </label>

        {/* Payment Method */}
        <fieldset>
          <legend className="label-mono mb-1.5">Method</legend>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {PAY_METHODS.map((m) => {
              const active = draft.method === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDraft({ ...draft, method: m })}
                  className={cn(
                    "min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-positive bg-positive text-primary-foreground"
                      : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Payment Status / Stage */}
        <fieldset>
          <legend className="label-mono mb-1.5">Payment Stage / Status</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {PAYMENT_STATUSES.map((st) => {
              const active = (draft.status ?? "Completed") === st;
              return (
                <button
                  key={st}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDraft({ ...draft, status: st })}
                  className={cn(
                    "min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {st}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Reference & Note */}
        <label className="block space-y-1.5">
          <span className="label-mono block">Reference / Milestone</span>
          <input
            type="text"
            placeholder="e.g. 30% deposit, 50% balance, Bakong MD5…"
            aria-label="Payment reference or milestone"
            value={draft.reference}
            onChange={(e) => setDraft({ ...draft, reference: e.target.value })}
            className="field h-11 rounded-xl text-base sm:text-sm"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="label-mono block">Note (optional)</span>
          <input
            type="text"
            placeholder="Internal payment note or client transfer memo"
            aria-label="Payment note"
            value={draft.note ?? ""}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            className="field h-11 rounded-xl text-base sm:text-sm"
          />
        </label>

        <p className="rounded-xl border border-border/80 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Saving automatically syncs Invoice balance, Project status, and Studio
          Income monthly totals.
        </p>

        <div className="mt-1 space-y-2 border-t border-border/70 pt-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-12 items-center justify-center rounded-2xl border border-border bg-secondary text-sm font-bold text-foreground transition-colors hover:bg-accent"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-positive text-sm font-bold text-primary-foreground shadow-sm transition-transform active:scale-98"
            >
              <Check className="h-4 w-4" />
              Save Payment
            </button>
          </div>
          {isExisting && onDelete && (
            <button
              type="button"
              onClick={() => {
                onDelete(draft);
                onClose();
              }}
              className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-destructive/35 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Payment
            </button>
          )}
        </div>
      </form>
    </SlideDrawer>
  );
}
