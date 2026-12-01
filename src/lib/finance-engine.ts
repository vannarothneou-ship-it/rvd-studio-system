import {
  addMinor,
  convertMinorCurrency,
  fromMinorUnits,
  safeExchangeRate,
  subtractMinor,
  sumMinor,
  toMinorUnits,
} from "@/lib/money";
import {
  addDays,
  expenseAccount,
  invoiceView,
  isInvoice,
  isLinkedPaymentStudioIncome,
  previousMonth,
  today,
  workspaceBalances,
  type Account,
  type Currency,
  type DB,
  type Expense,
  type RecurrencePattern,
} from "@/lib/store";

export type FinanceScope = "Personal" | "Studio" | "Combined";

export interface FinanceTraceItem {
  id: string;
  date: string;
  scope: Account | "Transfer";
  kind: "income" | "payment" | "expense" | "transfer-in" | "transfer-out";
  label: string;
  accountLabel: string;
  amountUSD: number;
  usdMinor: number;
  rawAmount: number;
  currency: Currency;
  note?: string;
}

export interface AccountBalanceSummary {
  key: string;
  scope: Account;
  name: string;
  inflowsUSD: number;
  outflowsUSD: number;
  transfersInUSD: number;
  transfersOutUSD: number;
  balanceUSD: number;
  balanceMinor: number;
  txCount: number;
  traceItems: FinanceTraceItem[];
}

export interface ReceivablesAgeingBucket {
  id: "current" | "1-30" | "31-60" | "61+";
  label: string;
  amountUSD: number;
  amountMinor: number;
  count: number;
}

export interface ReceivablesAgeingItem {
  invoiceId: string;
  no: string;
  clientId: string;
  clientName: string;
  due: string;
  daysOverdue: number;
  bucket: ReceivablesAgeingBucket["id"];
  balanceUSD: number;
  balanceMinor: number;
}

export interface ReceivablesAgeingResult {
  asOfDate: string;
  totalOpenARUSD: number;
  totalOverdueARUSD: number;
  openCount: number;
  overdueCount: number;
  buckets: ReceivablesAgeingBucket[];
  items: ReceivablesAgeingItem[];
}

export interface ProjectProfitabilityRow {
  projectId: string;
  code: string;
  name: string;
  clientName: string;
  status: string;
  quoteUSD: number;
  invoicedUSD: number;
  collectedUSD: number;
  directCostUSD: number;
  netCollectedProfitUSD: number;
  netInvoicedProfitUSD: number;
  marginPct: number | null;
  unbilledQuoteUSD: number;
  costCount: number;
  traceItems: FinanceTraceItem[];
}

export interface ClientConcentrationRow {
  clientId: string;
  clientName: string;
  billedUSD: number;
  billedSharePct: number;
  openARUSD: number;
  openARSharePct: number;
  invoiceCount: number;
}

export interface ClientConcentrationResult {
  totalBilledUSD: number;
  totalOpenARUSD: number;
  topBilledClient: ClientConcentrationRow | null;
  topOpenArClient: ClientConcentrationRow | null;
  flagged: boolean;
  thresholdPct: number;
  flagReason: string | null;
  clients: ClientConcentrationRow[];
}

export interface ScopeRunwayMetric {
  scope: FinanceScope;
  liquidBalanceUSD: number;
  avgMonthlyInUSD: number;
  avgMonthlyOutUSD: number;
  avgMonthlyNetUSD: number;
  grossBurnRunwayMonths: number | null;
  netBurnRunwayMonths: number | null;
  statusLabel: string;
  trailingMonths: string[];
}

export interface RecurringExpenseItem {
  id: string;
  expenseId: string;
  label: string;
  category: string;
  account: Account;
  vendor: string;
  cadence: Exclude<RecurrencePattern, "none">;
  source: "tagged" | "detected";
  amountUSD: number;
  monthlyEquivalentUSD: number;
  lastDate: string;
  nextExpectedDate: string;
  occurrences: number;
}

export interface RecurringExpensesSummary {
  scope: FinanceScope;
  monthlyTotalUSD: number;
  annualizedTotalUSD: number;
  items: RecurringExpenseItem[];
}

export interface ForecastMonthRow {
  month: string;
  label: string;
  baselineInUSD: number;
  scheduledArUSD: number;
  totalProjectedInUSD: number;
  projectedOutUSD: number;
  reserveSetAsideUSD: number;
  projectedNetUSD: number;
  endingBalanceUSD: number;
  isEstimate: true;
}

export interface ForecastCalculationInput {
  label: string;
  value: string;
  detail: string;
}

export interface ThreeMonthForecastResult {
  scope: FinanceScope;
  isEstimate: true;
  startingBalanceUSD: number;
  endingBalance3MoUSD: number;
  totalProjectedInUSD: number;
  totalProjectedOutUSD: number;
  totalReserveEstimateUSD: number;
  reservePct: number;
  months: ForecastMonthRow[];
  calculationSummary: string;
  calculationInputs: ForecastCalculationInput[];
  assumptions: string[];
}

export interface ScopeTraceAudit {
  scope: FinanceScope;
  inflowsUSD: number;
  outflowsUSD: number;
  netTransferDeltaUSD: number;
  liquidBalanceUSD: number;
  items: FinanceTraceItem[];
}

function recordToUsdMinor(
  rec: {
    amount: number;
    currency: Currency;
    exchangeRate?: number | undefined;
    usdAmount?: number | undefined;
  },
  fallbackRate: number,
): number {
  if (typeof rec.usdAmount === "number" && Number.isFinite(rec.usdAmount)) {
    return toMinorUnits(rec.usdAmount, "USD");
  }
  const rate = safeExchangeRate(rec.exchangeRate ?? fallbackRate);
  const rawMinor = toMinorUnits(rec.amount, rec.currency);
  return convertMinorCurrency(rawMinor, rec.currency, "USD", rate);
}

export function normalizeAccountBucketName(
  scope: Account,
  rawMethod?: string,
): string {
  const clean = (rawMethod ?? "").trim();
  const low = clean.toLowerCase();
  if (scope === "Personal") {
    if (!low || low === "debit" || low === "aba" || low === "bank") {
      return "Debit";
    }
    if (low === "credit" || low === "card") return "Credit";
    if (low === "cash" || low === "khqr" || low === "wing") return "Cash";
    return clean;
  }
  if (
    !low ||
    low === "bank transfer" ||
    low === "bank" ||
    low === "aba" ||
    low === "acleda"
  ) {
    return "Bank transfer";
  }
  if (low === "khqr") return "KHQR";
  if (low === "wing") return "Wing";
  if (low === "cash") return "Cash";
  return clean;
}

