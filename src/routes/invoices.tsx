import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { BillingFlowFunnel } from "@/components/rv/BillingFlowFunnel";

const LazyClientsWorkspace = lazy(() =>
  import("@/routes/clients").then((m) => ({ default: m.ClientsWorkspace })),
);
const LazyServicesWorkspace = lazy(() =>
  import("@/routes/services").then((m) => ({ default: m.ServicesWorkspace })),
);
import { toast } from "sonner";
import { UNDO_DURATION_MS, showUndoToast } from "@/lib/undo";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  FileText,
  List,
  Plus,
  Search,
} from "lucide-react";
import {
  Btn,
  Empty,
  Glass,
  PageHeader,
  Pill,
  SlidingTabs,
  Stat,
} from "@/components/rv/ui";
import { EmptyState } from "@/components/rv/Skeletons";
import { StaggerItem } from "@/components/rv/MotionPrimitives";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { VirtualList } from "@/components/rv/VirtualList";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  EditLayoutButton,
  EditableBentoGrid,
  type BentoWidgetDef,
} from "@/components/rv/BentoGrid";
import {
  DOCUMENT_TYPES,
  compactMoney,
  convertDocument,
  deletePayment,
  documentKind,
  invoiceDeleteBlocker,
  invoiceView,
  isInvoice,
  money,
  needsFollowUp,
  recordPayment,
  reconcileProjects,
  saveDocument,
  setDB,
  shortDate,
  today,
  uid,
  useDB,
  type DocumentType,
  type Invoice,
} from "@/lib/store";
import { useRememberedFilter, useUIStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/invoices")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Invoices · RothVan Studio" },
      {
        name: "description",
        content: "Issue and track RothVan Design invoices.",
      },
      { property: "og:title", content: "Invoices · RothVan Studio" },
      {
        property: "og:description",
        content: "Issue and track RothVan Design invoices.",
      },
    ],
  }),
  component: Invoices,
  errorComponent: WorkflowRouteError,
});

const FILTERS = ["All", "Draft", "Sent", "Partial", "Paid", "Overdue"];
const INITIAL_LIMIT = 20;
const INV_VIEW_MODES: readonly ("list" | "board")[] = ["list", "board"];

