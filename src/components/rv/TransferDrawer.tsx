import { useEffect, useState } from "react";
import { ArrowLeftRight, Calendar, Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Btn, SlideDrawer } from "@/components/rv/ui";
import {
  getDB,
  stampFxSnapshot,
  today,
  uid,
  type Account,
  type AccountTransfer,
  type Currency,
} from "@/lib/store";
import { cn } from "@/lib/utils";

const PERSONAL_ACCOUNTS = ["Debit", "Credit", "Cash"] as const;
const STUDIO_ACCOUNTS = ["Bank transfer", "KHQR", "Wing", "Cash"] as const;
const USD_PRESETS = [50, 100, 250, 500, 1000] as const;
const KHR_PRESETS = [100000, 200000, 400000, 1000000, 2000000] as const;

export function makeDefaultTransfer(
  defaultFromScope: Account = "Studio",
): AccountTransfer {
  return {
    id: uid(),
    date: today(),
    fromScope: defaultFromScope,
    toScope: defaultFromScope === "Studio" ? "Personal" : "Personal",
    fromAccount: defaultFromScope === "Studio" ? "Bank transfer" : "Debit",
    toAccount: defaultFromScope === "Studio" ? "Debit" : "Cash",
    amount: 0,
    currency: "USD",
    note: "",
  };
}

