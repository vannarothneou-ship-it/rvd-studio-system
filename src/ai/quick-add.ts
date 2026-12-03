import {
  addDays,
  compactMoney,
  convertDocument,
  documentKind,
  invoiceTotals,
  money,
  nextInvoiceNo,
  safeKhrRate,
  saveDocument,
  saveExpense,
  stampFxSnapshot,
  today,
  uid,
  type Account,
  type CalendarEventRecord,
  type CalendarReminder,
  type Client,
  type Currency,
  type DB,
  type DocumentType,
  type Expense,
  type Invoice,
  type PersonalIncome,
  type RecurrencePattern,
  type StudioIncome,
} from "@/lib/store";
import { buildQuickWorkTask, parseQuickCommand } from "@/lib/ai-central-engine";
import { formatOdoKm } from "@/lib/reminders";
import { inferSubCategory } from "@/lib/subcategories";
import type { QuickAddProposal } from "./types";

const MONTHS_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WEEKDAYS_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function titleWords(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
}

function clampDateIso(year: number, month1To12: number, day: number): string {
  const maxD = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, day), maxD);
  return `${year}-${String(month1To12).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function extractNaturalDate(
  text: string,
  refDate: string = today(),
  defaultIfMissing?: string,
): { date: string; hasExplicitDate: boolean; cleaned: string } {
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) {
    return {
      date: isoMatch[1],
      hasExplicitDate: true,
      cleaned: text.replace(isoMatch[0], " "),
    };
  }

  if (/\b(?:due\s+)?tomorrow\b/i.test(text)) {
    return {
      date: addDays(refDate, 1),
      hasExplicitDate: true,
      cleaned: text.replace(/\b(?:due\s+)?tomorrow\b/i, " "),
    };
  }

  if (/\b(?:due\s+)?today\b/i.test(text)) {
    return {
      date: refDate,
      hasExplicitDate: true,
      cleaned: text.replace(/\b(?:due\s+)?today\b/i, " "),
    };
  }

  if (/\bnext\s+month\b/i.test(text)) {
    return {
      date: addDays(refDate, 30),
      hasExplicitDate: true,
      cleaned: text.replace(/\bnext\s+month\b/i, " "),
    };
  }

  if (/\bnext\s+week\b/i.test(text)) {
    return {
      date: addDays(refDate, 7),
      hasExplicitDate: true,
      cleaned: text.replace(/\bnext\s+week\b/i, " "),
    };
  }

  const plusMatch = text.match(/\b(?:due\s+)?\+(\d{1,3})d\b/i);
  if (plusMatch?.[1]) {
    return {
      date: addDays(refDate, Number(plusMatch[1]) || 0),
      hasExplicitDate: true,
      cleaned: text.replace(plusMatch[0], " "),
    };
  }

  // Month Name + Day (e.g. "Dec 12", "December 12", "12 Dec")
  const monthFirstRx =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/i;
  const mfMatch = text.match(monthFirstRx);
  if (mfMatch?.[1] && mfMatch[2]) {
    const month = MONTHS_MAP[mfMatch[1].toLowerCase()] ?? 1;
    const day = Number(mfMatch[2]) || 1;
    const refYear = Number(refDate.slice(0, 4)) || 2026;
    const explicitYear = mfMatch[3] ? Number(mfMatch[3]) : undefined;
    let iso = clampDateIso(explicitYear ?? refYear, month, day);
    if (!explicitYear && iso < refDate) {
      iso = clampDateIso(refYear + 1, month, day);
    }
    return {
      date: iso,
      hasExplicitDate: true,
      cleaned: text.replace(mfMatch[0], " "),
    };
  }

  const dayFirstRx =
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:,?\s*(20\d{2}))?\b/i;
  const dfMatch = text.match(dayFirstRx);
  if (dfMatch?.[1] && dfMatch[2]) {
    const day = Number(dfMatch[1]) || 1;
    const month = MONTHS_MAP[dfMatch[2].toLowerCase()] ?? 1;
    const refYear = Number(refDate.slice(0, 4)) || 2026;
    const explicitYear = dfMatch[3] ? Number(dfMatch[3]) : undefined;
    let iso = clampDateIso(explicitYear ?? refYear, month, day);
    if (!explicitYear && iso < refDate) {
      iso = clampDateIso(refYear + 1, month, day);
    }
    return {
      date: iso,
      hasExplicitDate: true,
      cleaned: text.replace(dfMatch[0], " "),
    };
  }

  // Weekday ("next Friday", "on Friday", "Friday")
  const weekdayRx =
    /\b(?:(?:on|next|this)\s+)?(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/i;
  const wdMatch = text.match(weekdayRx);
  if (wdMatch?.[1]) {
    const targetDay = WEEKDAYS_MAP[wdMatch[1].toLowerCase()];
    if (targetDay !== undefined) {
      const refMs = Date.parse(`${refDate}T00:00:00Z`);
      const refDow = new Date(refMs).getUTCDay();
      let diff = (targetDay - refDow + 7) % 7;
      if (diff === 0) diff = 7;
      return {
        date: addDays(refDate, diff),
        hasExplicitDate: true,
        cleaned: text.replace(wdMatch[0], " "),
      };
    }
  }

  return {
    date: defaultIfMissing ?? refDate,
    hasExplicitDate: false,
    cleaned: text,
  };
}

function extractMoneyAmount(text: string): {
  amount: number;
  currency: Currency;
  matchedText: string;
} | null {
  const rx =
    /(?:([+-])\s*)?(?:(\$|៛)\s*)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)\s*(khr|riel|r\b|usd|\$)?/i;
  const m = text.match(rx);
  if (!m?.[3]) return null;
  const amount = Number(m[3].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const prefixSym = m[2] ?? "";
  const suffixSym = (m[4] ?? "").toLowerCase();
  const isKHR =
    prefixSym === "៛" ||
    suffixSym === "khr" ||
    suffixSym === "riel" ||
    suffixSym === "r";
  return {
    amount,
    currency: isKHR ? "KHR" : "USD",
    matchedText: m[0],
  };
}

function matchClientInText(
  text: string,
  clients: Client[],
): Client | undefined {
  const lower = text.toLowerCase();
  // Sort longest client names first so more specific matches win
  const sorted = [...clients].sort((a, b) => b.name.length - a.name.length);
  for (const c of sorted) {
    const name = c.name.trim().toLowerCase();
    if (name.length >= 2 && lower.includes(name)) return c;
    // Also match first distinctive token >= 4 chars (e.g. "Somerset" -> "Somerset Phnom Penh")
    const firstWord = name.split(/\s+/)[0] ?? "";
    if (firstWord.length >= 4) {
      const rx = new RegExp(
        `\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
        "i",
      );
      if (rx.test(lower)) return c;
    }
  }
  return undefined;
}

