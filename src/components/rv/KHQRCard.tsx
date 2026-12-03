import { useMemo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  buildBakongDeeplink,
  buildKHQRPayload,
  encodeQrMatrix,
  qrMatrixToSvgPath,
  type KHQRCurrency,
} from "@/lib/khqr";
import { cn } from "@/lib/utils";
import { ownerHeaders } from "@/lib/api-auth";

export function KHQRCard({
  bakongAccountId,
  merchantName,
  merchantCity = "Phnom Penh",
  currency = "USD",
  amount,
  billNumber,
  fallbackImage,
  compact = false,
  paper = false,
  showMd5 = false,
  className,
}: {
  bakongAccountId?: string | undefined;
  merchantName: string;
  merchantCity?: string | undefined;
  currency?: KHQRCurrency | undefined;
  amount?: number | undefined;
  billNumber?: string | undefined;
  fallbackImage?: string | undefined;
  compact?: boolean | undefined;
  paper?: boolean | undefined;
  showMd5?: boolean | undefined;
  className?: string | undefined;
}) {
  const [copied, setCopied] = useState(false);

  const built = useMemo(() => {
    const id = bakongAccountId?.trim() ?? "";
    if (!id) return null;
    try {
      const khqr = buildKHQRPayload({
        bakongAccountId: id,
        merchantName,
        merchantCity,
        currency,
        amount,
        billNumber,
      });
      const matrix = encodeQrMatrix(khqr.payload);
      const path = qrMatrixToSvgPath(matrix);
      return { khqr, matrix, path };
    } catch {
      return null;
    }
  }, [
    bakongAccountId,
    merchantName,
    merchantCity,
    currency,
    amount,
    billNumber,
  ]);

  const copyPayload = async () => {
    if (!built) return;
    try {
      await navigator.clipboard.writeText(built.khqr.payload);
      setCopied(true);
      toast.success("KHQR string copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy KHQR string");
    }
  };

  if (!built) {
    if (fallbackImage) {
      return (
        <div className={cn("inline-flex flex-col items-center", className)}>
          <img
            src={fallbackImage}
            alt="KHQR"
            className={cn(
              "object-contain",
              paper ? "h-[34mm] w-[34mm]" : "h-36 w-36 rounded-xl",
            )}
          />
          <span
            className={cn(
              "mt-1",
              paper
                ? "text-[7pt] grey"
                : "text-[0.68rem] text-muted-foreground",
            )}
          >
            KHQR · {merchantName}
          </span>
        </div>
      );
    }
    return (
      <div
        className={cn(
          "grid place-items-center rounded border border-dashed text-center",
          paper
            ? "h-[34mm] w-[34mm] border-[#bbb] text-[7pt] grey"
            : "h-36 w-36 border-border text-xs text-muted-foreground",
          className,
        )}
      >
        <span>
          Set Bakong ID
          <br />
          in Settings
        </span>
      </div>
    );
  }

  const sizePx = paper ? "34mm" : compact ? "128px" : "164px";
  const viewSize = built.matrix.size + 4;

  return (
    <div
      className={cn(
        "inline-flex flex-col overflow-hidden rounded-xl border bg-white text-[#111827] shadow-sm",
        paper ? "border-[#d4d4d8]" : "border-border",
        className,
      )}
      style={{ width: sizePx }}
    >
      {/* Official Bakong KHQR red header bar */}
      <div className="flex items-center justify-between bg-[#e1232e] px-2.5 py-1 text-white">
        <span className="text-[10px] font-extrabold tracking-wider">KHQR</span>
        <span className="text-[8px] font-semibold uppercase opacity-95">
          {built.khqr.isDynamic ? currency : "STATIC"}
        </span>
      </div>

      {/* Merchant & Dynamic amount */}
      <div className="border-b border-dashed border-[#e5e7eb] px-2 py-1 text-left">
        <p className="truncate text-[8.5px] font-semibold leading-tight text-[#111827]">
          {merchantName || "RothVan Design"}
        </p>
        {built.khqr.formattedAmount ? (
          <p className="font-num text-[10px] font-extrabold leading-tight text-[#111827]">
            {currency === "KHR"
              ? `${Number(built.khqr.formattedAmount).toLocaleString()} ៛`
              : `$${built.khqr.formattedAmount}`}
          </p>
        ) : (
          <p className="truncate text-[8px] text-[#6b7280]">
            {bakongAccountId}
          </p>
        )}
      </div>

      {/* Crisp SVG QR matrix with centered currency badge */}
      <div className="relative grid place-items-center bg-white p-1.5">
        <svg
          viewBox={`-2 -2 ${viewSize} ${viewSize}`}
          className="h-full w-full"
          shapeRendering="crispEdges"
          role="img"
          aria-label={`KHQR code for ${merchantName}`}
        >
          <rect
            x={-2}
            y={-2}
            width={viewSize}
            height={viewSize}
            fill="#ffffff"
          />
          <path d={built.path} fill="#111827" />
        </svg>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute grid h-5 w-5 place-items-center rounded-full border-2 border-white bg-[#111827] text-[9px] font-extrabold text-white shadow"
        >
          {currency === "KHR" ? "៛" : "$"}
        </span>
      </div>

      {!paper && showMd5 && (
        <div className="border-t border-[#e5e7eb] bg-[#f9fafb] px-2 py-0.5 text-center font-mono text-[8.5px] text-[#6b7280]">
          MD5 {built.khqr.md5.slice(0, 8)}…
        </div>
      )}

      {!paper && (
        <button
          type="button"
          onClick={copyPayload}
          className="no-print flex min-h-[34px] items-center justify-center gap-1 border-t border-[#e5e7eb] bg-[#f9fafb] px-2 py-1 text-[10px] font-medium text-[#374151] transition-colors hover:bg-[#f3f4f6]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[#16a34a]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy KHQR
            </>
          )}
        </button>
      )}
    </div>
  );
}

