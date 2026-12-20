import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Glass } from "@/components/rv/ui";
import {
  compactMoney,
  documentKind,
  invoiceView,
  isInvoice,
  money,
  type DB,
} from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

interface FunnelStage {
  id: string;
  label: string;
  amountUSD: number;
  count: number;
  pctOfTop: number;
  stepConversionPct: number | null;
}

/**
 * Editorial Billing Flow Funnel (Proposals → Won → Invoiced → Collected)
 * Computes conversion across RothVan's commercial document pipeline deterministically.
 */
export function BillingFlowFunnel({
  db,
  className,
}: {
  db: DB;
  className?: string;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);

  const funnel = useMemo(() => {
    let proposedUSD = 0;
    let proposedCount = 0;
    let wonUSD = 0;
    let wonCount = 0;
    let invoicedUSD = 0;
    let invoicedCount = 0;
    let collectedUSD = 0;
    let collectedCount = 0;

    for (const doc of db.invoices) {
      const kind = documentKind(doc);
      const view = invoiceView(doc, db);
      const totalUSD = Math.max(0, view.totalUSD);

      if (kind === "Quotation") {
        proposedUSD += totalUSD;
        proposedCount += 1;
        if (view.status === "Accepted") {
          wonUSD += totalUSD;
          wonCount += 1;
        }
      } else if (kind === "Agreement") {
        if (view.status === "Signed" || doc.response === "Accepted") {
          wonUSD += totalUSD;
          wonCount += 1;
        }
      } else if (isInvoice(doc) && view.status !== "Draft") {
        invoicedUSD += totalUSD;
        invoicedCount += 1;
        if (view.paidUSD > 0) {
          collectedUSD += Math.min(totalUSD, view.paidUSD);
          collectedCount += 1;
        }
      }
    }

    // Ensure funnel baseline gracefully handles studios that invoice directly without quotes
    const effectiveProposed = Math.max(proposedUSD, wonUSD, invoicedUSD);
    const effectiveWon = Math.max(wonUSD, invoicedUSD);
    const maxVal = Math.max(effectiveProposed, invoicedUSD, collectedUSD, 1);

    const pct = (num: number, den: number) =>
      den > 0 ? Math.min(100, Math.round((num / den) * 100)) : 0;

    const stages: FunnelStage[] = [
      {
        id: "proposed",
        label: "Proposed",
        amountUSD: effectiveProposed,
        count: proposedCount || invoicedCount,
        pctOfTop: Math.max(18, pct(effectiveProposed, maxVal)),
        stepConversionPct: null,
      },
      {
        id: "won",
        label: "Won",
        amountUSD: effectiveWon,
        count: wonCount || invoicedCount,
        pctOfTop: Math.max(18, pct(effectiveWon, maxVal)),
        stepConversionPct: pct(effectiveWon, effectiveProposed),
      },
      {
        id: "invoiced",
        label: "Invoiced",
        amountUSD: invoicedUSD,
        count: invoicedCount,
        pctOfTop: Math.max(18, pct(invoicedUSD, maxVal)),
        stepConversionPct: pct(invoicedUSD, effectiveWon),
      },
      {
        id: "collected",
        label: "Collected",
        amountUSD: collectedUSD,
        count: collectedCount,
        pctOfTop: Math.max(16, pct(collectedUSD, maxVal)),
        stepConversionPct: pct(collectedUSD, invoicedUSD),
      },
    ];

    const toCashPct = pct(collectedUSD, effectiveProposed);
    return { stages, toCashPct, hasData: maxVal > 1 };
  }, [db]);

  return (
    <Glass className={cn("flex flex-col justify-between", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold tracking-[-0.02em] text-foreground">
            Billing flow
          </h3>
          <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
            Proposals to cash · commercial pipeline
          </p>
        </div>
        <span className="font-num shrink-0 rounded-md border border-primary/25 bg-blue-tint px-2.5 py-1 text-[0.72rem] font-semibold text-primary">
          {privacyHidden ? "••%" : `${funnel.toCashPct}%`} to cash
        </span>
      </div>

      {!funnel.hasData ? (
        <div className="my-6 rounded-xl border border-dashed border-border px-4 py-6 text-center">
          <p className="text-xs text-muted-foreground">
            Create your first quotation or invoice to track proposal-to-cash
            conversion.
          </p>
          <Link
            to="/invoices"
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Open Documents
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {funnel.stages.map((stage, idx) => {
            const isFinal = idx === funnel.stages.length - 1;
            const barHeightPct = Math.max(24, stage.pctOfTop);
            return (
              <div
                key={stage.id}
                className="flex flex-col justify-between rounded-xl border border-border/75 bg-surface-2/50 p-3"
              >
                <div className="flex items-center justify-between gap-1 text-[0.68rem] text-muted-foreground">
                  <span className="font-num font-medium">
                    {stage.stepConversionPct !== null
                      ? `${stage.stepConversionPct}%`
                      : "100%"}
                  </span>
                  <span className="font-num opacity-75">
                    {stage.count} {stage.count === 1 ? "doc" : "docs"}
                  </span>
                </div>

                {/* Pipeline stage bar */}
                <div className="my-3 flex h-16 items-end">
                  <div
                    className={cn(
                      "relative flex w-full items-center justify-center rounded-lg border transition-[transform,background-color,border-color,color,opacity] duration-200",
                      isFinal
                        ? "border-positive bg-positive text-white shadow-xs"
                        : "border-primary/25 bg-blue-tint text-foreground",
                    )}
                    style={{ height: `${barHeightPct}%` }}
                    title={
                      privacyHidden
                        ? "Hidden"
                        : `${stage.label}: ${money(stage.amountUSD)}`
                    }
                  >
                    <span
                      className={cn(
                        "font-num truncate px-1.5 text-[0.74rem] font-bold",
                        isFinal ? "text-white" : "text-foreground",
                      )}
                    >
                      {privacyHidden ? "••••" : compactMoney(stage.amountUSD)}
                    </span>
                  </div>
                </div>

                <p className="truncate text-center text-[0.74rem] font-medium text-muted-foreground">
                  {stage.label}
                </p>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-2.5 text-[0.72rem] text-muted-foreground">
        <span>Quotation → Agreement → Invoice → Payment</span>
        <Link
          to="/invoices"
          className="inline-flex items-center gap-1 font-medium text-foreground transition-colors hover:text-primary"
        >
          Documents
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </Glass>
  );
}