function Invoices() {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const location = useLocation();
  const [billingTab, setBillingTab] = useState<
    "documents" | "clients" | "services"
  >("documents");
  useEffect(() => {
    const rawSearch =
      typeof location.searchStr === "string"
        ? location.searchStr
        : typeof window !== "undefined"
          ? window.location.search
          : "";
    const t = new URLSearchParams(rawSearch).get("tab")?.toLowerCase();
    if (t === "clients" || t === "services" || t === "documents") {
      setBillingTab(t);
    }
  }, [location.searchStr]);
  const nav = useNavigate();
  const db = useDB((d) => d);
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 180);
  const [f, setF] = useRememberedFilter<string>("inv.f", "All");
  const [kind, setKind] = useRememberedFilter<string>(
    "inv.kind",
    "All documents",
  );
  const [viewMode, setViewMode] = useRememberedFilter<"list" | "board">(
    "inv.viewMode",
    "list",
    INV_VIEW_MODES,
  );
  const [showAll, setShowAll] = useState(false);
  const [editingLayout, setEditingLayout] = useState(false);

  const rows = useMemo(
    () =>
      db.invoices
        .map((i) => ({
          i,
          v: invoiceView(i, db),
          c: db.clients.find((c) => c.id === i.clientId),
        }))
        .filter(
          (r) =>
            (kind === "All documents" || documentKind(r.i) === kind) &&
            (f === "All" ||
              (f === "Follow-up due"
                ? needsFollowUp(r.i)
                : r.v.status === f)) &&
            (r.i.no + " " + (r.c?.name ?? ""))
              .toLowerCase()
              .includes(debouncedQ.toLowerCase()),
        )
        .sort((a, b) => b.i.issue.localeCompare(a.i.issue)),
    [db, kind, f, debouncedQ],
  );

  const all = useMemo(
    () => db.invoices.filter(isInvoice).map((i) => invoiceView(i, db)),
    [db],
  );
  const outstandingUSD = all
    .filter((v) => v.status !== "Draft")
    .reduce((a, v) => a + v.balanceUSD, 0);
  const overdueUSD = all
    .filter((v) => v.status === "Overdue")
    .reduce((a, v) => a + v.balanceUSD, 0);

  const visibleRows = showAll ? rows : rows.slice(0, INITIAL_LIMIT);
  const hasMore = rows.length > INITIAL_LIMIT;

  const convertedTargetsBySource = useMemo(() => {
    const map = new Map<string, Set<DocumentType>>();
    for (const inv of db.invoices) {
      if (!inv.sourceId) continue;
      const set = map.get(inv.sourceId) ?? new Set<DocumentType>();
      set.add(documentKind(inv));
      map.set(inv.sourceId, set);
    }
    return map;
  }, [db.invoices]);

  const handleQuickPayFull = useCallback(
    (inv: Invoice, balance: number, clientName: string) => {
      const payment = {
        id: uid(),
        invoiceId: inv.id,
        date: today(),
        amount:
          inv.currency === "KHR"
            ? Math.round(balance)
            : Math.round(balance * 100) / 100,
        currency: inv.currency,
        method: "KHQR",
        reference: "Swipe / quick settle",
      };
      try {
        setDB((d) => recordPayment(d, payment));
        showUndoToast(
          `Paid ${inv.no}${clientName ? ` · ${clientName}` : ""}`,
          () => setDB((d) => deletePayment(d, payment.id)),
          { variant: "success" },
        );
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not record payment",
        );
      }
    },
    [],
  );

  const handleQuickConvert = useCallback(
    (source: Invoice, targetKind: DocumentType) => {
      const prevInvoices = db.invoices;
      const prevProjects = db.projects;
      const prevClients = db.clients;
      const sourceKind = documentKind(source);
      const updatedSource: Invoice =
        sourceKind !== "Invoice" && source.response !== "Accepted"
          ? {
              ...source,
              sent: true,
              response: "Accepted",
              confirmedOn: source.confirmedOn || today(),
            }
          : source;
      const converted = convertDocument(
        updatedSource,
        targetKind,
        db.invoices,
        today(),
        db.settings.dueDays || 28,
      );
      setDB((d) => {
        const withAccepted =
          updatedSource !== source ? saveDocument(d, updatedSource) : d;
        return saveDocument(withAccepted, converted);
      });
      toast.success(
        `Converted ${source.no} → ${converted.no} (${targetKind})`,
        {
          duration: UNDO_DURATION_MS,
          action: {
            label: "Open",
            onClick: () =>
              nav({ to: "/invoices/$id", params: { id: converted.id } }),
          },
          cancel: {
            label: "Undo",
            onClick: () =>
              setDB((d) =>
                reconcileProjects({
                  ...d,
                  invoices: prevInvoices,
                  projects: prevProjects,
                  clients: prevClients,
                }),
              ),
          },
        },
      );
    },
    [db.invoices, db.projects, db.clients, db.settings.dueDays, nav],
  );

  const handleDeleteDocument = useCallback(
    (inv: Invoice) => {
      const blocker = invoiceDeleteBlocker(db, inv.id);
      if (blocker) {
        toast.error(blocker);
        return;
      }
      const prevInvoices = db.invoices;
      const prevProjects = db.projects;
      const prevClients = db.clients;
      setDB((d) =>
        reconcileProjects({
          ...d,
          invoices: d.invoices.filter((x) => x.id !== inv.id),
        }),
      );
      showUndoToast(`Deleted ${inv.no || "document"}`, () =>
        setDB((d) =>
          reconcileProjects({
            ...d,
            invoices: prevInvoices,
            projects: prevProjects,
            clients: prevClients,
          }),
        ),
      );
    },
    [db],
  );

  const handleDuplicateDocument = useCallback(
    (inv: Invoice) => {
      const targetKind = documentKind(inv);
      const converted = convertDocument(
        inv,
        targetKind,
        db.invoices,
        today(),
        db.settings.dueDays || 28,
      );
      const {
        sourceId: _sourceId,
        response: _response,
        confirmedOn: _confirmedOn,
        ...convertedRest
      } = converted;
      const copy: Invoice = {
        ...convertedRest,
        id: uid(),
        sent: false,
      };
      setDB((d) => saveDocument(d, copy));
      showUndoToast(
        `Duplicated ${inv.no} → ${copy.no}`,
        () =>
          setDB((d) =>
            reconcileProjects({
              ...d,
              invoices: d.invoices.filter((x) => x.id !== copy.id),
            }),
          ),
        { variant: "success" },
      );
    },
    [db.invoices, db.settings.dueDays],
  );

  const widgets = useMemo<BentoWidgetDef[]>(
    () => [
      {
        id: "invOutstanding",
        title: "Outstanding",
        defaultSpan: 6,
        render: () => (
          <Glass className="h-full">
            <Stat
              label="Outstanding"
              value={privacyHidden ? "••••" : compactMoney(outstandingUSD)}
              fullValue={privacyHidden ? undefined : money(outstandingUSD)}
            />
          </Glass>
        ),
      },
      {
        id: "invOverdue",
        title: "Overdue",
        defaultSpan: 6,
        render: () => (
          <Glass delay={60} className="h-full">
            <Stat
              label="Overdue"
              tone="neg"
              value={privacyHidden ? "••••" : compactMoney(overdueUSD)}
              fullValue={privacyHidden ? undefined : money(overdueUSD)}
            />
          </Glass>
        ),
      },
      {
        id: "invLedger",
        title: "Documents list",
        defaultSpan: 12,
        render: () => (
          <Glass delay={120}>
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="search"
                  className="field pl-9"
                  aria-label="Search documents by number or client"
                  placeholder="Search number or client"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setShowAll(false);
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <SlidingTabs
                  layoutGroup="invoices-status-tabs"
                  size="xs"
                  value={f}
                  onChange={(next) => {
                    setF(next);
                    setShowAll(false);
                  }}
                  options={[
                    ...(kind === "Invoice" || kind === "All documents"
                      ? FILTERS
                      : [
                          "All",
                          "Draft",
                          "Sent",
                          "Accepted",
                          "Declined",
                          "Expired",
                          "Signed",
                          "Received",
                        ]),
                    "Follow-up due",
                  ].map((x) => ({ id: x, label: x }))}
                />
                <SlidingTabs
                  size="xs"
                  layoutGroup="invoices-view-mode"
                  value={viewMode}
                  onChange={setViewMode}
                  options={[
                    { id: "list", label: "List", icon: List },
                    { id: "board", label: "Board", icon: Columns3 },
                  ]}
                />
              </div>
            </div>
            {db.invoices.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No documents yet"
                description="Start with a quotation: once the client accepts it, convert it to an invoice in one tap, then record payments as they arrive."
                action={
                  <>
                    <Link
                      to="/invoices/$id"
                      params={{ id: "new" }}
                      search={{ kind: "Quotation" }}
                    >
                      <Btn variant="gold">
                        <Plus className="h-4 w-4" />
                        New quotation
                      </Btn>
                    </Link>
                    <Link
                      to="/invoices/$id"
                      params={{ id: "new" }}
                      search={{ kind: "Invoice" }}
                    >
                      <Btn variant="ghost">New invoice</Btn>
                    </Link>
                  </>
                }
              />
            ) : rows.length === 0 ? (
              <Empty>
                <span>No documents match the current filters.</span>
                {(f !== "All" ||
                  kind !== "All documents" ||
                  q.trim() !== "") && (
                  <button
                    type="button"
                    onClick={() => {
                      setQ("");
                      setF("All");
                      setKind("All documents");
                      setShowAll(false);
                    }}
                    className="ml-2 font-medium text-primary underline-offset-2 hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </Empty>
            ) : viewMode === "board" ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                {(
                  [
                    {
                      id: "draft",
                      title: "Draft",
                      match: (s: string) => s === "Draft",
                    },
                    {
                      id: "sent",
                      title: "Sent / Partial",
                      match: (s: string) =>
                        ["Sent", "Partial", "Signed"].includes(s),
                    },
                    {
                      id: "overdue",
                      title: "Overdue / Attention",
                      match: (s: string) =>
                        ["Overdue", "Declined", "Expired"].includes(s),
                    },
                    {
                      id: "settled",
                      title: "Paid / Accepted",
                      match: (s: string) =>
                        ["Paid", "Accepted", "Received"].includes(s),
                    },
                  ] as const
                ).map((col) => {
                  const colRows = rows.filter((r) => col.match(r.v.status));
                  const colTotalUSD = colRows.reduce(
                    (sum, r) => sum + r.v.totalUSD,
                    0,
                  );
                  return (
                    <div
                      key={col.id}
                      className="flex min-h-[200px] flex-col rounded-xl border border-border bg-muted/35 p-3"
                    >
                      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-foreground">
                            {col.title}
                          </p>
                          <p className="font-num text-[0.68rem] text-muted-foreground">
                            {privacyHidden ? "••••" : compactMoney(colTotalUSD)}
                          </p>
                        </div>
                        <span className="font-num rounded-md bg-secondary px-1.5 py-0.5 text-[0.68rem] text-muted-foreground">
                          {colRows.length}
                        </span>
                      </div>

                      {colRows.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground/80">
                          No documents
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {colRows.map(({ i, v, c }) => {
                            const overdueDetail =
                              isInvoice(i) &&
                              v.status === "Overdue" &&
                              (v.paidPct > 0 ||
                                v.paymentStatusLabel === "Pay Upon Completion")
                                ? v.paymentStatusLabel
                                : null;
                            return (
                              <Link
                                key={i.id}
                                to="/invoices/$id"
                                params={{ id: i.id }}
                                className="block rounded-lg border border-border bg-card p-2.5 transition-colors hover:border-primary/50"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-num text-xs font-semibold text-foreground">
                                    {i.no}
                                  </span>
                                  <Pill
                                    s={
                                      isInvoice(i) &&
                                      v.status !== "Draft" &&
                                      v.status !== "Overdue"
                                        ? v.paymentStatusLabel
                                        : v.status
                                    }
                                  />
                                </div>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  {documentKind(i)} · {c?.name ?? "No client"}
                                  {overdueDetail ? ` · ${overdueDetail}` : ""}
                                </p>
                                <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-xs">
                                  <span className="font-num text-[0.68rem] text-muted-foreground">
                                    {shortDate(i.due)}
                                  </span>
                                  <span className="font-num font-semibold text-foreground">
                                    {privacyHidden
                                      ? "••••"
                                      : money(v.total, i.currency)}
                                  </span>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <VirtualList
                  items={visibleRows}
                  getKey={({ i }) => i.id}
                  estimateItemHeight={78}
                  virtualizeThreshold={24}
                  maxContainerHeight={580}
                  className="space-y-1.5"
                  renderItem={({ i, v, c }, idx) => {
                    const kindName = documentKind(i);
                    const canPayFull =
                      isInvoice(i) && v.balance > 0.01 && v.status !== "Draft";
                    const existingTargets = convertedTargetsBySource.get(i.id);
                    const conversionTarget: DocumentType | null =
                      kindName === "Quotation" &&
                      !existingTargets?.has("Invoice")
                        ? "Invoice"
                        : kindName === "Agreement" &&
                            !existingTargets?.has("Invoice")
                          ? "Invoice"
                          : kindName === "Invoice" &&
                              !existingTargets?.has("Delivery note")
                            ? "Delivery note"
                            : null;
                    const secondaryTarget: DocumentType | null =
                      kindName === "Quotation" &&
                      !existingTargets?.has("Agreement")
                        ? "Agreement"
                        : null;
                    return (
                      <StaggerItem index={idx}>
                        <SwipeRow
                          onPrimary={
                            canPayFull
                              ? () =>
                                  handleQuickPayFull(
                                    i,
                                    v.balance,
                                    c?.name ?? "",
                                  )
                              : undefined
                          }
                          primaryLabel="Pay"
                          onEdit={() =>
                            nav({ to: "/invoices/$id", params: { id: i.id } })
                          }
                          onDuplicate={() => handleDuplicateDocument(i)}
                          onDelete={() => handleDeleteDocument(i)}
                        >
                          <div className="flex flex-col gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-3 transition-colors hover:bg-muted/70 sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between sm:gap-2">
                            <Link
                              to="/invoices/$id"
                              params={{ id: i.id }}
                              className="min-w-0 flex-1"
                            >
                              <p className="font-num truncate text-sm font-medium text-foreground">
                                {i.no}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {kindName} · {c?.name ?? "No client"} ·{" "}
                                {kindName === "Quotation"
                                  ? "valid until"
                                  : "due"}{" "}
                                {shortDate(i.due)}
                                {isInvoice(i) &&
                                v.status === "Overdue" &&
                                (v.paidPct > 0 ||
                                  v.paymentStatusLabel ===
                                    "Pay Upon Completion")
                                  ? ` · ${v.paymentStatusLabel}`
                                  : ""}
                              </p>
                              {needsFollowUp(i) && (
                                <p className="text-xs text-primary">
                                  Follow-up due {shortDate(i.followUp ?? "")}
                                </p>
                              )}
                            </Link>
                            <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 sm:w-auto sm:justify-end sm:gap-2.5 sm:border-t-0 sm:pt-0">
                              <Link
                                to="/invoices/$id"
                                params={{ id: i.id }}
                                className="text-right"
                              >
                                <p className="font-num text-sm">
                                  {privacyHidden
                                    ? "••••"
                                    : money(v.total, i.currency)}
                                </p>
                                {v.balance > 0 && v.status !== "Draft" && (
                                  <p className="text-xs text-muted-foreground tabular-nums">
                                    {privacyHidden
                                      ? "••••"
                                      : `${money(v.balance, i.currency)} due`}
                                  </p>
                                )}
                              </Link>
                              <Pill
                                s={
                                  isInvoice(i) &&
                                  v.status !== "Draft" &&
                                  v.status !== "Overdue"
                                    ? v.paymentStatusLabel
                                    : v.status
                                }
                              />
                              {canPayFull && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQuickPayFull(
                                      i,
                                      v.balance,
                                      c?.name ?? "",
                                    )
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg border border-positive/45 bg-positive/15 px-3 text-xs font-semibold text-positive transition-colors hover:bg-positive hover:text-white active:scale-95 sm:min-h-[34px] sm:px-2.5"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Pay</span>
                                </button>
                              )}
                              {secondaryTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQuickConvert(i, secondaryTarget)
                                  }
                                  className="hidden min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45 hover:text-primary active:scale-95 sm:inline-flex sm:min-h-[34px]"
                                >
                                  <span>→ Agreement</span>
                                </button>
                              )}
                              {conversionTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQuickConvert(i, conversionTarget)
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg border border-primary/45 bg-primary/15 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground active:scale-95 sm:min-h-[34px] sm:px-2.5"
                                >
                                  <span>
                                    →{" "}
                                    {conversionTarget === "Delivery note"
                                      ? "Delivery"
                                      : conversionTarget}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        </SwipeRow>
                      </StaggerItem>
                    );
                  }}
                />
                {hasMore && (
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                    <span>
                      Showing {visibleRows.length} of {rows.length} documents
                    </span>
                    <Btn
                      type="button"
                      onClick={() => setShowAll((s) => !s)}
                      className="px-3.5 py-1.5 text-xs"
                    >
                      {showAll ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          Hide ({rows.length - INITIAL_LIMIT})
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          Show all ({rows.length})
                        </>
                      )}
                    </Btn>
                  </div>
                )}
              </>
            )}
          </Glass>
        ),
      },
    ],
    [
      db.invoices.length,
      outstandingUSD,
      overdueUSD,
      q,
      kind,
      setKind,
      f,
      setF,
      viewMode,
      setViewMode,
      rows,
      visibleRows,
      hasMore,
      showAll,
      convertedTargetsBySource,
      handleQuickPayFull,
      handleQuickConvert,
      handleDuplicateDocument,
      handleDeleteDocument,
      privacyHidden,
      nav,
    ],
  );

  if (path !== "/invoices") return <Outlet />;

  return (
    <>
      <PageHeader
        title="Billing"
        subtitle="Clients, services, quotations, agreements, and invoices"
        owner={db.settings.ownerName}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SlidingTabs
              size="sm"
              layoutGroup="billing-hub-tabs"
              value={billingTab}
              onChange={setBillingTab}
              options={[
                { id: "documents", label: "Documents" },
                { id: "clients", label: `Clients (${db.clients.length})` },
                { id: "services", label: `Services (${db.services.length})` },
              ]}
            />
            {billingTab === "documents" && (
              <>
                <EditLayoutButton
                  editing={editingLayout}
                  onToggle={() => setEditingLayout((e) => !e)}
                />
                <Link
                  to="/invoices/$id"
                  params={{ id: "new" }}
                  search={{
                    kind:
                      kind === "All documents"
                        ? "Invoice"
                        : (kind as (typeof DOCUMENT_TYPES)[number]),
                  }}
                >
                  <Btn variant="gold">
                    <Plus className="h-4 w-4" />
                    New {kind === "All documents" ? "invoice" : kind.toLowerCase()}
                  </Btn>
                </Link>
              </>
            )}
          </div>
        }
      />

      {billingTab === "clients" ? (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-muted-foreground">
              Loading clients…
            </div>
          }
        >
          <LazyClientsWorkspace embedded />
        </Suspense>
      ) : billingTab === "services" ? (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-muted-foreground">
              Loading services…
            </div>
          }
        >
          <LazyServicesWorkspace embedded />
        </Suspense>
      ) : (
        <>
          <div className="mb-4">
            <BillingFlowFunnel db={db} />
          </div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <SlidingTabs
              layoutGroup="invoices-kind-tabs"
              value={kind}
              onChange={(next) => {
                setKind(next);
                setF("All");
                setShowAll(false);
              }}
              options={["All documents", ...DOCUMENT_TYPES].map((k) => ({
                id: k,
                label: k,
              }))}
            />
            <span className="font-num text-xs text-muted-foreground">
              {rows.length} {rows.length === 1 ? "document" : "documents"}
            </span>
          </div>

          <EditableBentoGrid
            pageKey="invoices"
            widgets={widgets}
            editing={editingLayout}
            onToggleEditing={() => setEditingLayout((e) => !e)}
            onDoneEditing={() => setEditingLayout(false)}
          />
        </>
      )}
    </>
  );
}