function diffIsoDays(laterIso: string, earlierIso: string): number {
  const a = Date.parse(laterIso.slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(earlierIso.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((a - b) / 86_400_000);
}

function addMonthsYm(ym: string, offset: number): string {
  const [y, m] = ym.split("-").map(Number);
  const baseY = y || new Date().getUTCFullYear();
  const baseM = (m || new Date().getUTCMonth() + 1) - 1;
  return new Date(Date.UTC(baseY, baseM + offset, 1)).toISOString().slice(0, 7);
}

function trailingMonthKeys(refDate: string, count: number): string[] {
  const anchorYm = /^\d{4}-\d{2}/.test(refDate)
    ? refDate.slice(0, 7)
    : today().slice(0, 7);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(addMonthsYm(anchorYm, -i));
  }
  return out;
}

export function buildAccountBalances(
  db: DB,
  scopeFilter: FinanceScope = "Combined",
): AccountBalanceSummary[] {
  const r = safeExchangeRate(db.settings.khrRate);
  interface MutableAcc {
    key: string;
    scope: Account;
    name: string;
    inflowsMinor: number;
    outflowsMinor: number;
    transfersInMinor: number;
    transfersOutMinor: number;
    txCount: number;
    traceItems: FinanceTraceItem[];
  }
  const map = new Map<string, MutableAcc>();
  const ensure = (scope: Account, rawName: string): MutableAcc => {
    const name = normalizeAccountBucketName(scope, rawName);
    const key = `${scope}:${name}`;
    let cur = map.get(key);
    if (!cur) {
      cur = {
        key,
        scope,
        name,
        inflowsMinor: 0,
        outflowsMinor: 0,
        transfersInMinor: 0,
        transfersOutMinor: 0,
        txCount: 0,
        traceItems: [],
      };
      map.set(key, cur);
    }
    return cur;
  };

  if (scopeFilter === "Personal" || scopeFilter === "Combined") {
    ensure("Personal", "Debit");
    ensure("Personal", "Credit");
    ensure("Personal", "Cash");
  }
  if (scopeFilter === "Studio" || scopeFilter === "Combined") {
    ensure("Studio", "Bank transfer");
    ensure("Studio", "KHQR");
    ensure("Studio", "Cash");
  }

  for (const inc of db.personalIncome ?? []) {
    const acc = ensure("Personal", inc.accountMethod || "Debit");
    const usdMinor = recordToUsdMinor(inc, r);
    acc.inflowsMinor = addMinor(acc.inflowsMinor, usdMinor);
    acc.txCount += 1;
    acc.traceItems.push({
      id: `pinc:${inc.id}`,
      date: inc.date,
      scope: "Personal",
      kind: "income",
      label: inc.description || inc.source,
      accountLabel: acc.name,
      amountUSD: fromMinorUnits(usdMinor, "USD"),
      usdMinor,
      rawAmount: inc.amount,
      currency: inc.currency,
    });
  }

  const invoiceIds = new Set(db.invoices.filter(isInvoice).map((i) => i.id));
  for (const pay of db.payments) {
    if (!invoiceIds.has(pay.invoiceId)) continue;
    const inv = db.invoices.find((i) => i.id === pay.invoiceId);
    const acc = ensure("Studio", pay.method || "Bank transfer");
    const usdMinor = recordToUsdMinor(pay, r);
    acc.inflowsMinor = addMinor(acc.inflowsMinor, usdMinor);
    acc.txCount += 1;
    acc.traceItems.push({
      id: `pay:${pay.id}`,
      date: pay.date,
      scope: "Studio",
      kind: "payment",
      label: `${inv?.no ?? "Invoice"} payment`,
      accountLabel: acc.name,
      amountUSD: fromMinorUnits(usdMinor, "USD"),
      usdMinor,
      rawAmount: pay.amount,
      currency: pay.currency,
      ...(pay.reference ? { note: pay.reference } : {}),
    });
  }

  const paymentIds = new Set(db.payments.map((p) => p.id));
  for (const si of db.studioIncome ?? []) {
    if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
    const acc = ensure(
      "Studio",
      si.accountMethod || si.method || "Bank transfer",
    );
    const usdMinor = recordToUsdMinor(si, r);
    acc.inflowsMinor = addMinor(acc.inflowsMinor, usdMinor);
    acc.txCount += 1;
    acc.traceItems.push({
      id: `sinc:${si.id}`,
      date: si.date,
      scope: "Studio",
      kind: "income",
      label: si.description || si.source,
      accountLabel: acc.name,
      amountUSD: fromMinorUnits(usdMinor, "USD"),
      usdMinor,
      rawAmount: si.amount,
      currency: si.currency,
    });
  }

  for (const exp of db.expenses) {
    const scope = expenseAccount(exp);
    const acc = ensure(
      scope,
      exp.vendor || (scope === "Personal" ? "Debit" : "Bank transfer"),
    );
    const usdMinor = recordToUsdMinor(exp, r);
    acc.outflowsMinor = addMinor(acc.outflowsMinor, usdMinor);
    acc.txCount += 1;
    acc.traceItems.push({
      id: `exp:${exp.id}`,
      date: exp.date,
      scope,
      kind: "expense",
      label: exp.description || exp.category,
      accountLabel: acc.name,
      amountUSD: -fromMinorUnits(usdMinor, "USD"),
      usdMinor: -usdMinor,
      rawAmount: exp.amount,
      currency: exp.currency,
    });
  }

  for (const tr of db.transfers ?? []) {
    const usdMinor = recordToUsdMinor(tr, r);
    const fromAcc = ensure(tr.fromScope, tr.fromAccount);
    const toAcc = ensure(tr.toScope, tr.toAccount);

    fromAcc.transfersOutMinor = addMinor(fromAcc.transfersOutMinor, usdMinor);
    fromAcc.txCount += 1;
    fromAcc.traceItems.push({
      id: `tr-out:${tr.id}`,
      date: tr.date,
      scope: "Transfer",
      kind: "transfer-out",
      label: `Transfer → ${toAcc.scope} ${toAcc.name}`,
      accountLabel: fromAcc.name,
      amountUSD: -fromMinorUnits(usdMinor, "USD"),
      usdMinor: -usdMinor,
      rawAmount: tr.amount,
      currency: tr.currency,
      ...(tr.note ? { note: tr.note } : {}),
    });

    toAcc.transfersInMinor = addMinor(toAcc.transfersInMinor, usdMinor);
    toAcc.txCount += 1;
    toAcc.traceItems.push({
      id: `tr-in:${tr.id}`,
      date: tr.date,
      scope: "Transfer",
      kind: "transfer-in",
      label: `Transfer ← ${fromAcc.scope} ${fromAcc.name}`,
      accountLabel: toAcc.name,
      amountUSD: fromMinorUnits(usdMinor, "USD"),
      usdMinor,
      rawAmount: tr.amount,
      currency: tr.currency,
      ...(tr.note ? { note: tr.note } : {}),
    });
  }

  return Array.from(map.values())
    .filter((a) => scopeFilter === "Combined" || a.scope === scopeFilter)
    .map((a) => {
      const balanceMinor = subtractMinor(
        addMinor(a.inflowsMinor, a.transfersInMinor),
        addMinor(a.outflowsMinor, a.transfersOutMinor),
      );
      return {
        key: a.key,
        scope: a.scope,
        name: a.name,
        inflowsUSD: fromMinorUnits(a.inflowsMinor, "USD"),
        outflowsUSD: fromMinorUnits(a.outflowsMinor, "USD"),
        transfersInUSD: fromMinorUnits(a.transfersInMinor, "USD"),
        transfersOutUSD: fromMinorUnits(a.transfersOutMinor, "USD"),
        balanceUSD: fromMinorUnits(balanceMinor, "USD"),
        balanceMinor,
        txCount: a.txCount,
        traceItems: [...a.traceItems].sort((x, y) =>
          y.date.localeCompare(x.date),
        ),
      };
    })
    .sort((a, b) => {
      if (a.scope !== b.scope) return a.scope === "Studio" ? -1 : 1;
      return Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor);
    });
}

