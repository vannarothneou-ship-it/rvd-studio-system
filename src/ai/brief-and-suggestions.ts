import {
  addDays,
  documentKind,
  expenseAccount,
  invoiceTotals,
  invoiceView,
  isInvoice,
  isLinkedPaymentStudioIncome,
  money,
  normalizeWorkStage,
  recordToUSD,
  safeKhrRate,
  shortDate,
  today,
  type DB,
} from "@/lib/store";
import { computeCentralIntelligence } from "@/lib/ai-central-engine";
import { getCarOdoStatus, getDueReminders } from "@/lib/reminders";
import { getCambodiaHolidays } from "@/lib/kh-holidays";
import type {
  DailyBriefReport,
  DraftRequest,
  DraftResult,
  SmartSuggestion,
  WeeklyReviewReport,
} from "./types";

/**
 * Pure deterministic Daily Brief (all metrics computed from DB).
 */
export function buildDailyBrief(
  db: DB,
  refDate: string = today(),
): DailyBriefReport {
  const snap = computeCentralIntelligence(db, refDate);
  const rate = safeKhrRate(db.settings.khrRate);
  const dueReminders = getDueReminders(db.reminders ?? [], refDate);
  const todaySpendUSD = db.expenses
    .filter((e) => e.date === refDate)
    .reduce((sum, e) => sum + recordToUSD(e, rate), 0);

  const dueTodayWork = (db.workTasks ?? []).filter(
    (t) =>
      normalizeWorkStage(t.status) !== "Completed" &&
      t.dueDate &&
      t.dueDate <= refDate,
  );
  const dueTodayInvoices = db.invoices.filter((inv) => {
    if (!isInvoice(inv) || !inv.due) return false;
    const v = invoiceView(inv, db);
    return v.status !== "Draft" && v.balance > 0.01 && inv.due <= refDate;
  });

  const odoRem = (db.reminders ?? [])
    .filter((r) => r.category === "car-odo" && (r.odoKm ?? 0) > 0)
    .map((r) => ({ rem: r, status: getCarOdoStatus(r) }))
    .find(
      (x) => x.status && (x.status.isDueByKm || x.status.isApproachingByKm),
    );

  const priorities: DailyBriefReport["priorities"] = [];

  if (snap.overdueInvoiceCount > 0) {
    priorities.push({
      id: "p-overdue",
      label: `Collect ${snap.overdueInvoiceCount} overdue invoice${snap.overdueInvoiceCount === 1 ? "" : "s"}`,
      detail: `${money(snap.overdueARUSD)} awaiting payment${snap.overdueClientNames.length ? ` (${snap.overdueClientNames.slice(0, 2).join(", ")})` : ""}.`,
      severity: "critical",
      to: "/invoices",
    });
  }

  if (dueTodayWork.length > 0) {
    const first = dueTodayWork[0]!;
    priorities.push({
      id: "p-work",
      label: `${dueTodayWork.length} deliverable${dueTodayWork.length === 1 ? "" : "s"} due`,
      detail: `${first.projectName || first.company} · ${first.title}`,
      severity: "warn",
      to: "/work",
    });
  }

  if (odoRem?.status) {
    priorities.push({
      id: "p-odo",
      label: odoRem.rem.title,
      detail: odoRem.status.label,
      severity: odoRem.status.isDueByKm ? "critical" : "warn",
      to: "/calendar",
    });
  } else if (dueReminders.length > 0) {
    const first = dueReminders[0]!;
    priorities.push({
      id: "p-rem",
      label: first.reminder.title,
      detail: `Scheduled ${shortDate(first.occurrenceDate)}`,
      severity: first.daysUntil === 0 ? "warn" : "info",
      to: "/calendar",
    });
  }

  const dueTodayCount =
    dueTodayWork.length +
    dueTodayInvoices.length +
    dueReminders.filter((r) => r.daysUntil === 0).length;

  const headline =
    priorities.length === 0
      ? `Clear runway today — ${snap.activeWorkCount} active work item${snap.activeWorkCount === 1 ? "" : "s"} and no overdue A/R.`
      : `${priorities.length} focus item${priorities.length === 1 ? "" : "s"} for ${shortDate(refDate)} · Liquid net ${money(snap.netWorthLiquidUSD)}.`;

  return {
    refDate,
    headline,
    priorities: priorities.slice(0, 3),
    metrics: {
      dueTodayCount,
      overdueInvoiceCount: snap.overdueInvoiceCount,
      overdueARUSD: Math.round(snap.overdueARUSD * 100) / 100,
      todaySpendUSD: Math.round(todaySpendUSD * 100) / 100,
      activeWorkCount: snap.activeWorkCount,
      ...(odoRem?.status ? { carOdoAlert: odoRem.status.label } : {}),
    },
  };
}

/**
 * Pure deterministic 7-day trailing + 7-day forward Weekly Review.
 */