export function BakongPayActions({
  bakongAccountId,
  merchantName,
  merchantCity = "Phnom Penh",
  currency = "USD",
  amount,
  billNumber,
  isPaidInFull = false,
  onPaymentDetected,
}: {
  bakongAccountId?: string | undefined;
  merchantName: string;
  merchantCity?: string | undefined;
  currency?: KHQRCurrency | undefined;
  amount?: number | undefined;
  billNumber?: string | undefined;
  isPaidInFull?: boolean | undefined;
  onPaymentDetected?: (tx: {
    amount: number;
    currency: KHQRCurrency;
    md5: string;
    reference: string;
  }) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [copiedMd5, setCopiedMd5] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [customLink, setCustomLink] = useState<string | null>(null);

  const built = useMemo(() => {
    const id = bakongAccountId?.trim() ?? "";
    if (!id) return null;
    try {
      return buildKHQRPayload({
        bakongAccountId: id,
        merchantName,
        merchantCity,
        currency,
        amount,
        billNumber,
      });
    } catch {
      return null;
    }
  }, [
    bakongAccountId,
    merchantName,
    merchantCity,
    currency,
    amount,
    billNumber,
  ]);

  const fallbackDeeplink = useMemo(() => {
    if (!built) return "";
    try {
      return buildBakongDeeplink({
        payload: built.payload,
        appName: merchantName || "RothVan Studio Ledger",
      });
    } catch {
      return "";
    }
  }, [built, merchantName]);

  if (!built) return null;

  const copyMd5 = async () => {
    try {
      await navigator.clipboard.writeText(built.md5);
      setCopiedMd5(true);
      toast.success("KHQR MD5 hash copied");
      window.setTimeout(() => setCopiedMd5(false), 1800);
    } catch {
      toast.error("Could not copy MD5 hash");
    }
  };

  const refreshDeeplink = async () => {
    try {
      const res = await fetch("/api/bakong", {
        method: "POST",
        headers: ownerHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          action: "generateDeeplink",
          payload: built.payload,
          appName: merchantName || "RothVan Studio Ledger",
          callbackUrl:
            typeof window !== "undefined" ? window.location.href : undefined,
        }),
      });
      const json = (await res.json()) as { shortLink?: string };
      if (json.shortLink) {
        setCustomLink(json.shortLink);
        toast.success("Bakong deeplink refreshed");
      }
    } catch {
      toast.error("Could not refresh Bakong deeplink");
    }
  };

  const checkMd5Payment = async () => {
    if (checking) return;
    setChecking(true);
    setStatusNote(null);
    try {
      const res = await fetch("/api/bakong", {
        method: "POST",
        headers: ownerHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          action: "checkByMd5",
          md5: built.md5,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        paid?: boolean;
        mode?: string;
        configured?: boolean;
        responseMessage?: string;
        error?: string;
        transaction?: {
          hash?: string;
          amount?: number;
          currency?: KHQRCurrency;
        } | null;
      };

      if (!res.ok) {
        const msg =
          data.error ||
          "Bakong check could not run. Verify server configuration.";
        setStatusNote(msg);
        toast.error(msg);
        return;
      }

      if (data.paid) {
        const paidAmt =
          data.transaction?.amount && data.transaction.amount > 0
            ? data.transaction.amount
            : (amount ?? 0);
        const paidCurrency: KHQRCurrency =
          data.transaction?.currency ?? currency;
        const hash = data.transaction?.hash?.trim();
        const ref = hash
          ? `KHQR ${hash.slice(0, 10)}`
          : `KHQR MD5 ${built.md5.slice(0, 8)}`;
        setStatusNote(`Confirmed in Bakong ${data.mode ?? "sandbox"} (${ref})`);
        if (!isPaidInFull && paidAmt > 0 && onPaymentDetected) {
          onPaymentDetected({
            amount: paidAmt,
            currency: paidCurrency,
            md5: built.md5,
            reference: ref,
          });
        } else {
          toast.success("Bakong confirmed this KHQR transaction is paid.");
        }
      } else {
        const msg = `No payment received yet (${data.mode ?? "sandbox"} · MD5 ${built.md5.slice(0, 8)})`;
        setStatusNote(msg);
        toast.message(msg);
      }
    } catch {
      const msg = "Network error while checking Bakong payment.";
      setStatusNote(msg);
      toast.error(msg);
    } finally {
      setChecking(false);
    }
  };

  const href = customLink || fallbackDeeplink;

  return (
    <div className="mt-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={copyMd5}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[0.72rem] font-mono text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
          title={`Copy full MD5: ${built.md5}`}
        >
          {copiedMd5 ? (
            <Check className="h-3 w-3 text-positive" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          MD5 {built.md5.slice(0, 12)}…
        </button>

        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45"
          >
            <ExternalLink className="h-3.5 w-3.5 text-primary" />
            Open Bakong
          </a>
        )}

        <button
          type="button"
          onClick={refreshDeeplink}
          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-border bg-secondary/70 px-2.5 text-[0.72rem] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Deeplink
        </button>

        <button
          type="button"
          onClick={checkMd5Payment}
          disabled={checking}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/12 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-55"
        >
          {checking ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" />
          )}
          {checking ? "Checking…" : "Check payment (Sandbox)"}
        </button>
      </div>

      {statusNote && (
        <p className="text-[0.72rem] text-muted-foreground">{statusNote}</p>
      )}
    </div>
  );
}