export function buildReceivablesAgeing(
  db: DB,
  refDate = today(),
): ReceivablesAgeingResult {
  const bucketTotals: Record<
    ReceivablesAgeingBucket["id"],
    { minor: number; count: number; label: string }
  > = {
    current: { minor: 0, count: 0, label: "Current" },
    "1-30": { minor: 0, count: 0, label: "1–30d" },
    "31-60": { minor: 0, count: 0, label: "31–60d" },
    "61+": { minor: 0, count: 0, label: "61+d" },
  };
  const items: ReceivablesAgeingItem[] = [];

  for (const inv of db.invoices) {
    if (!isInvoice(inv)) continue;
    const view = invoiceView(inv, db);
    if (view.status === "Draft" || view.balanceUSD <= 0.005) continue;

    const daysOverdue = inv.due
      ? Math.max(0, diffIsoDays(refDate, inv.due))
      : 0;
    const bucket: ReceivablesAgeingBucket["id"] =
      daysOverdue <= 0
        ? "current"
        : daysOverdue <= 30
          ? "1-30"
          : daysOverdue <= 60
            ? "31-60"
            : "61+";

    const balanceMinor = toMinorUnits(view.balanceUSD, "USD");
    bucketTotals[bucket].minor = addMinor(
      bucketTotals[bucket].minor,
      balanceMinor,
    );
    bucketTotals[bucket].count += 1;

    const client = db.clients.find((c) => c.id === inv.clientId);
    items.push({
      invoiceId: inv.id,
      no: inv.no,
      clientId: inv.clientId,
      clientName: client?.name ?? "Unknown client",
      due: inv.due || inv.issue,
      daysOverdue,
      bucket,
      balanceUSD: fromMinorUnits(balanceMinor, "USD"),
      balanceMinor,
    });
  }

  items.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || b.balanceMinor - a.balanceMinor,
  );

  const buckets: ReceivablesAgeingBucket[] = (
    ["current", "1-30", "31-60", "61+"] as const
  ).map((id) => ({
    id,
    label: bucketTotals[id].label,
    amountUSD: fromMinorUnits(bucketTotals[id].minor, "USD"),
    amountMinor: bucketTotals[id].minor,
    count: bucketTotals[id].count,
  }));

  const totalOpenMinor = sumMinor(buckets.map((b) => b.amountMinor));
  const totalOverdueMinor = sumMinor(
    buckets.filter((b) => b.id !== "current").map((b) => b.amountMinor),
  );
  const overdueCount = buckets
    .filter((b) => b.id !== "current")
    .reduce((s, b) => s + b.count, 0);

  return {
    asOfDate: refDate,
    totalOpenARUSD: fromMinorUnits(totalOpenMinor, "USD"),
    totalOverdueARUSD: fromMinorUnits(totalOverdueMinor, "USD"),
    openCount: items.length,
    overdueCount,
    buckets,
    items,
  };
}

