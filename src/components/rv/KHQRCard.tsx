import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import {
  buildKHQRPayload,
  encodeQrMatrix,
  qrMatrixToSvgPath,
  type KHQRCurrency,
} from "@/lib/khqr";
import { cn } from "@/lib/utils";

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
