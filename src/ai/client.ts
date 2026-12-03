import {
  addDays,
  documentKind,
  invoiceTotals,
  money,
  today,
  uid,
  type Currency,
  type DB,
  type DocumentType,
  type RecurrencePattern,
} from "@/lib/store";
import { formatOdoKm } from "@/lib/reminders";
import { inferSubCategory } from "@/lib/subcategories";
import { buildReadOnlyToolBundle } from "./tools";
import type {
  AiAskResponse,
  AiReadToolName,
  DraftRequest,
  DraftResult,
  QuickAddProposal,
} from "./types";
import { ownerHeaders } from "@/lib/api-auth";

async function postAi<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: ownerHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  } & T;
  if (!res.ok) {
    throw new Error(payload.error || `AI request failed (${res.status})`);
  }
  return payload;
}

export async function parseQuickAddWithGemini(
  prompt: string,
  db: DB,
  refDate: string = today(),
): Promise<QuickAddProposal> {
  const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
  const data = await postAi<{ parsed: Record<string, unknown> }>({
    mode: "quick-add",
    prompt,
    refDate,
    clients: db.clients.slice(0, 100).map((c) => ({ id: c.id, name: c.name })),
    documents: db.invoices.slice(0, 80).map((d) => ({
      id: d.id,
      no: d.no,
      kind: documentKind(d),
      clientName: clientMap.get(d.clientId) ?? "Studio Client",
    })),
    workProjects: db.settings.workProjects ?? [],
    dueDays: db.settings.dueDays || 14,
  });

  const p = data.parsed ?? {};
  const kind = String(p["proposalKind"] ?? "expense");
  const date =
    typeof p["date"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p["date"])
      ? p["date"]
      : refDate;
  const currency: Currency = p["currency"] === "KHR" ? "KHR" : "USD";
  const amount = Math.max(0, Number(p["amount"]) || 0);
  const description = String(p["description"] ?? "").trim() || "Item";

  if (kind === "convert-doc") {
    const rawQuery = String(
      p["sourceQuery"] ?? p["docNo"] ?? p["clientName"] ?? description,
    )
      .trim()
      .toLowerCase();
    const rawTarget = String(p["targetKind"] ?? "Invoice").toLowerCase();
    const targetKind: Extract<
      DocumentType,
      "Agreement" | "Invoice" | "Delivery note"
    > = rawTarget.includes("agree")
      ? "Agreement"
      : rawTarget.includes("deliv")
        ? "Delivery note"
        : "Invoice";
    const matchedDoc =
      db.invoices.find(
        (d) =>
          d.no.toLowerCase() === rawQuery ||
          rawQuery.includes(d.no.toLowerCase()),
      ) ??
      db.invoices.find((d) => {
        const cname = (clientMap.get(d.clientId) ?? "").toLowerCase();
        return cname.length >= 2 && rawQuery.includes(cname);
      }) ??
      db.invoices.find((d) => documentKind(d) === "Quotation");

    if (matchedDoc) {
      const sourceKind = documentKind(matchedDoc);
      const clientName = clientMap.get(matchedDoc.clientId) ?? "Studio Client";
      const total = invoiceTotals(matchedDoc).total;
      return {
        id: uid(),
        kind: "convert-doc",
        confidence: "high",
        source: "gemini",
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

  if (kind === "invoice") {
    const rawClient = String(p["clientName"] ?? "Studio Client").trim();
    const matched = db.clients.find(
      (c) =>
        c.name.toLowerCase().includes(rawClient.toLowerCase()) ||
        rawClient.toLowerCase().includes(c.name.toLowerCase()),
    );
    const clientName = matched?.name ?? (rawClient || "Studio Client");
    const docKind: Extract<DocumentType, "Invoice" | "Quotation"> =
      p["docKind"] === "Quotation" ? "Quotation" : "Invoice";
    const proj = matched
      ? db.projects.find(
          (pr) =>
            pr.clientId === matched.id &&
            !["Closed", "Lost"].includes(pr.status),
        )
      : undefined;
    const due =
      date > refDate ? date : addDays(refDate, db.settings.dueDays || 14);
    const fmt = amount > 0 ? money(amount, currency) : "Draft amount";
    return {
      id: uid(),
      kind: "invoice",
      confidence: amount > 0 ? "high" : "medium",
      source: "gemini",
      summary: `${docKind} for ${clientName} · ${fmt}`,
      fields: [
        { label: "Document", value: docKind },
        {
          label: "Client",
          value: matched ? clientName : `${clientName} (New)`,
        },
        { label: "Amount", value: fmt },
        { label: docKind === "Quotation" ? "Valid until" : "Due", value: due },
      ],
      data: {
        docKind,
        clientId: matched?.id ?? "",
        clientName,
        isNewClient: !matched,
        projectId: proj?.id ?? "",
        projectName: proj?.name ?? "",
        amount,
        currency,
        description,
        issue: refDate,
        due,
      },
    };
  }

  if (kind === "reminder") {
    const remCat =
      p["reminderCategory"] === "car-odo" ||
      p["reminderCategory"] === "birthday" ||
      p["reminderCategory"] === "bill"
        ? p["reminderCategory"]
        : "general";
    const title = String(p["title"] ?? description).trim() || "Reminder";
    const odoKm = Math.round(Number(p["odoKm"]) || 0);
    const recurrence: RecurrencePattern =
      remCat === "birthday"
        ? "yearly"
        : p["recurrence"] === "daily" ||
            p["recurrence"] === "weekly" ||
            p["recurrence"] === "monthly" ||
            p["recurrence"] === "yearly"
          ? p["recurrence"]
          : "none";

    const fields =
      remCat === "car-odo" && odoKm > 0
        ? [
            { label: "Type", value: "Car Service (ODO)" },
            { label: "Title", value: title },
            { label: "Target ODO", value: formatOdoKm(odoKm) || `${odoKm} km` },
            { label: "Check date", value: date },
          ]
        : [
            {
              label: "Type",
              value: remCat === "birthday" ? "Birthday" : "Reminder",
            },
            { label: "Title", value: title },
            { label: "Date", value: date },
            {
              label: "Repeat",
              value: recurrence === "yearly" ? "Yearly" : recurrence,
            },
          ];

    return {
      id: uid(),
      kind: "reminder",
      confidence: "high",
      source: "gemini",
      summary:
        remCat === "car-odo" && odoKm > 0
          ? `Car ODO reminder · ${title} at ${formatOdoKm(odoKm)}`
          : `Reminder · ${title} (${date})`,
      fields,
      data: {
        category: remCat,
        title,
        date,
        recurrence,
        notifyDaysBefore: remCat === "car-odo" ? 7 : 3,
        ...(remCat === "car-odo" && odoKm > 0 ? { odoKm } : {}),
        notes: description,
      },
    };
  }

  if (kind === "work-task") {
    const projectName =
      String(p["workProject"] ?? "").trim() ||
      db.settings.workProjects?.[0] ||
      "DBG";
    const title = String(p["title"] ?? description).trim();
    const artworkCount = Math.max(
      1,
      Math.round(Number(p["artworkCount"]) || 1),
    );
    return {
      id: uid(),
      kind: "work-task",
      confidence: "high",
      source: "gemini",
      summary: `Work task · ${projectName} · ${title}`,
      fields: [
        { label: "Project", value: projectName },
        { label: "Task", value: title },
        { label: "Qty", value: `${artworkCount} pcs` },
        { label: "Due", value: date },
      ],
      data: {
        title,
        projectName,
        designType: "Creative & Digital",
        artworkCount,
        dueDate: date,
        status: "Design",
      },
    };
  }

  if (kind === "event") {
    const scope =
      p["eventScope"] === "Personal" || p["eventScope"] === "Studio"
        ? p["eventScope"]
        : "Work";
    const title = String(p["title"] ?? description).trim();
    return {
      id: uid(),
      kind: "event",
      confidence: "high",
      source: "gemini",
      summary: `Calendar event · ${title} (${date})`,
      fields: [
        { label: "Scope", value: scope },
        { label: "Title", value: title },
        { label: "Date", value: date },
      ],
      data: {
        title,
        date,
        scope,
        kind: "event",
        notes: description,
      },
    };
  }

  if (kind === "income") {
    const account = p["account"] === "Studio" ? "Studio" : "Personal";
    const source = String(p["category"] ?? "Freelance").trim() || "Other";
    const accountMethod = p["vendor"] === "Credit" ? "Credit" : "Debit";
    const fmt = money(amount, currency);
    return {
      id: uid(),
      kind: "income",
      confidence: amount > 0 ? "high" : "medium",
      source: "gemini",
      summary: `${account} income · +${fmt} · ${source}`,
      fields: [
        { label: "Workspace", value: account },
        { label: "Amount", value: fmt },
        { label: "Source", value: source },
        { label: "Method", value: accountMethod },
        { label: "Date", value: date },
      ],
      data: {
        account,
        amount,
        currency,
        source,
        accountMethod,
        description,
        date,
      },
    };
  }

  const account = p["account"] === "Studio" ? "Studio" : "Personal";
  const category = String(p["category"] ?? "Other").trim() || "Other";
  const rawSub = String(p["subCategory"] ?? "").trim();
  const subCategory =
    rawSub || inferSubCategory(category, `${description} ${prompt}`);
  const vendor = p["vendor"] === "Credit" ? "Credit" : "Debit";
  const fmt = money(amount, currency);
  return {
    id: uid(),
    kind: "expense",
    confidence: amount > 0 ? "high" : "medium",
    source: "gemini",
    summary: `${account} expense · -${fmt} · ${category}`,
    fields: [
      { label: "Workspace", value: account },
      { label: "Amount", value: fmt },
      { label: "Category", value: category },
      { label: "Sub-category", value: subCategory },
      { label: "Method", value: vendor },
      { label: "Item", value: description },
      { label: "Date", value: date },
    ],
    data: {
      account,
      amount,
      currency,
      category,
      subCategory,
      vendor,
      description,
      date,
    },
  };
}

export async function askDataWithGemini(
  db: DB,
  question: string,
  refDate: string = today(),
): Promise<AiAskResponse> {
  const toolSnapshot = buildReadOnlyToolBundle(db, question, refDate);
  const res = await postAi<{ answer: string; toolsUsed: AiReadToolName[] }>({
    mode: "ask",
    question,
    refDate,
    toolSnapshot,
  });

  return {
    answer: res.answer,
    facts: [],
    toolsUsed: Array.isArray(res.toolsUsed) ? res.toolsUsed : [],
    source: "gemini",
  };
}

export async function requestBriefNarrativeWithGemini(
  briefKind: "daily" | "weekly",
  metrics: Record<string, unknown>,
  refDate: string = today(),
): Promise<{ summary: string; bullets: string[] }> {
  return postAi<{ summary: string; bullets: string[] }>({
    mode: "brief",
    briefKind,
    refDate,
    metrics,
  });
}

export async function requestDraftWithGemini(
  req: DraftRequest,
): Promise<DraftResult> {
  const res = await postAi<{ text: string }>({
    mode: "draft",
    draftKind: req.kind,
    context: {
      docNo: req.docNo,
      clientName: req.clientName,
      projectName: req.projectName,
      amountFormatted: req.amountFormatted,
      balanceFormatted: req.balanceFormatted,
      dueDate: req.dueDate,
      currency: req.currency,
      existingText: req.existingText,
      tone: req.tone ?? "warm",
    },
  });
  return { text: res.text, source: "gemini" };
}