export function buildProjectProfitability(db: DB): ProjectProfitabilityRow[] {
  const r = safeExchangeRate(db.settings.khrRate);
  const rows: ProjectProfitabilityRow[] = [];

  for (const proj of db.projects) {
    const client = db.clients.find((c) => c.id === proj.clientId);
    const traceItems: FinanceTraceItem[] = [];

    let invoicedMinor = 0;
    let collectedMinor = 0;

    for (const inv of db.invoices) {
      if (!isInvoice(inv) || inv.projectId !== proj.id) continue;
      const view = invoiceView(inv, db);
      if (view.status === "Draft") continue;
      invoicedMinor = addMinor(
        invoicedMinor,
        toMinorUnits(view.totalUSD, "USD"),
      );
      collectedMinor = addMinor(
        collectedMinor,
        toMinorUnits(view.paidUSD, "USD"),
      );
      if (view.paidUSD > 0) {
        traceItems.push({
          id: `proj-inv:${inv.id}`,
          date: inv.issue,
          scope: "Studio",
          kind: "payment",
          label: `${inv.no} collected`,
          accountLabel: "Invoice",
          amountUSD: view.paidUSD,
          usdMinor: toMinorUnits(view.paidUSD, "USD"),
          rawAmount: view.paidUSD,
          currency: "USD",
        });
      }
    }

    const paymentIds = new Set(db.payments.map((p) => p.id));
    for (const si of db.studioIncome ?? []) {
      if (si.projectId !== proj.id) continue;
      if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
      const minor = recordToUsdMinor(si, r);
      collectedMinor = addMinor(collectedMinor, minor);
      traceItems.push({
        id: `proj-sinc:${si.id}`,
        date: si.date,
        scope: "Studio",
        kind: "income",
        label: si.description || si.source,
        accountLabel: si.accountMethod || "Bank",
        amountUSD: fromMinorUnits(minor, "USD"),
        usdMinor: minor,
        rawAmount: si.amount,
        currency: si.currency,
      });
    }

    let directCostMinor = 0;
    let costCount = 0;
    for (const exp of db.expenses) {
      if (expenseAccount(exp) !== "Studio" || exp.projectId !== proj.id) {
        continue;
      }
      const minor = recordToUsdMinor(exp, r);
      directCostMinor = addMinor(directCostMinor, minor);
      costCount += 1;
      traceItems.push({
        id: `proj-exp:${exp.id}`,
        date: exp.date,
        scope: "Studio",
        kind: "expense",
        label: exp.description || exp.category,
        accountLabel: exp.vendor || "Studio",
        amountUSD: -fromMinorUnits(minor, "USD"),
        usdMinor: -minor,
        rawAmount: exp.amount,
        currency: exp.currency,
      });
    }

    const quoteMinor = toMinorUnits(proj.quote, "USD");
    const netCollectedMinor = subtractMinor(collectedMinor, directCostMinor);
    const netInvoicedMinor = subtractMinor(invoicedMinor, directCostMinor);
    const denomMinor =
      collectedMinor > 0
        ? collectedMinor
        : invoicedMinor > 0
          ? invoicedMinor
          : 0;
    const numMinor = collectedMinor > 0 ? netCollectedMinor : netInvoicedMinor;
    const marginPct =
      denomMinor > 0 ? Math.round((numMinor / denomMinor) * 100) : null;
    const unbilledMinor = Math.max(0, subtractMinor(quoteMinor, invoicedMinor));

    rows.push({
      projectId: proj.id,
      code: proj.code,
      name: proj.name,
      clientName: client?.name ?? "—",
      status: proj.status,
      quoteUSD: fromMinorUnits(quoteMinor, "USD"),
      invoicedUSD: fromMinorUnits(invoicedMinor, "USD"),
      collectedUSD: fromMinorUnits(collectedMinor, "USD"),
      directCostUSD: fromMinorUnits(directCostMinor, "USD"),
      netCollectedProfitUSD: fromMinorUnits(netCollectedMinor, "USD"),
      netInvoicedProfitUSD: fromMinorUnits(netInvoicedMinor, "USD"),
      marginPct,
      unbilledQuoteUSD: fromMinorUnits(unbilledMinor, "USD"),
      costCount,
      traceItems: traceItems.sort((a, b) => b.date.localeCompare(a.date)),
    });
  }

  return rows.sort(
    (a, b) =>
      b.collectedUSD +
      b.invoicedUSD +
      b.quoteUSD -
      (a.collectedUSD + a.invoicedUSD + a.quoteUSD),
  );
}

export function buildClientConcentration(
  db: DB,
  thresholdPct = 40,
): ClientConcentrationResult {
  const byClient = new Map<
    string,
    {
      clientId: string;
      clientName: string;
      billedMinor: number;
      openArMinor: number;
      invoiceCount: number;
    }
  >();

  for (const inv of db.invoices) {
    if (!isInvoice(inv) || !inv.clientId) continue;
    const view = invoiceView(inv, db);
    if (view.status === "Draft") continue;
    const client = db.clients.find((c) => c.id === inv.clientId);
    const cur = byClient.get(inv.clientId) ?? {
      clientId: inv.clientId,
      clientName: client?.name ?? "Unknown client",
      billedMinor: 0,
      openArMinor: 0,
      invoiceCount: 0,
    };
    cur.billedMinor = addMinor(
      cur.billedMinor,
      toMinorUnits(view.totalUSD, "USD"),
    );
    cur.openArMinor = addMinor(
      cur.openArMinor,
      toMinorUnits(view.balanceUSD, "USD"),
    );
    cur.invoiceCount += 1;
    byClient.set(inv.clientId, cur);
  }

  const totalBilledMinor = sumMinor(
    Array.from(byClient.values()).map((c) => c.billedMinor),
  );
  const totalOpenArMinor = sumMinor(
    Array.from(byClient.values()).map((c) => c.openArMinor),
  );

  const clients: ClientConcentrationRow[] = Array.from(byClient.values())
    .map((c) => ({
      clientId: c.clientId,
      clientName: c.clientName,
      billedUSD: fromMinorUnits(c.billedMinor, "USD"),
      billedSharePct:
        totalBilledMinor > 0
          ? Math.round((c.billedMinor / totalBilledMinor) * 100)
          : 0,
      openARUSD: fromMinorUnits(c.openArMinor, "USD"),
      openARSharePct:
        totalOpenArMinor > 0
          ? Math.round((c.openArMinor / totalOpenArMinor) * 100)
          : 0,
      invoiceCount: c.invoiceCount,
    }))
    .sort((a, b) => b.billedUSD - a.billedUSD || b.openARUSD - a.openARUSD);

  const topBilledClient = clients[0] ?? null;
  const topOpenArClient =
    [...clients]
      .filter((c) => c.openARUSD > 0)
      .sort((a, b) => b.openARUSD - a.openARUSD)[0] ?? null;

  const billedFlag =
    clients.length >= 2 &&
    Boolean(topBilledClient && topBilledClient.billedSharePct >= thresholdPct);
  const arFlag =
    Boolean(
      topOpenArClient &&
      topOpenArClient.openARSharePct >= thresholdPct &&
      totalOpenArMinor > 0 &&
      clients.filter((c) => c.openARUSD > 0).length >= 2,
    ) ||
    Boolean(
      clients.length === 1 && topBilledClient && topBilledClient.billedUSD > 0,
    );

  const flagged = billedFlag || arFlag;
  let flagReason: string | null = null;
  if (clients.length === 1 && topBilledClient) {
    flagReason = `100% of studio billing (${topBilledClient.clientName}) relies on a single client.`;
  } else if (arFlag && topOpenArClient) {
    flagReason = `${topOpenArClient.clientName} holds ${topOpenArClient.openARSharePct}% of open receivables ($${topOpenArClient.openARUSD.toFixed(0)}).`;
  } else if (billedFlag && topBilledClient) {
    flagReason = `${topBilledClient.clientName} accounts for ${topBilledClient.billedSharePct}% of total studio billing.`;
  }

  return {
    totalBilledUSD: fromMinorUnits(totalBilledMinor, "USD"),
    totalOpenARUSD: fromMinorUnits(totalOpenArMinor, "USD"),
    topBilledClient,
    topOpenArClient,
    flagged,
    thresholdPct,
    flagReason,
    clients,
  };
}