export function buildWeeklyReview(
  db: DB,
  refDate: string = today(),
): WeeklyReviewReport {
  const startDate = addDays(refDate, -6);
  const endDate = refDate;
  const nextWeekEnd = addDays(refDate, 7);
  const rate = safeKhrRate(db.settings.khrRate);
  const snap = computeCentralIntelligence(db, refDate);

  let collectedUSD = 0;
  const invIds = new Set(db.invoices.filter(isInvoice).map((i) => i.id));
  for (const p of db.payments) {
    if (!invIds.has(p.invoiceId)) continue;
    if (p.date >= startDate && p.date <= endDate) {
      collectedUSD += recordToUSD(p, rate);
    }
  }
  const paymentIds = new Set(db.payments.map((p) => p.id));
  for (const s of db.studioIncome ?? []) {
    if (isLinkedPaymentStudioIncome(s, paymentIds)) continue;
    if (s.date >= startDate && s.date <= endDate) {
      collectedUSD += recordToUSD(s, rate);
    }
  }

  let studioSpendUSD = 0;
  let personalSpendUSD = 0;
  for (const e of db.expenses) {
    if (e.date < startDate || e.date > endDate) continue;
    const usd = recordToUSD(e, rate);
    if (expenseAccount(e) === "Studio") studioSpendUSD += usd;
    else personalSpendUSD += usd;
  }

  const tasksCompletedCount = (db.workTasks ?? []).filter(
    (t) =>
      normalizeWorkStage(t.status) === "Completed" &&
      t.completedDate >= startDate &&
      t.completedDate <= endDate,
  ).length;

  const invoicesIssuedCount = db.invoices.filter(
    (i) => i.issue >= startDate && i.issue <= endDate,
  ).length;

  const upcomingTasks = (db.workTasks ?? []).filter(
    (t) =>
      normalizeWorkStage(t.status) !== "Completed" &&
      t.dueDate >= refDate &&
      t.dueDate <= nextWeekEnd,
  ).length;
  const upcomingRem = getDueReminders(db.reminders ?? [], refDate).filter(
    (r) => r.daysUntil <= 7,
  ).length;
  const upcomingHolidays = getCambodiaHolidays(
    Number(refDate.slice(0, 4)) || 2026,
  ).filter((h) => h.date >= refDate && h.date <= nextWeekEnd);

  const upcoming7dCount = upcomingTasks + upcomingRem + upcomingHolidays.length;

  const highlights: string[] = [
    `Collected ${money(collectedUSD)} in studio revenue across the past 7 days.`,
    `Spent ${money(personalSpendUSD)} personal and ${money(studioSpendUSD)} studio this week.`,
    `Completed ${tasksCompletedCount} work deliverable${tasksCompletedCount === 1 ? "" : "s"} and issued ${invoicesIssuedCount} document${invoicesIssuedCount === 1 ? "" : "s"}.`,
  ];

  if (upcomingHolidays[0]) {
    highlights.push(
      `Upcoming Cambodia holiday: ${upcomingHolidays[0].title} on ${shortDate(upcomingHolidays[0].date)}.`,
    );
  } else if (snap.overdueARUSD > 0) {
    highlights.push(
      `${money(snap.overdueARUSD)} remains overdue across ${snap.overdueInvoiceCount} invoice${snap.overdueInvoiceCount === 1 ? "" : "s"}.`,
    );
  }

  const headline = `7-day net studio cash flow ${money(collectedUSD - studioSpendUSD, "USD", true)} · ${upcoming7dCount} item${upcoming7dCount === 1 ? "" : "s"} coming up next week.`;

  return {
    startDate,
    endDate,
    headline,
    highlights,
    metrics: {
      collectedUSD: Math.round(collectedUSD * 100) / 100,
      studioSpendUSD: Math.round(studioSpendUSD * 100) / 100,
      personalSpendUSD: Math.round(personalSpendUSD * 100) / 100,
      tasksCompletedCount,
      invoicesIssuedCount,
      upcoming7dCount,
      overdueARUSD: Math.round(snap.overdueARUSD * 100) / 100,
    },
  };
}

/**
 * Quiet, high-signal context suggestions (max 4).
 */
