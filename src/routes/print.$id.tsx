import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { InvoiceDoc } from "@/components/rv/InvoiceDoc";
import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import { shareDocument } from "@/lib/doc-share";
import { invoiceView, useDB } from "@/lib/store";
import { Btn } from "@/components/rv/ui";

export const Route = createFileRoute("/print/$id")({
  head: () => ({
    meta: [
      { title: "Print document · RothVan Studio" },
      {
        name: "description",
        content:
          "Printable RothVan Studio quotations, agreements, invoices and delivery notes.",
      },
      { property: "og:title", content: "Print document · RothVan Studio" },
      {
        property: "og:description",
        content: "Print your studio documents on A4.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrintPage,
  errorComponent: WorkflowRouteError,
});

function PrintPage() {
  const { id } = Route.useParams();
  const db = useDB((d) => d);
  const inv = db.invoices.find((i) => i.id === id);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pagesHeight, setPagesHeight] = useState(1123);

  useEffect(() => {
    if (inv) {
      document.title = inv.no;
    }
  }, [inv]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const update = () => {
      const w = wrap.clientWidth;
      const nextScale = w < 810 ? Math.max(0.32, Math.min(1, w / 794)) : 1;
      setScale(nextScale);
      if (pagesRef.current) {
        setPagesHeight(pagesRef.current.scrollHeight);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    if (pagesRef.current) ro.observe(pagesRef.current);
    return () => ro.disconnect();
  }, [inv]);

  if (!inv) return <p className="p-10">Document not found.</p>;
  const clientName = db.clients.find((c) => c.id === inv.clientId)?.name ?? "";
  const view = invoiceView(inv, db);

  return (
    <div className="flex min-h-screen flex-col items-center gap-4 bg-surface-sunken px-2 py-4 sm:gap-6 sm:px-4 sm:py-6 print:block print:min-h-0 print:bg-white print:p-0">
      <div className="no-print flex flex-wrap items-center justify-center gap-2">
        <Link
          to="/invoices/$id"
          params={{ id }}
          className="ios-tap inline-flex min-h-[44px] items-center justify-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary sm:min-h-[40px]"
        >
          ← Back
        </Link>
        <Btn
          type="button"
          onClick={() => void shareDocument(inv, clientName, view)}
        >
          <Share2 className="h-4 w-4" />
          Share
        </Btn>
        <Btn variant="gold" onClick={() => window.print()}>
          Print / Save PDF
        </Btn>
      </div>
      <div
        ref={wrapRef}
        className="w-full max-w-[794px] overflow-x-hidden print:max-w-none print:overflow-visible"
      >
        <div
          className="print:!h-auto"
          style={
            scale < 1 ? { height: Math.ceil(pagesHeight * scale) } : undefined
          }
        >
          <div
            ref={pagesRef}
            style={
              scale < 1
                ? {
                    transform: `scale(${scale})`,
                    transformOrigin: "top left",
                    width: 794,
                  }
                : undefined
            }
            className="flex flex-col gap-6 [&_.paper]:shadow-2xl print:!w-auto print:!transform-none print:gap-0"
          >
            <InvoiceDoc inv={inv} db={db} />
          </div>
        </div>
      </div>
    </div>
  );
}