function scopeMonthlyStats(
  db: DB,
  scope: FinanceScope,
  trailingMonths: string[],
): { avgInMinor: number; avgOutMinor: number } {
  const r = safeExchangeRate(db.settings.khrRate);
  const monthSet = new Set(trailingMonths);
  const activeCount = Math.max(1, trailingMonths.length);

  let inMinor = 0;
  let outMinor = 0;

  if (scope === "Personal" || scope === "Combined") {
    for (const inc of db.personalIncome ?? []) {
      if (monthSet.has(inc.date.slice(0, 7))) {
        inMinor = addMinor(inMinor, recordToUsdMinor(inc, r));
      }
    }
  }

  if (scope === "Studio" || scope === "Combined") {
    const invIds = new Set(db.invoices.filter(isInvoice).map((i) => i.id));
    for (const pay of db.payments) {
      if (invIds.has(pay.invoiceId) && monthSet.has(pay.date.slice(0, 7))) {
        inMinor = addMinor(inMinor, recordToUsdMinor(pay, r));
      }
    }
    const paymentIds = new Set(db.payments.map((p) => p.id));
    for (const si of db.studioIncome ?? []) {
      if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
      if (monthSet.has(si.date.slice(0, 7))) {
        inMinor = addMinor(inMinor, recordToUsdMinor(si, r));
      }
    }
  }

  for (const exp of db.expenses) {
    const acc = expenseAccount(exp);
    if (scope !== "Combined" && acc !== scope) continue;
    if (monthSet.has(exp.date.slice(0, 7))) {
      outMinor = addMinor(outMinor, recordToUsdMinor(exp, r));
    }
  }

  return {
    avgInMinor: Math.round(inMinor / activeCount),
    avgOutMinor: Math.round(outMinor / activeCount),
  };
}

export function buildRunwayMetrics(
  db: DB,
  refDate = today(),
): Record<FinanceScope, ScopeRunwayMetric> {
  const bal = workspaceBalances(db, refDate.slice(0, 7));
  const trailing = trailingMonthKeys(refDate, 3);

  const computeFor = (
    scope: FinanceScope,
    liquidBalanceUSD: number,
  ): ScopeRunwayMetric => {
    const liquidMinor = toMinorUnits(liquidBalanceUSD, "USD");
    const { avgInMinor, avgOutMinor } = scopeMonthlyStats(db, scope, trailing);
    const avgNetMinor = subtractMinor(avgInMinor, avgOutMinor);
    const netBurnMinor = Math.max(0, subtractMinor(avgOutMinor, avgInMinor));

    const grossBurnRunwayMonths =
      avgOutMinor > 0 && liquidMinor > 0
        ? Math.round((liquidMinor / avgOutMinor) * 10) / 10
        : null;
    const netBurnRunwayMonths =
      netBurnMinor > 0 && liquidMinor > 0
        ? Math.round((liquidMinor / netBurnMinor) * 10) / 10
        : null;

    const statusLabel =
      liquidMinor <= 0
        ? "No positive cash buffer"
        : avgNetMinor >= 0
          ? "Self-funding (net positive)"
          : netBurnRunwayMonths !== null
            ? `~${netBurnRunwayMonths} mo net runway (est.)`
            : "Estimate";

    return {
      scope,
      liquidBalanceUSD: fromMinorUnits(liquidMinor, "USD"),
      avgMonthlyInUSD: fromMinorUnits(avgInMinor, "USD"),
      avgMonthlyOutUSD: fromMinorUnits(avgOutMinor, "USD"),
      avgMonthlyNetUSD: fromMinorUnits(avgNetMinor, "USD"),
      grossBurnRunwayMonths,
      netBurnRunwayMonths,
      statusLabel,
      trailingMonths: trailing,
    };
  };

  return {
    Personal: computeFor("Personal", bal.personalBalance),
    Studio: computeFor("Studio", bal.studioBalance),
    Combined: computeFor("Combined", bal.combinedBalance),
  };
}

function monthlyEquivalentMinor(
  usdMinor: number,
  cadence: Exclude<RecurrencePattern, "none">,
): number {
  if (cadence === "daily") return Math.round(usdMinor * 30);
  if (cadence === "weekly") return Math.round(usdMinor * 4.33);
  if (cadence === "yearly") return Math.round(usdMinor / 12);
  return usdMinor;
}

function nextRecurringDate(
  lastDate: string,
  cadence: Exclude<RecurrencePattern, "none">,
  refDate: string,
): string {
  let cursor = /^\d{4}-\d{2}-\d{2}$/.test(lastDate) ? lastDate : refDate;
  const step = (d: string): string => {
    if (cadence === "daily") return addDays(d, 1);
    if (cadence === "weekly") return addDays(d, 7);
    const [y, m, day] = d.split("-").map(Number);
    const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, day || 1));
    if (cadence === "monthly") dt.setUTCMonth(dt.getUTCMonth() + 1);
    else dt.setUTCFullYear(dt.getUTCFullYear() + 1);
    return dt.toISOString().slice(0, 10);
  };
  let guard = 0;
  while (cursor <= refDate && guard < 48) {
    cursor = step(cursor);
    guard += 1;
  }
  return cursor;
}