export function TransferDrawer({
  item,
  onClose,
  onSave,
  onDelete,
}: {
  item: AccountTransfer | null;
  onClose: () => void;
  onSave: (v: AccountTransfer) => void;
  onDelete?: ((v: AccountTransfer) => void) | undefined;
}) {
  const [draft, setDraft] = useState<AccountTransfer | null>(item);
  const [amtText, setAmtText] = useState("");

  useEffect(() => {
    setDraft(item);
    setAmtText(item && item.amount > 0 ? String(item.amount) : "");
  }, [item]);

  if (!item || !draft) return null;

  const isExisting = Boolean(onDelete);
  const fromAccounts =
    draft.fromScope === "Studio" ? STUDIO_ACCOUNTS : PERSONAL_ACCOUNTS;
  const toAccounts =
    draft.toScope === "Studio" ? STUDIO_ACCOUNTS : PERSONAL_ACCOUNTS;
  const presets = draft.currency === "KHR" ? KHR_PRESETS : USD_PRESETS;

  const setFromScope = (scope: Account) => {
    const allowed = scope === "Studio" ? STUDIO_ACCOUNTS : PERSONAL_ACCOUNTS;
    const nextAcc = (allowed as readonly string[]).includes(draft.fromAccount)
      ? draft.fromAccount
      : allowed[0];
    setDraft({ ...draft, fromScope: scope, fromAccount: nextAcc });
  };

  const setToScope = (scope: Account) => {
    const allowed = scope === "Studio" ? STUDIO_ACCOUNTS : PERSONAL_ACCOUNTS;
    const nextAcc = (allowed as readonly string[]).includes(draft.toAccount)
      ? draft.toAccount
      : allowed[0];
    setDraft({ ...draft, toScope: scope, toAccount: nextAcc });
  };

  const commit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(amtText.replace(/,/g, "")) || draft.amount || 0;
    if (!(numericAmt > 0)) {
      toast.error("Enter a transfer amount greater than 0.");
      return;
    }
    if (
      draft.fromScope === draft.toScope &&
      draft.fromAccount.toLowerCase() === draft.toAccount.toLowerCase()
    ) {
      toast.error("Choose two different accounts for a transfer.");
      return;
    }
    const dbNow = getDB();
    const normalizedAmount =
      draft.currency === "KHR"
        ? Math.round(numericAmt)
        : Math.round(numericAmt * 100) / 100;
    const preserveRate =
      item.currency === draft.currency && item.amount === normalizedAmount;

    const stamped = stampFxSnapshot(
      {
        ...draft,
        amount: normalizedAmount,
        date: draft.date || today(),
        note: draft.note.trim(),
      },
      dbNow.settings.khrRate,
      preserveRate,
    );
    onSave(stamped);
    onClose();
  };

  return (
    <SlideDrawer
      open
      onClose={onClose}
      title={isExisting ? "Edit Transfer" : "Account Transfer"}
      subtitle="Moves cash without inflating income or expenses"
      side="right"
      widthClass="max-w-md"
    >
      <form onSubmit={commit} className="flex flex-col gap-3.5">
        {!isExisting && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  fromScope: "Studio",
                  fromAccount: "Bank transfer",
                  toScope: "Personal",
                  toAccount: "Debit",
                  note: draft.note || "Studio draw",
                })
              }
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Studio Draw → Personal Debit
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  fromScope: "Personal",
                  fromAccount: "Debit",
                  toScope: "Personal",
                  toAccount: "Cash",
                  note: draft.note || "ATM cash withdrawal",
                })
              }
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-border bg-muted/45 px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40"
            >
              Personal Debit → Cash
            </button>
          </div>
        )}

        {/* Amount Card */}
        <div className="rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/12 via-muted/45 to-muted/25 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono">Transfer amount</span>
            <div className="inline-flex rounded-xl border border-border bg-background/60 p-0.5">
              {(["USD", "KHR"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, currency: cur as Currency })
                  }
                  className={cn(
                    "font-num min-h-[38px] rounded-lg px-3.5 text-xs font-semibold transition-all duration-150 active:scale-95",
                    draft.currency === cur
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className="font-num text-3xl font-bold text-primary">
              {draft.currency === "KHR" ? "៛" : "$"}
            </span>
            <input
              type="text"
              inputMode="decimal"
              autoFocus={!isExisting}
              placeholder={draft.currency === "KHR" ? "400,000" : "0.00"}
              value={amtText}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "");
                setAmtText(raw);
                setDraft({ ...draft, amount: Number(raw) || 0 });
              }}
              className="font-num w-full bg-transparent text-4xl font-extrabold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/45"
            />
          </div>

          <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setAmtText(String(p));
                  setDraft({ ...draft, amount: p });
                }}
                className="font-num min-h-[40px] shrink-0 rounded-lg border border-border/80 bg-background/60 px-3 text-xs font-semibold text-muted-foreground transition-all hover:border-primary/50 hover:text-foreground active:scale-95"
              >
                {draft.currency === "KHR"
                  ? p >= 1000000
                    ? `${p / 1000000}M`
                    : `${Math.round(p / 1000)}k`
                  : `$${p}`}
              </button>
            ))}
          </div>
        </div>

        {/* From Account */}
        <div className="rounded-2xl border border-border bg-muted/25 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono">From account</span>
            <div className="inline-flex rounded-lg border border-border bg-background/70 p-0.5">
              {(["Studio", "Personal"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setFromScope(sc)}
                  className={cn(
                    "min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors",
                    draft.fromScope === sc
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {fromAccounts.map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={() => setDraft({ ...draft, fromAccount: acc })}
                className={cn(
                  "min-h-[42px] rounded-xl border px-2.5 text-xs font-semibold transition-colors",
                  draft.fromAccount === acc
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/50 text-muted-foreground hover:text-foreground",
                )}
              >
                {acc}
              </button>
            ))}
          </div>
        </div>

        {/* To Account */}
        <div className="rounded-2xl border border-border bg-muted/25 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono">To account</span>
            <div className="inline-flex rounded-lg border border-border bg-background/70 p-0.5">
              {(["Personal", "Studio"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setToScope(sc)}
                  className={cn(
                    "min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors",
                    draft.toScope === sc
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {toAccounts.map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={() => setDraft({ ...draft, toAccount: acc })}
                className={cn(
                  "min-h-[42px] rounded-xl border px-2.5 text-xs font-semibold transition-colors",
                  draft.toAccount === acc
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/50 text-muted-foreground hover:text-foreground",
                )}
              >
                {acc}
              </button>
            ))}
          </div>
        </div>

        {/* Date & Note */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_minmax(0,1fr)]">
          <label className="relative inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-2xl border border-border bg-muted/40 px-3.5 text-xs font-medium text-foreground">
            <Calendar className="h-4 w-4 shrink-0 text-primary" />
            <input
              type="date"
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              className="font-num w-full bg-transparent text-base outline-none sm:w-[7.8rem] sm:text-xs"
            />
          </label>
          <input
            type="text"
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder="Note (e.g. Owner draw, ATM cash)"
            className="field min-h-[48px] rounded-2xl text-base sm:text-xs"
          />
        </div>

        <div className="mt-1 flex items-center justify-between gap-2 pt-2">
          {isExisting && onDelete ? (
            <Btn
              type="button"
              variant="danger"
              onClick={() => {
                onDelete(item);
                onClose();
              }}
              className="min-h-[46px] px-4"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Btn>
          ) : (
            <div />
          )}
          <Btn
            type="submit"
            variant="gold"
            className="min-h-[46px] flex-1 sm:flex-none sm:px-6"
          >
            <Check className="h-4 w-4" />
            {isExisting ? "Save transfer" : "Record transfer"}
          </Btn>
        </div>
      </form>
    </SlideDrawer>
  );
}