/**
 * Deterministic natural-language parser covering:
 * 1) Expenses ("lunch $6.50", "spent 20000r ptt fuel", Khmer/English)
 * 2) Client Invoices / Quotations ("Somerset invoice $1200", "quote Somerset $900")
 * 3) Car service ODO reminders ("car service ODO 155000km", "Prius oil change 160,000 km")
 * 4) Birthdays ("Mom birthday Dec 12", "Sokha birthday May 5")
 * 5) Work tasks & Income & Calendar events
 */
export function parseNaturalQuickAdd(
  raw: string,
  db: DB,
  refDate: string = today(),
): QuickAddProposal | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("?")) return null;

  // -----------------------------------------------------------------------
  // 1. Car Service / ODO Maintenance Reminder
  // -----------------------------------------------------------------------
  const hasCarOdoCue =
    /\b(?:odo|odometer|km|mileage|oil\s*change|car\s*service|prius\s*service|maintenance)\b/i.test(
      trimmed,
    );
  const odoKmMatch =
    trimmed.match(/\bodo\s*:?\s*(\d{3,6}(?:,\d{3})*)\s*(?:km)?\b/i) ??
    trimmed.match(/\b(\d{1,3}(?:,\d{3})+|\d{4,6})\s*km\b/i);

  if (hasCarOdoCue && odoKmMatch?.[1]) {
    const targetKm = Number(odoKmMatch[1].replace(/,/g, ""));
    if (Number.isFinite(targetKm) && targetKm > 0) {
      const { date, cleaned } = extractNaturalDate(
        trimmed.replace(odoKmMatch[0], " "),
        refDate,
        addDays(refDate, 30),
      );
      const latestOdo = (db.reminders ?? [])
        .filter((r) => r.category === "car-odo" && (r.currentOdoKm || r.odoKm))
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      const currentOdoKm =
        latestOdo?.currentOdoKm && latestOdo.currentOdoKm < targetKm
          ? latestOdo.currentOdoKm
          : undefined;

      const labelRaw = cleaned
        .replace(
          /\b(?:remind(?:er)?|add|log|schedule|set|at|for|due|odo)\b/gi,
          " ",
        )
        .replace(/\s+/g, " ")
        .trim();
      const title = labelRaw ? titleWords(labelRaw) : "Car service";
      const targetStr = formatOdoKm(targetKm) || `${targetKm} km`;

      return {
        id: uid(),
        kind: "reminder",
        confidence: "high",
        source: "local",
        summary: `Car ODO reminder · ${title} at ${targetStr}`,
        fields: [
          { label: "Type", value: "Car Service (ODO)" },
          { label: "Title", value: title },
          { label: "Target ODO", value: targetStr },
          { label: "Check date", value: date },
        ],
        data: {
          category: "car-odo",
          title,
          date,
          recurrence: "none",
          notifyDaysBefore: 7,
          odoKm: targetKm,
          ...(currentOdoKm !== undefined ? { currentOdoKm } : {}),
          notes: `Target maintenance at ${targetStr}`,
        },
      };
    }
  }

  // -----------------------------------------------------------------------
  // 2. Birthday Reminder (auto-yearly recurring)
  // -----------------------------------------------------------------------
  if (/(?:\bbirthday\b|\bbday\b|ខួបកំណើត)/i.test(trimmed)) {
    const { date, hasExplicitDate, cleaned } = extractNaturalDate(
      trimmed,
      refDate,
      refDate,
    );
    const stripped = cleaned
      .replace(
        /(?:\bbirthday\b|\bbday\b|ខួបកំណើត|\bon\b|\bfor\b|\bremind(?:er)?\b)/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const person = stripped ? titleWords(stripped) : "";
    const title = person
      ? `${person.replace(/'s$/i, "")}'s birthday`
      : "Birthday";

    return {
      id: uid(),
      kind: "reminder",
      confidence: hasExplicitDate ? "high" : "medium",
      source: "local",
      summary: `Birthday · ${title} (${date}, yearly)`,
      fields: [
        { label: "Type", value: "Birthday" },
        { label: "Title", value: title },
        { label: "Date", value: date },
        { label: "Repeat", value: "Yearly" },
      ],
      data: {
        category: "birthday",
        title,
        date,
        recurrence: "yearly",
        notifyDaysBefore: 3,
        notes: "Yearly birthday reminder",
      },
    };
  }

  // -----------------------------------------------------------------------
  // 2b. Convert Existing Document ("convert QUO-2026-002 to invoice")
  // -----------------------------------------------------------------------
  const convertMatch = trimmed.match(
    /\b(?:convert|turn|upgrade|promote)\b\s+(.+?)\s+\b(?:to|into)\s+(?:an?\s+)?(agreement|invoice|delivery\s*note|delivery)\b/i,
  );
  if (convertMatch?.[1] && convertMatch[2]) {
    const queryPart = convertMatch[1].trim().toLowerCase();
    const rawTarget = convertMatch[2].trim().toLowerCase();
    const targetKind: Extract<
      DocumentType,
      "Agreement" | "Invoice" | "Delivery note"
    > = rawTarget.includes("agree")
      ? "Agreement"
      : rawTarget.includes("deliv")
        ? "Delivery note"
        : "Invoice";

    const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
    const matchedDoc =
      db.invoices.find(
        (d) =>
          d.no.toLowerCase() === queryPart ||
          queryPart.includes(d.no.toLowerCase()),
      ) ??
      db.invoices.find((d) => {
        const cname = (clientMap.get(d.clientId) ?? "").toLowerCase();
        const k = documentKind(d).toLowerCase();
        return (
          cname.length >= 3 &&
          (queryPart.includes(cname) ||
            queryPart.includes(cname.split(/\s+/)[0] ?? "__")) &&
          (queryPart.includes("quote") ||
            queryPart.includes("quotation") ||
            queryPart.includes("agree") ||
            queryPart.includes("inv") ||
            k === "quotation")
        );
      });

    if (matchedDoc) {
      const sourceKind = documentKind(matchedDoc);
      const clientName = clientMap.get(matchedDoc.clientId) ?? "Studio Client";
      const total = invoiceTotals(matchedDoc).total;
      return {
        id: uid(),
        kind: "convert-doc",
        confidence: "high",
        source: "local",
        summary: `Convert ${matchedDoc.no} (${sourceKind}) → ${targetKind} · ${clientName}`,
        fields: [
          { label: "Source", value: `${matchedDoc.no} (${sourceKind})` },
          { label: "Convert to", value: targetKind },
          { label: "Client", value: clientName },
          { label: "Total", value: money(total, matchedDoc.currency) },
        ],
        data: {
          sourceDocId: matchedDoc.id,
          sourceDocNo: matchedDoc.no,
          sourceKind,
          targetKind,
          clientName,
          amount: total,
          currency: matchedDoc.currency,
        },
      };
    }
  }

  // -----------------------------------------------------------------------
  // 3. Client Invoice / Quotation ("Somerset invoice $1200")
  // -----------------------------------------------------------------------
  const docMatch = trimmed.match(/\b(invoices?|inv|quotations?|quotes?)\b/i);
  if (docMatch) {
    const isQuote = /quot/i.test(docMatch[0]);
    const docKind: Extract<DocumentType, "Invoice" | "Quotation"> = isQuote
      ? "Quotation"
      : "Invoice";
    const withoutKeyword = trimmed.replace(docMatch[0], " ");
    const {
      date: dueDate,
      hasExplicitDate,
      cleaned,
    } = extractNaturalDate(
      withoutKeyword,
      refDate,
      addDays(refDate, db.settings.dueDays || 14),
    );
    const amt = extractMoneyAmount(cleaned);
    const afterMoney = amt ? cleaned.replace(amt.matchedText, " ") : cleaned;

    const matchedClient = matchClientInText(afterMoney, db.clients);
    let clientName = matchedClient?.name ?? "";
    let residualDesc = afterMoney;

    if (matchedClient) {
      const rxName = new RegExp(
        matchedClient.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      const firstWord = matchedClient.name.trim().split(/\s+/)[0] ?? "";
      const rxFirst = firstWord
        ? new RegExp(
            `\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
            "i",
          )
        : null;
      residualDesc = residualDesc.replace(rxName, " ");
      if (rxFirst) residualDesc = residualDesc.replace(rxFirst, " ");
    }

    residualDesc = residualDesc
      .replace(
        /\b(?:create|new|draft|make|for|to|at|due|on|with|bill)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();

    if (!clientName && residualDesc) {
      // Take leading capitalized / first 1-2 words as client name when no DB client matched
      const words = residualDesc.split(" ").filter(Boolean);
      clientName = titleWords(
        words.slice(0, Math.min(2, words.length)).join(" "),
      );
      residualDesc = words.slice(Math.min(2, words.length)).join(" ");
    }

    const finalClientName = clientName || "Studio Client";
    const matchedProj = matchedClient
      ? db.projects.find(
          (p) =>
            p.clientId === matchedClient.id &&
            !["Closed", "Lost"].includes(p.status),
        )
      : undefined;

    const currency: Currency = amt?.currency ?? "USD";
    const amount = amt?.amount ?? (matchedProj?.quote || 0);
    const description = residualDesc
      ? titleWords(residualDesc)
      : matchedProj?.name || "Design services";

    const fmtAmt = amount > 0 ? money(amount, currency) : "Draft amount";
    const fields = [
      { label: "Document", value: docKind },
      {
        label: "Client",
        value: matchedClient ? finalClientName : `${finalClientName} (New)`,
      },
      { label: "Amount", value: fmtAmt },
      {
        label: isQuote ? "Valid until" : "Due",
        value: hasExplicitDate
          ? dueDate
          : `${dueDate} (+${db.settings.dueDays || 14}d)`,
      },
    ];

    return {
      id: uid(),
      kind: "invoice",
      confidence: amount > 0 ? "high" : "medium",
      source: "local",
      summary: `${docKind} for ${finalClientName} · ${fmtAmt}`,
      fields,
      data: {
        docKind,
        clientId: matchedClient?.id ?? "",
        clientName: finalClientName,
        isNewClient: !matchedClient,
        projectId: matchedProj?.id ?? "",
        projectName: matchedProj?.name ?? "",
        amount,
        currency,
        description,
        issue: refDate,
        due: dueDate,
      },
    };
  }

  // -----------------------------------------------------------------------
  // 4. Calendar Event ("event ...", "meeting ...", "deadline ...")
  // -----------------------------------------------------------------------
  const eventLead = trimmed.match(
    /^(?:event|meeting|call|shoot|milestone|deadline)\s*:?\s+(.+)$/i,
  );
  if (eventLead?.[1]) {
    const { date, cleaned } = extractNaturalDate(
      eventLead[1],
      refDate,
      refDate,
    );
    const isMilestone = /\bmilestone\b/i.test(trimmed);
    const isDeadline = /\bdeadline\b/i.test(trimmed);
    const scope: "Studio" | "Personal" | "Work" = /\bpersonal\b/i.test(trimmed)
      ? "Personal"
      : /\bstudio|client\b/i.test(trimmed)
        ? "Studio"
        : "Work";
    const title = titleWords(
      cleaned.replace(/\b(?:personal|studio|work|on|at)\b/gi, " "),
    );
    if (title) {
      return {
        id: uid(),
        kind: "event",
        confidence: "high",
        source: "local",
        summary: `Calendar ${isMilestone ? "milestone" : isDeadline ? "deadline" : "event"} · ${title} (${date})`,
        fields: [
          { label: "Scope", value: scope },
          { label: "Title", value: title },
          { label: "Date", value: date },
        ],
        data: {
          title,
          date,
          scope,
          kind: isMilestone ? "milestone" : isDeadline ? "deadline" : "event",
          notes: "",
        },
      };
    }
  }

  // -----------------------------------------------------------------------
  // 5. Fallback to existing Ledger/Work command parser (Expense, Income, Task)
  // -----------------------------------------------------------------------
  const legacy = parseQuickCommand(trimmed, db, refDate);
  if (!legacy) return null;

  if (legacy.kind === "expense") {
    const fmt = money(legacy.data.amount, legacy.data.currency);
    return {
      id: uid(),
      kind: "expense",
      confidence: "high",
      source: "local",
      ...(legacy.matchedRule ? { matchedRule: legacy.matchedRule } : {}),
      summary: `${legacy.data.account} expense · -${fmt} · ${legacy.data.category}`,
      fields: [
        { label: "Workspace", value: legacy.data.account },
        { label: "Amount", value: fmt },
        { label: "Category", value: legacy.data.category },
        { label: "Sub-category", value: legacy.data.subCategory },
        { label: "Method", value: legacy.data.vendor },
        { label: "Item", value: legacy.data.description },
        { label: "Date", value: legacy.data.date },
      ],
      data: legacy.data,
    };
  }

  if (legacy.kind === "income") {
    const fmt = money(legacy.data.amount, legacy.data.currency);
    return {
      id: uid(),
      kind: "income",
      confidence: "high",
      source: "local",
      summary: `Personal income · +${fmt} · ${legacy.data.source}`,
      fields: [
        { label: "Workspace", value: "Personal" },
        { label: "Amount", value: fmt },
        { label: "Source", value: legacy.data.source },
        { label: "Method", value: legacy.data.accountMethod },
        { label: "Date", value: legacy.data.date },
      ],
      data: {
        account: "Personal",
        ...legacy.data,
      },
    };
  }

  return {
    id: uid(),
    kind: "work-task",
    confidence: "high",
    source: "local",
    summary: `Work task · ${legacy.data.projectName} · ${legacy.data.title}`,
    fields: [
      { label: "Project", value: legacy.data.projectName },
      { label: "Task", value: legacy.data.title },
      { label: "Qty", value: `${legacy.data.artworkCount} pcs` },
      { label: "Due", value: legacy.data.dueDate },
    ],
    data: legacy.data,
  };
}

export function syncProposalSummaryAndFields(
  proposal: QuickAddProposal,
): QuickAddProposal {
  switch (proposal.kind) {
    case "expense": {
      const subCategory =
        proposal.data.subCategory?.trim() ||
        inferSubCategory(proposal.data.category, proposal.data.description);
      const fmt = money(proposal.data.amount, proposal.data.currency);
      return {
        ...proposal,
        summary: `${proposal.data.account} expense · -${fmt} · ${proposal.data.category}`,
        fields: [
          { label: "Workspace", value: proposal.data.account },
          { label: "Amount", value: fmt },
          { label: "Category", value: proposal.data.category },
          { label: "Sub-category", value: subCategory },
          { label: "Method", value: proposal.data.vendor },
          { label: "Item", value: proposal.data.description },
          { label: "Date", value: proposal.data.date },
        ],
        data: {
          ...proposal.data,
          subCategory,
        },
      };
    }

    case "income": {
      const fmt = money(proposal.data.amount, proposal.data.currency);
      return {
        ...proposal,
        summary: `${proposal.data.account} income · +${fmt} · ${proposal.data.source}`,
        fields: [
          { label: "Workspace", value: proposal.data.account },
          { label: "Amount", value: fmt },
          { label: "Source", value: proposal.data.source },
          { label: "Method", value: proposal.data.accountMethod },
          { label: "Date", value: proposal.data.date },
        ],
      };
    }

    case "invoice": {
      const fmtAmt =
        proposal.data.amount > 0
          ? money(proposal.data.amount, proposal.data.currency)
          : "Draft amount";
      return {
        ...proposal,
        summary: `${proposal.data.docKind} for ${proposal.data.clientName} · ${fmtAmt}`,
        fields: [
          { label: "Document", value: proposal.data.docKind },
          {
            label: "Client",
            value: proposal.data.isNewClient
              ? `${proposal.data.clientName} (New)`
              : proposal.data.clientName,
          },
          { label: "Amount", value: fmtAmt },
          {
            label:
              proposal.data.docKind === "Quotation" ? "Valid until" : "Due",
            value: proposal.data.due,
          },
        ],
      };
    }

    case "reminder": {
      if (proposal.data.category === "car-odo" && proposal.data.odoKm) {
        const targetStr =
          formatOdoKm(proposal.data.odoKm) || `${proposal.data.odoKm} km`;
        return {
          ...proposal,
          summary: `Car ODO reminder · ${proposal.data.title} at ${targetStr}`,
          fields: [
            { label: "Type", value: "Car Service (ODO)" },
            { label: "Title", value: proposal.data.title },
            { label: "Target ODO", value: targetStr },
            { label: "Check date", value: proposal.data.date },
          ],
        };
      }
      if (proposal.data.category === "birthday") {
        return {
          ...proposal,
          summary: `Birthday · ${proposal.data.title} (${proposal.data.date}, yearly)`,
          fields: [
            { label: "Type", value: "Birthday" },
            { label: "Title", value: proposal.data.title },
            { label: "Date", value: proposal.data.date },
            { label: "Repeat", value: "Yearly" },
          ],
        };
      }
      return {
        ...proposal,
        summary: `Reminder · ${proposal.data.title} (${proposal.data.date})`,
        fields: [
          { label: "Type", value: "Reminder" },
          { label: "Title", value: proposal.data.title },
          { label: "Date", value: proposal.data.date },
          { label: "Repeat", value: proposal.data.recurrence },
        ],
      };
    }

    case "work-task": {
      return {
        ...proposal,
        summary: `Work task · ${proposal.data.projectName} · ${proposal.data.title}`,
        fields: [
          { label: "Project", value: proposal.data.projectName },
          { label: "Task", value: proposal.data.title },
          { label: "Qty", value: `${proposal.data.artworkCount} pcs` },
          { label: "Due", value: proposal.data.dueDate },
        ],
      };
    }

    case "event": {
      const kindLabel =
        proposal.data.kind === "milestone"
          ? "milestone"
          : proposal.data.kind === "deadline"
            ? "deadline"
            : "event";
      return {
        ...proposal,
        summary: `Calendar ${kindLabel} · ${proposal.data.title} (${proposal.data.date})`,
        fields: [
          { label: "Scope", value: proposal.data.scope },
          { label: "Title", value: proposal.data.title },
          { label: "Date", value: proposal.data.date },
        ],
      };
    }

    case "convert-doc": {
      return {
        ...proposal,
        summary: `Convert ${proposal.data.sourceDocNo} (${proposal.data.sourceKind}) → ${proposal.data.targetKind} · ${proposal.data.clientName}`,
        fields: [
          {
            label: "Source",
            value: `${proposal.data.sourceDocNo} (${proposal.data.sourceKind})`,
          },
          { label: "Convert to", value: proposal.data.targetKind },
          { label: "Client", value: proposal.data.clientName },
          {
            label: "Total",
            value: money(proposal.data.amount, proposal.data.currency),
          },
        ],
      };
    }
  }
}

export interface AppliedQuickAddResult {
  nextDb: DB;
  summary: string;
  undo: (currentDb: DB) => DB;
  navigateTo?: { to: string; params?: { id: string } } | undefined;
}

/**
 * Applies a user-confirmed QuickAddProposal to DB immutably and returns a full Undo function.
 */
export function applyQuickAddProposal(
  db: DB,
  proposal: QuickAddProposal,
  refDate: string = today(),
): AppliedQuickAddResult {
  const rate = safeKhrRate(db.settings.khrRate);

  switch (proposal.kind) {
    case "expense": {
      const resolvedSub =
        proposal.data.subCategory?.trim() ||
        inferSubCategory(proposal.data.category, proposal.data.description);
      const created = stampFxSnapshot<Expense>(
        {
          id: uid(),
          date: proposal.data.date || refDate,
          projectId: "",
          category: proposal.data.category,
          subCategory: resolvedSub,
          vendor: proposal.data.vendor,
          description: proposal.data.description,
          amount: proposal.data.amount,
          currency: proposal.data.currency,
          receipt: "",
          account: proposal.data.account,
        },
        rate,
        false,
      );
      const nextDb = saveExpense(db, created);
      return {
        nextDb,
        summary: `Saved ${proposal.data.account} expense (${compactMoney(created.usdAmount ?? created.amount)})`,
        undo: (cur) => ({
          ...cur,
          expenses: cur.expenses.filter((x) => x.id !== created.id),
        }),
      };
    }

    case "income": {
      if (proposal.data.account === "Studio") {
        const created = stampFxSnapshot<StudioIncome>(
          {
            id: uid(),
            date: proposal.data.date || refDate,
            source: proposal.data.source,
            accountMethod: proposal.data.accountMethod,
            description: proposal.data.description,
            amount: proposal.data.amount,
            currency: proposal.data.currency,
          },
          rate,
          false,
        );
        return {
          nextDb: {
            ...db,
            studioIncome: [created, ...(db.studioIncome ?? [])],
          },
          summary: `Saved Studio income (+${money(created.amount, created.currency)})`,
          undo: (cur) => ({
            ...cur,
            studioIncome: (cur.studioIncome ?? []).filter(
              (x) => x.id !== created.id,
            ),
          }),
        };
      }
      const created = stampFxSnapshot<PersonalIncome>(
        {
          id: uid(),
          date: proposal.data.date || refDate,
          source: proposal.data.source,
          accountMethod: proposal.data.accountMethod,
          description: proposal.data.description,
          amount: proposal.data.amount,
          currency: proposal.data.currency,
        },
        rate,
        false,
      );
      return {
        nextDb: {
          ...db,
          personalIncome: [created, ...(db.personalIncome ?? [])],
        },
        summary: `Saved Personal income (+${money(created.amount, created.currency)})`,
        undo: (cur) => ({
          ...cur,
          personalIncome: (cur.personalIncome ?? []).filter(
            (x) => x.id !== created.id,
          ),
        }),
      };
    }

    case "invoice": {
      let workingDb = db;
      let createdClientId = "";
      let targetClientId = proposal.data.clientId;

      if (!targetClientId) {
        const existing = db.clients.find(
          (c) =>
            c.name.trim().toLowerCase() ===
            proposal.data.clientName.trim().toLowerCase(),
        );
        if (existing) {
          targetClientId = existing.id;
        } else {
          const maxCode = Math.max(
            0,
            ...db.clients.map((c) => Number(c.code.replace(/\D+/g, "")) || 0),
          );
          const newClient: Client = {
            id: uid(),
            code: `C-${String(maxCode + 1).padStart(3, "0")}`,
            name: proposal.data.clientName || "Studio Client",
            type: "SME",
            industry: "",
            contact: "",
            email: "",
            telegram: "",
            phone: "",
            source: "Other",
            status: "Lead",
            notes: "Created via AI quick add",
          };
          createdClientId = newClient.id;
          targetClientId = newClient.id;
          workingDb = {
            ...workingDb,
            clients: [newClient, ...workingDb.clients],
          };
        }
      }

      const docId = uid();
      const issue = proposal.data.issue || refDate;
      const doc: Invoice = {
        id: docId,
        kind: proposal.data.docKind,
        no: nextInvoiceNo(issue, workingDb.invoices, proposal.data.docKind),
        clientId: targetClientId,
        projectId: proposal.data.projectId,
        issue,
        due: proposal.data.due || addDays(issue, db.settings.dueDays || 14),
        currency: proposal.data.currency,
        exchangeRate: rate,
        discount: 0,
        sent: false,
        showSchedule: proposal.data.docKind === "Invoice",
        includeTerms: true,
        includeRates: false,
        notes: "",
        items: [
          {
            id: uid(),
            description: proposal.data.description || "Design services",
            scope: "",
            timeline: "",
            qty: 1,
            price: proposal.data.amount,
          },
        ],
        images: [],
        response: "Pending",
      };
      const nextDb = saveDocument(workingDb, doc);
      return {
        nextDb,
        summary: `Drafted ${doc.no} for ${proposal.data.clientName} (${money(proposal.data.amount, proposal.data.currency)})`,
        navigateTo: { to: "/invoices/$id", params: { id: doc.id } },
        undo: (cur) => ({
          ...cur,
          invoices: cur.invoices.filter((x) => x.id !== doc.id),
          clients: createdClientId
            ? cur.clients.filter((c) => c.id !== createdClientId)
            : cur.clients,
        }),
      };
    }

    case "reminder": {
      const rem: CalendarReminder = {
        id: uid(),
        title: proposal.data.title,
        date: proposal.data.date || refDate,
        category: proposal.data.category,
        repeatYearly: proposal.data.recurrence === "yearly",
        recurrence: proposal.data.recurrence,
        notifyDaysBefore: proposal.data.notifyDaysBefore,
        ...(proposal.data.odoKm !== undefined
          ? { odoKm: proposal.data.odoKm }
          : {}),
        ...(proposal.data.currentOdoKm !== undefined
          ? { currentOdoKm: proposal.data.currentOdoKm }
          : {}),
        notes: proposal.data.notes,
      };
      return {
        nextDb: { ...db, reminders: [rem, ...(db.reminders ?? [])] },
        summary: `Saved reminder: ${rem.title}`,
        navigateTo: { to: "/calendar" },
        undo: (cur) => ({
          ...cur,
          reminders: (cur.reminders ?? []).filter((x) => x.id !== rem.id),
        }),
      };
    }

    case "work-task": {
      const created = buildQuickWorkTask(db, proposal.data, refDate);
      return {
        nextDb: { ...db, workTasks: [created, ...(db.workTasks ?? [])] },
        summary: `Added task: ${created.projectName} · ${created.title}`,
        navigateTo: { to: "/work" },
        undo: (cur) => ({
          ...cur,
          workTasks: (cur.workTasks ?? []).filter((x) => x.id !== created.id),
        }),
      };
    }

    case "event": {
      const ev: CalendarEventRecord = {
        id: uid(),
        title: proposal.data.title,
        date: proposal.data.date || refDate,
        allDay: true,
        scope: proposal.data.scope,
        kind: proposal.data.kind,
        notes: proposal.data.notes,
        createdAt: new Date().toISOString(),
      };
      return {
        nextDb: { ...db, events: [ev, ...(db.events ?? [])] },
        summary: `Added calendar ${ev.kind}: ${ev.title}`,
        navigateTo: { to: "/calendar" },
        undo: (cur) => ({
          ...cur,
          events: (cur.events ?? []).filter((x) => x.id !== ev.id),
        }),
      };
    }

    case "convert-doc": {
      const source = db.invoices.find(
        (d) => d.id === proposal.data.sourceDocId,
      );
      if (!source) {
        return {
          nextDb: db,
          summary: `Document ${proposal.data.sourceDocNo} not found.`,
          undo: (cur) => cur,
        };
      }
      const converted = convertDocument(
        source,
        proposal.data.targetKind,
        db.invoices,
      );
      const nextDb = saveDocument(db, converted);
      return {
        nextDb,
        summary: `Converted ${source.no} → ${converted.no} (${proposal.data.targetKind})`,
        navigateTo: { to: "/invoices/$id", params: { id: converted.id } },
        undo: (cur) => ({
          ...cur,
          invoices: cur.invoices.filter((x) => x.id !== converted.id),
        }),
      };
    }
  }
}

export function buildConversionQuickNote(source: Invoice): string {
  return convertDocument(source, "Invoice", []).no;
}