export function detectRecurringExpenses(
  db: DB,
  scope: FinanceScope = "Combined",
  refDate = today(),
): RecurringExpensesSummary {
  const r = safeExchangeRate(db.settings.khrRate);
  const scopedExpenses = db.expenses
    .filter((e) => {
      const acc = expenseAccount(e);
      return scope === "Combined" || acc === scope;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const taggedKeys = new Set<string>();
  const taggedGroups = new Map<
    string,
    { latest: Expense; count: number; minor: number }
  >();
  const untaggedGroups = new Map<
    string,
    { expenses: Expense[]; months: Set<string> }
  >();

  const makeKey = (e: Expense) => {
    const acc = expenseAccount(e);
    const label = (e.description || e.category || e.vendor || "expense")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    return `${acc}:${e.category.toLowerCase()}:${label}`;
  };

  for (const e of scopedExpenses) {
    const key = makeKey(e);
    if (e.recurrence && e.recurrence !== "none") {
      taggedKeys.add(key);
      const prev = taggedGroups.get(key);
      const minor = recordToUsdMinor(e, r);
      if (!prev) {
        taggedGroups.set(key, { latest: e, count: 1, minor });
      } else {
        prev.count += 1;
      }
      continue;
    }

    const cur = untaggedGroups.get(key) ?? {
      expenses: [],
      months: new Set<string>(),
    };
    cur.expenses.push(e);
    if (/^\d{4}-\d{2}/.test(e.date)) {
      cur.months.add(e.date.slice(0, 7));
    }
    untaggedGroups.set(key, cur);
  }

  const items: RecurringExpenseItem[] = [];

  for (const [key, grp] of taggedGroups.entries()) {
    const e = grp.latest;
    const cadence = (
      e.recurrence && e.recurrence !== "none" ? e.recurrence : "monthly"
    ) as Exclude<RecurrencePattern, "none">;
    const eqMinor = monthlyEquivalentMinor(grp.minor, cadence);
    items.push({
      id: `rec-tag:${key}`,
      expenseId: e.id,
      label: e.description || e.category,
      category: e.category,
      account: expenseAccount(e),
      vendor: e.vendor || "",
      cadence,
      source: "tagged",
      amountUSD: fromMinorUnits(grp.minor, "USD"),
      monthlyEquivalentUSD: fromMinorUnits(eqMinor, "USD"),
      lastDate: e.date,
      nextExpectedDate: nextRecurringDate(e.date, cadence, refDate),
      occurrences: grp.count,
    });
  }

  for (const [key, grp] of untaggedGroups.entries()) {
    if (taggedKeys.has(key) || grp.months.size < 2 || grp.expenses.length < 2) {
      continue;
    }
    const minors = grp.expenses.map((e) => recordToUsdMinor(e, r));
    const sortedMinors = [...minors].sort((a, b) => a - b);
    const median = sortedMinors[Math.floor(sortedMinors.length / 2)] ?? 0;
    if (median <= 0) continue;
    const consistent = minors.every(
      (m) => Math.abs(m - median) <= Math.max(100, median * 0.25),
    );
    if (!consistent) continue;

    const latest = grp.expenses[0]!;
    const latestMinor = recordToUsdMinor(latest, r);
    items.push({
      id: `rec-det:${key}`,
      expenseId: latest.id,
      label: latest.description || latest.category,
      category: latest.category,
      account: expenseAccount(latest),
      vendor: latest.vendor || "",
      cadence: "monthly",
      source: "detected",
      amountUSD: fromMinorUnits(latestMinor, "USD"),
      monthlyEquivalentUSD: fromMinorUnits(latestMinor, "USD"),
      lastDate: latest.date,
      nextExpectedDate: nextRecurringDate(latest.date, "monthly", refDate),
      occurrences: grp.expenses.length,
    });
  }

  items.sort((a, b) => b.monthlyEquivalentUSD - a.monthlyEquivalentUSD);

  const monthlyMinor = sumMinor(
    items.map((i) => toMinorUnits(i.monthlyEquivalentUSD, "USD")),
  );

  return {
    scope,
    monthlyTotalUSD: fromMinorUnits(monthlyMinor, "USD"),
    annualizedTotalUSD: fromMinorUnits(monthlyMinor * 12, "USD"),
    items,
  };
}

export function buildThreeMonthCashForecast(
  db: DB,
  scope: FinanceScope,
  refDate = today(),
): ThreeMonthForecastResult {
  const bal = workspaceBalances(db, refDate.slice(0, 7));
  const startingBalanceUSD =
    scope === "Personal"
      ? bal.personalBalance
      : scope === "Studio"
        ? bal.studioBalance
        : bal.combinedBalance;
  const startingMinor = toMinorUnits(startingBalanceUSD, "USD");

  const trailingMonths = trailingMonthKeys(refDate, 3);
  const { avgInMinor, avgOutMinor } = scopeMonthlyStats(
    db,
    scope,
    trailingMonths,
  );
  const recurring = detectRecurringExpenses(db, scope, refDate);
  const recurringMinor = toMinorUnits(recurring.monthlyTotalUSD, "USD");
  const rate = safeExchangeRate(db.settings.khrRate);
  let scheduledRecurringOutMinor = 0;
  let scheduledRecurringInMinor = 0;
  for (const re of db.recurringEntries ?? []) {
    if (!re.active) continue;
    if (scope !== "Combined" && re.scope !== scope) continue;
    const usdMinor = recordToUsdMinor(
      { amount: re.amount, currency: re.currency, exchangeRate: rate },
      rate,
    );
    const eqMinor = monthlyEquivalentMinor(usdMinor, re.cadence);
    if (re.kind === "expense") {
      scheduledRecurringOutMinor = addMinor(
        scheduledRecurringOutMinor,
        eqMinor,
      );
    } else {
      scheduledRecurringInMinor = addMinor(scheduledRecurringInMinor, eqMinor);
    }
  }

  // Use trailing average burn, but floor by known monthly recurring commitments so subscriptions aren't understated.
  const baselineOutMinor = Math.max(
    avgOutMinor,
    recurringMinor,
    scheduledRecurringOutMinor,
  );
  const baselineInMinor = Math.max(avgInMinor, scheduledRecurringInMinor);

  const rawReservePct = Number(db.settings.planningReservePct);
  const reservePct =
    scope === "Personal"
      ? 0
      : Number.isFinite(rawReservePct) && rawReservePct > 0
        ? Math.min(50, rawReservePct)
        : 0;

  const forecastMonths = [1, 2, 3].map((offset) =>
    addMonthsYm(refDate.slice(0, 7), offset),
  );
  const dueArByMonthMinor = new Map<string, number>();
  let overdueArMinor = 0;

  if (scope === "Studio" || scope === "Combined") {
    const ageing = buildReceivablesAgeing(db, refDate);
    for (const item of ageing.items) {
      if (item.daysOverdue > 0) {
        overdueArMinor = addMinor(overdueArMinor, item.balanceMinor);
      } else {
        const ym = item.due.slice(0, 7);
        const targetYm = forecastMonths.includes(ym) ? ym : forecastMonths[0]!;
        dueArByMonthMinor.set(
          targetYm,
          addMinor(dueArByMonthMinor.get(targetYm) ?? 0, item.balanceMinor),
        );
      }
    }
  }

  // Conservative 70% weighting on currently overdue A/R landing in Month 1
  const weightedOverdueM1Minor = Math.round(overdueArMinor * 0.7);

  let runningMinor = startingMinor;
  let totalInMinor = 0;
  let totalOutMinor = 0;
  let totalReserveMinor = 0;

  const months: ForecastMonthRow[] = forecastMonths.map((ym, idx) => {
    const dt = new Date(ym + "-01T00:00:00Z");
    const label = dt.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });

    const scheduledArMinor = addMinor(
      dueArByMonthMinor.get(ym) ?? 0,
      idx === 0 ? weightedOverdueM1Minor : 0,
    );
    const projectedInMinor = addMinor(baselineInMinor, scheduledArMinor);
    const projectedOutMinor = baselineOutMinor;

    // Studio reserve applies only to positive net cash flow if Studio scope is included
    let studioNetPositiveForReserveMinor = 0;
    if (scope === "Studio") {
      studioNetPositiveForReserveMinor = Math.max(
        0,
        subtractMinor(projectedInMinor, projectedOutMinor),
      );
    } else if (scope === "Combined") {
      const studioStats = scopeMonthlyStats(db, "Studio", trailingMonths);
      const studioIn = addMinor(studioStats.avgInMinor, scheduledArMinor);
      studioNetPositiveForReserveMinor = Math.max(
        0,
        subtractMinor(studioIn, studioStats.avgOutMinor),
      );
    }

    const reserveSetAsideMinor =
      reservePct > 0 && studioNetPositiveForReserveMinor > 0
        ? Math.round((studioNetPositiveForReserveMinor * reservePct) / 100)
        : 0;

    const netMinor = subtractMinor(
      projectedInMinor,
      addMinor(projectedOutMinor, reserveSetAsideMinor),
    );
    runningMinor = addMinor(runningMinor, netMinor);

    totalInMinor = addMinor(totalInMinor, projectedInMinor);
    totalOutMinor = addMinor(totalOutMinor, projectedOutMinor);
    totalReserveMinor = addMinor(totalReserveMinor, reserveSetAsideMinor);

    return {
      month: ym,
      label,
      baselineInUSD: fromMinorUnits(baselineInMinor, "USD"),
      scheduledArUSD: fromMinorUnits(scheduledArMinor, "USD"),
      totalProjectedInUSD: fromMinorUnits(projectedInMinor, "USD"),
      projectedOutUSD: fromMinorUnits(projectedOutMinor, "USD"),
      reserveSetAsideUSD: fromMinorUnits(reserveSetAsideMinor, "USD"),
      projectedNetUSD: fromMinorUnits(netMinor, "USD"),
      endingBalanceUSD: fromMinorUnits(runningMinor, "USD"),
      isEstimate: true,
    };
  });

  const calculationInputs: ForecastCalculationInput[] = [
    {
      label: "Starting liquid balance",
      value: `$${fromMinorUnits(startingMinor, "USD").toFixed(2)}`,
      detail: `${scope} balance including transfers`,
    },
    {
      label: `Trailing 3-mo avg inflow (${trailingMonths.join(", ")})`,
      value: `$${fromMinorUnits(avgInMinor, "USD").toFixed(2)}/mo`,
      detail:
        scope === "Personal"
          ? "Personal income entries ÷ 3 months"
          : scope === "Studio"
            ? "Invoice payments + Studio income ÷ 3 months"
            : "Studio + Personal inflows ÷ 3 months (internal transfers excluded)",
    },
    {
      label: "Baseline monthly outflow",
      value: `$${fromMinorUnits(baselineOutMinor, "USD").toFixed(2)}/mo`,
      detail: `max(3-mo avg spend $${fromMinorUnits(avgOutMinor, "USD").toFixed(2)}, recurring bills $${recurring.monthlyTotalUSD.toFixed(2)})`,
    },
  ];

  if (scope !== "Personal") {
    calculationInputs.push({
      label: "Open A/R weighted into M+1..M+3",
      value: `$${fromMinorUnits(sumMinor([weightedOverdueM1Minor, ...Array.from(dueArByMonthMinor.values())]), "USD").toFixed(2)}`,
      detail: `70% of overdue A/R ($${fromMinorUnits(overdueArMinor, "USD").toFixed(2)}) placed in M+1 + 100% of future due invoices in due month`,
    });
    calculationInputs.push({
      label: "Studio Set-Aside % reserve (estimate)",
      value: `${reservePct}% ($${fromMinorUnits(totalReserveMinor, "USD").toFixed(2)} over 3 mo)`,
      detail: "Applied only when projected Studio monthly net cash flow > $0",
    });
  }

  return {
    scope,
    isEstimate: true,
    startingBalanceUSD: fromMinorUnits(startingMinor, "USD"),
    endingBalance3MoUSD: fromMinorUnits(runningMinor, "USD"),
    totalProjectedInUSD: fromMinorUnits(totalInMinor, "USD"),
    totalProjectedOutUSD: fromMinorUnits(totalOutMinor, "USD"),
    totalReserveEstimateUSD: fromMinorUnits(totalReserveMinor, "USD"),
    reservePct,
    months,
    calculationSummary:
      scope === "Personal"
        ? `Estimate starts from your $${fromMinorUnits(startingMinor, "USD").toFixed(0)} Personal balance, adds your 3-month average Personal income ($${fromMinorUnits(avgInMinor, "USD").toFixed(0)}/mo), and subtracts max(3-month average spending, recurring bills) ($${fromMinorUnits(baselineOutMinor, "USD").toFixed(0)}/mo).`
        : `Estimate starts from $${fromMinorUnits(startingMinor, "USD").toFixed(0)}, projects 3-month average cash inflows + due A/R (overdue weighted 70% in M+1), subtracts max(3-month avg costs, recurring commitments) ($${fromMinorUnits(baselineOutMinor, "USD").toFixed(0)}/mo), and deducts your ${reservePct}% Studio reserve estimate on positive net months.`,
    calculationInputs,
    assumptions: [
      "All forecast numbers are internal estimates derived strictly from logged RothVan Ledger records.",
      "Internal account transfers move cash between accounts without creating phantom income or expense.",
      scope === "Personal"
        ? "Personal forecast never includes Studio client invoices or Studio operating costs."
        : "Overdue receivables are weighted at 70% in Month 1 to avoid over-optimistic cash assumptions.",
    ],
  };
}