export function computeSmartSuggestions(
  db: DB,
  refDate: string = today(),
): SmartSuggestion[] {
  const snap = computeCentralIntelligence(db, refDate);
  const out: SmartSuggestion[] = [];
  const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));

  // 1. Accepted quotation waiting to become an invoice
  const convertedIds = new Set(
    db.invoices
      .filter((i) => isInvoice(i) && i.sourceId)
      .map((i) => i.sourceId!),
  );
  const readyQuote = db.invoices.find(
    (doc) =>
      (documentKind(doc) === "Quotation" ||
        documentKind(doc) === "Agreement") &&
      doc.response === "Accepted" &&
      !convertedIds.has(doc.id),
  );
  if (readyQuote) {
    const cname = clientMap.get(readyQuote.clientId) ?? "Client";
    const total = invoiceTotals(readyQuote).total;
    out.push({
      id: `sug-conv-${readyQuote.id}`,
      priority: "high",
      area: "Studio",
      title: `Convert ${readyQuote.no} (${cname}) to invoice`,
      detail: `Accepted ${documentKind(readyQuote).toLowerCase()} for ${money(total, readyQuote.currency)} is ready to bill.`,
      metric: money(total, readyQuote.currency),
      actionLabel: "Documents",
      to: "/invoices",
    });
  }

  // 2. Overdue invoice reminder
  if (snap.overdueInvoiceCount > 0) {
    out.push({
      id: "sug-overdue",
      priority: "high",
      area: "Studio",
      title: `Follow up ${snap.overdueInvoiceCount} overdue invoice${snap.overdueInvoiceCount === 1 ? "" : "s"}`,
      detail: `${money(snap.overdueARUSD)} outstanding — open invoice to draft a polite KHQR reminder.`,
      metric: money(snap.overdueARUSD),
      actionLabel: "Invoices",
      to: "/invoices",
    });
  }

  // 3. Budget watch (>85% or over)
  const watchCat = snap.categoryPace.find((c) => c.limitUSD > 0 && c.pct >= 85);
  if (watchCat) {
    out.push({
      id: `sug-bud-${watchCat.category}`,
      priority: watchCat.pct >= 100 ? "high" : "medium",
      area: "Cash",
      title: `${watchCat.category} at ${watchCat.pct}% of monthly limit`,
      detail: `${money(watchCat.spentUSD)} spent of ${money(watchCat.limitUSD)} limit.`,
      metric: `${watchCat.pct}%`,
      actionLabel: "Personal",
      to: "/personal",
    });
  }

  // 4. Car ODO check
  const dueOdo = (db.reminders ?? []).find((r) => {
    const st = getCarOdoStatus(r);
    return st && (st.isDueByKm || st.isApproachingByKm);
  });
  if (dueOdo) {
    const st = getCarOdoStatus(dueOdo)!;
    out.push({
      id: `sug-odo-${dueOdo.id}`,
      priority: st.isDueByKm ? "high" : "medium",
      area: "Life",
      title: dueOdo.title,
      detail: st.label,
      metric: "ODO",
      actionLabel: "Calendar",
      to: "/calendar",
    });
  }

  return out.slice(0, 4);
}

/**
 * Deterministic Studio Draft Assistant (instant local templates; Gemini can optionally polish via /api/ai).
 */
export function buildLocalDraft(
  req: DraftRequest,
  db: DB,
  refDate: string = today(),
): DraftResult {
  const studio = db.settings.businessName || "RothVan Design";
  const bankLabel = db.settings.abaName
    ? `${db.settings.abaName}${db.settings.abaNumber ? ` (${db.settings.abaNumber})` : ""}`
    : "our studio bank account";
  const client = req.clientName?.trim() || "Client";
  const project = req.projectName?.trim() || "your project";
  const docNo = req.docNo?.trim() || "";
  const due = req.dueDate
    ? shortDate(req.dueDate)
    : shortDate(addDays(refDate, 14));
  const amount = req.balanceFormatted || req.amountFormatted || "";
  const hasBakong = Boolean(db.settings.bakongAccountId?.trim());

  switch (req.kind) {
    case "invoice-notes": {
      const payChannel = hasBakong
        ? `Scan the KHQR code on this invoice or transfer to ${bankLabel}.`
        : `Please settle via ${bankLabel} or KHQR.`;
      const text = `Thank you for partnering with ${studio}. Please remit ${amount ? `${amount} ` : ""}by ${due}. ${payChannel} Include ${docNo || "the invoice number"} in the transfer note.`;
      return { text, source: "local" };
    }

    case "quotation-notes": {
      const text = `Prepared for ${client} (${project}). Proposal valid until ${due}. 50% deposit confirms production start; remaining 50% due upon final file handover. Includes up to 2 focused revision rounds per milestone.`;
      return { text, source: "local" };
    }

    case "agreement-clauses": {
      const text = `1. Scope & Revisions: Covers ${project} deliverables listed above with up to 2 revision rounds per stage; extra requests are billed per studio rate card.\n2. Schedule & Feedback: Client feedback within 3 business days keeps the delivery timeline on track.\n3. Payment & Rights: 50% deposit initiates work. Full commercial usage rights transfer to ${client} upon final settlement.`;
      return { text, source: "local" };
    }

    case "payment-reminder": {
      const text = `Hi ${client}, friendly reminder from ${studio} regarding ${docNo || "invoice"}${amount ? ` (${amount} balance)` : ""} due ${due}. ${hasBakong ? "You can scan the Bakong KHQR on the invoice link anytime." : "Please let us know once transfer is sent."} Thank you!`;
      return { text, source: "local" };
    }

    case "follow-up-message": {
      const text = `Hi ${client}, checking in from ${studio} on ${docNo ? `proposal ${docNo}` : "our quotation"} for ${project}. Let me know if you'd like to adjust any deliverables or lock in a kickoff date this week.`;
      return { text, source: "local" };
    }
  }
}