export function buildScopeSummaryTrace(
  db: DB,
  scope: FinanceScope,
  refDate = today(),
): ScopeTraceAudit {
  const r = safeExchangeRate(db.settings.khrRate);
  const items: FinanceTraceItem[] = [];
  let inflowsMinor = 0;
  let outflowsMinor = 0;
  let netTransferMinor = 0;

  if (scope === "Personal" || scope === "Combined") {
    for (const inc of db.personalIncome ?? []) {
      const m = recordToUsdMinor(inc, r);
      inflowsMinor = addMinor(inflowsMinor, m);
      items.push({
        id: `pinc:${inc.id}`,
        date: inc.date,
        scope: "Personal",
        kind: "income",
        label: inc.description || inc.source,
        accountLabel: normalizeAccountBucketName(
          "Personal",
          inc.accountMethod || "Debit",
        ),
        amountUSD: fromMinorUnits(m, "USD"),
        usdMinor: m,
        rawAmount: inc.amount,
        currency: inc.currency,
      });
    }
  }

  if (scope === "Studio" || scope === "Combined") {
    const invIds = new Set(db.invoices.filter(isInvoice).map((i) => i.id));
    for (const pay of db.payments) {
      if (!invIds.has(pay.invoiceId)) continue;
      const inv = db.invoices.find((i) => i.id === pay.invoiceId);
      const m = recordToUsdMinor(pay, r);
      inflowsMinor = addMinor(inflowsMinor, m);
      items.push({
        id: `pay:${pay.id}`,
        date: pay.date,
        scope: "Studio",
        kind: "payment",
        label: `${inv?.no ?? "Invoice"} payment`,
        accountLabel: normalizeAccountBucketName("Studio", pay.method),
        amountUSD: fromMinorUnits(m, "USD"),
        usdMinor: m,
        rawAmount: pay.amount,
        currency: pay.currency,
      });
    }
    const paymentIds = new Set(db.payments.map((p) => p.id));
    for (const si of db.studioIncome ?? []) {
      if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
      const m = recordToUsdMinor(si, r);
      inflowsMinor = addMinor(inflowsMinor, m);
      items.push({
        id: `sinc:${si.id}`,
        date: si.date,
        scope: "Studio",
        kind: "income",
        label: si.description || si.source,
        accountLabel: normalizeAccountBucketName(
          "Studio",
          si.accountMethod || si.method,
        ),
        amountUSD: fromMinorUnits(m, "USD"),
        usdMinor: m,
        rawAmount: si.amount,
        currency: si.currency,
      });
    }
  }

  for (const exp of db.expenses) {
    const acc = expenseAccount(exp);
    if (scope !== "Combined" && acc !== scope) continue;
    const m = recordToUsdMinor(exp, r);
    outflowsMinor = addMinor(outflowsMinor, m);
    items.push({
      id: `exp:${exp.id}`,
      date: exp.date,
      scope: acc,
      kind: "expense",
      label: exp.description || exp.category,
      accountLabel: normalizeAccountBucketName(acc, exp.vendor),
      amountUSD: -fromMinorUnits(m, "USD"),
      usdMinor: -m,
      rawAmount: exp.amount,
      currency: exp.currency,
    });
  }

  for (const tr of db.transfers ?? []) {
    const m = recordToUsdMinor(tr, r);
    if (scope === "Combined") {
      items.push({
        id: `tr:${tr.id}`,
        date: tr.date,
        scope: "Transfer",
        kind: "transfer-in",
        label: `${tr.fromScope} ${tr.fromAccount} → ${tr.toScope} ${tr.toAccount}`,
        accountLabel: "Internal ($0 net)",
        amountUSD: 0,
        usdMinor: 0,
        rawAmount: tr.amount,
        currency: tr.currency,
        ...(tr.note ? { note: tr.note } : {}),
      });
      continue;
    }

    if (tr.fromScope !== tr.toScope) {
      if (tr.fromScope === scope) {
        netTransferMinor = subtractMinor(netTransferMinor, m);
        items.push({
          id: `tr-out:${tr.id}`,
          date: tr.date,
          scope: "Transfer",
          kind: "transfer-out",
          label: `Transfer out → ${tr.toScope} ${tr.toAccount}`,
          accountLabel: tr.fromAccount,
          amountUSD: -fromMinorUnits(m, "USD"),
          usdMinor: -m,
          rawAmount: tr.amount,
          currency: tr.currency,
          ...(tr.note ? { note: tr.note } : {}),
        });
      } else if (tr.toScope === scope) {
        netTransferMinor = addMinor(netTransferMinor, m);
        items.push({
          id: `tr-in:${tr.id}`,
          date: tr.date,
          scope: "Transfer",
          kind: "transfer-in",
          label: `Transfer in ← ${tr.fromScope} ${tr.fromAccount}`,
          accountLabel: tr.toAccount,
          amountUSD: fromMinorUnits(m, "USD"),
          usdMinor: m,
          rawAmount: tr.amount,
          currency: tr.currency,
          ...(tr.note ? { note: tr.note } : {}),
        });
      }
    }
  }

  const bal = workspaceBalances(db, refDate.slice(0, 7));
  const liquidBalanceUSD =
    scope === "Personal"
      ? bal.personalBalance
      : scope === "Studio"
        ? bal.studioBalance
        : bal.combinedBalance;

  return {
    scope,
    inflowsUSD: fromMinorUnits(inflowsMinor, "USD"),
    outflowsUSD: fromMinorUnits(outflowsMinor, "USD"),
    netTransferDeltaUSD: fromMinorUnits(netTransferMinor, "USD"),
    liquidBalanceUSD,
    items: items.sort((a, b) => b.date.localeCompare(a.date)),
  };
}

export function previousAnchorMonth(refDate = today()): string {
  return previousMonth(refDate.slice(0, 7));
}
