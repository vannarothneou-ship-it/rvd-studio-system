import {
  addDays,
  documentKind,
  expenseAccount,
  getProjectHealth,
  invoiceTotals,
  invoiceView,
  isInvoice,
  normalizeWorkStage,
  recordToUSD,
  safeKhrRate,
  toUSD,
  today,
  type DB,
} from "@/lib/store";
import {
  computeCentralIntelligence,
  askCentralDB,
} from "@/lib/ai-central-engine";
import {
  getCarOdoStatus,
  getDueCalendarEvents,
  getDueReminders,
} from "@/lib/reminders";
import { getCambodiaHolidays } from "@/lib/kh-holidays";
import { summarizeSubCategories } from "@/lib/subcategories";
import type { AiAskFact, AiAskResponse, AiReadToolName } from "./types";

export interface ReadOnlyToolResult {
  tool: AiReadToolName;
  data: Record<string, unknown>;
}

/**
 * Pure read-only query tools executed strictly in TypeScript against IndexedDB.
 * Numbers are always computed by deterministic code—never invented by an LLM.
 */
export function executeAiReadTool(
  db: DB,
  tool: AiReadToolName,
  args: Record<string, unknown> = {},
  refDate: string = today(),
): ReadOnlyToolResult {
  const snap = computeCentralIntelligence(db, refDate);
  const rate = safeKhrRate(db.settings.khrRate);

  switch (tool) {
    case "get_financial_summary": {
      const scope =
        args["scope"] === "Studio" || args["scope"] === "Personal"
          ? args["scope"]
          : "All";
      return {
        tool,
        data: {
          scope,
          month: snap.month,
          netWorthLiquidUSD: Math.round(snap.netWorthLiquidUSD * 100) / 100,
          studioBalanceUSD: Math.round(snap.studioBalanceUSD * 100) / 100,
          personalBalanceUSD: Math.round(snap.personalBalanceUSD * 100) / 100,
          monthlyIncomeAvgUSD: Math.round(snap.monthlyIncomeAvgUSD * 100) / 100,
          monthlyBurnUSD: Math.round(snap.monthlyBurnUSD * 100) / 100,
          monthlyNetUSD: Math.round(snap.monthlyNetUSD * 100) / 100,
          savingsRatePct: snap.savingsRatePct,
          runwayMonths: snap.runwayMonths,
          openARUSD: Math.round(snap.openARUSD * 100) / 100,
          overdueARUSD: Math.round(snap.overdueARUSD * 100) / 100,
          khrRate: rate,
        },
      };
    }

    case "list_overdue_invoices": {
      const limit = Math.min(20, Math.max(1, Number(args["limit"]) || 10));
      const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
      const items = db.invoices
        .filter((inv) => isInvoice(inv))
        .map((inv) => {
          const v = invoiceView(inv, db);
          return {
            no: inv.no,
            client: clientMap.get(inv.clientId) ?? "Client",
            status: v.status,
            dueDate: inv.due,
            balanceNative: Math.round(v.balance * 100) / 100,
            currency: inv.currency,
            balanceUSD: Math.round(v.balanceUSD * 100) / 100,
          };
        })
        .filter((r) => r.status !== "Draft" && r.balanceUSD > 0.01)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, limit);
      return {
        tool,
        data: {
          totalOpenARUSD: Math.round(snap.openARUSD * 100) / 100,
          overdueARUSD: Math.round(snap.overdueARUSD * 100) / 100,
          overdueCount: snap.overdueInvoiceCount,
          invoices: items,
        },
      };
    }

    case "list_projects_health": {
      const filter =
        args["statusFilter"] === "delayed" || args["statusFilter"] === "all"
          ? args["statusFilter"]
          : "active";
      const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
      const projects = db.projects
        .map((p) => {
          const health = getProjectHealth(p, refDate);
          return {
            code: p.code,
            name: p.name,
            client: clientMap.get(p.clientId) ?? "Studio",
            status: p.status,
            due: p.due,
            quoteUSD: Math.round((Number(p.quote) || 0) * 100) / 100,
            health: health.status,
            healthReason: health.reason,
          };
        })
        .filter((p) => {
          if (filter === "delayed") return p.health === "delayed";
          if (filter === "active") {
            return ["Inquiry", "Quoted", "In production", "On hold"].includes(
              p.status,
            );
          }
          return true;
        })
        .slice(0, 15);
      return {
        tool,
        data: {
          pipelineValueUSD: Math.round(snap.pipelineValueUSD * 100) / 100,
          unbilledQuotedUSD: Math.round(snap.unbilledQuotedUSD * 100) / 100,
          delayedProjectCount: snap.delayedProjectCount,
          atRiskProjectCount: snap.atRiskProjectCount,
          projects,
        },
      };
    }

    case "summarize_project": {
      const query = String(args["query"] ?? "")
        .trim()
        .toLowerCase();
      const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
      const matched =
        (query
          ? db.projects.find(
              (p) =>
                p.name.toLowerCase().includes(query) ||
                p.code.toLowerCase().includes(query) ||
                (clientMap.get(p.clientId) ?? "").toLowerCase().includes(query),
            )
          : undefined) ??
        db.projects.find((p) =>
          ["In production", "Quoted", "Inquiry", "On hold"].includes(p.status),
        ) ??
        db.projects[0];

      if (!matched) {
        return {
          tool,
          data: { found: false, note: "No studio projects logged yet." },
        };
      }

      const health = getProjectHealth(matched, refDate);
      const clientName = clientMap.get(matched.clientId) ?? "Studio";
      const linkedDocs = db.invoices.filter((d) => d.projectId === matched.id);
      let billedUSD = 0;
      let paidUSD = 0;
      let unpaidUSD = 0;
      for (const doc of linkedDocs) {
        const k = documentKind(doc);
        if (k === "Invoice") {
          const v = invoiceView(doc, db);
          billedUSD += v.totalUSD;
          paidUSD += v.paidUSD;
          if (v.status !== "Draft") unpaidUSD += v.balanceUSD;
        }
      }
      const projExpenses = db.expenses.filter(
        (e) => e.projectId === matched.id,
      );
      const expenseUSD = projExpenses.reduce(
        (s, e) => s + recordToUSD(e, rate),
        0,
      );
      const quoteUSD = toUSD(
        Number(matched.quote) || 0,
        "USD",
        rate,
      );
      const revBasis = billedUSD > 0 ? billedUSD : quoteUSD;
      const profitUSD = revBasis - expenseUSD;
      const marginPct =
        revBasis > 0 ? Math.round((profitUSD / revBasis) * 100) : 0;

      const linkedTasks = (db.workTasks ?? []).filter((t) => {
        const key = `${t.projectName} ${t.company}`.toLowerCase();
        return (
          key.includes(matched.code.toLowerCase()) ||
          key.includes(matched.name.toLowerCase()) ||
          (clientName !== "Studio" && key.includes(clientName.toLowerCase()))
        );
      });

      return {
        tool,
        data: {
          found: true,
          code: matched.code,
          name: matched.name,
          client: clientName,
          status: matched.status,
          health: health.status,
          healthReason: health.reason,
          due: matched.due,
          quoteUSD: Math.round(quoteUSD * 100) / 100,
          billedUSD: Math.round(billedUSD * 100) / 100,
          paidUSD: Math.round(paidUSD * 100) / 100,
          unpaidUSD: Math.round(unpaidUSD * 100) / 100,
          expenseUSD: Math.round(expenseUSD * 100) / 100,
          profitUSD: Math.round(profitUSD * 100) / 100,
          marginPct,
          documentCount: linkedDocs.length,
          documents: linkedDocs.slice(0, 6).map((d) => ({
            no: d.no,
            kind: documentKind(d),
            total: Math.round(invoiceTotals(d).total * 100) / 100,
            currency: d.currency,
          })),
          activeTaskCount: linkedTasks.filter(
            (t) => normalizeWorkStage(t.status) !== "Completed",
          ).length,
        },
      };
    }

    case "list_upcoming_schedule": {
      const days = Math.min(30, Math.max(1, Number(args["days"]) || 7));
      const horizon = addDays(refDate, days);
      const dueRem = getDueReminders(db.reminders ?? [], refDate).map((r) => ({
        title: r.reminder.title,
        category: r.reminder.category,
        date: r.occurrenceDate,
        daysUntil: r.daysUntil,
        odoStatus: getCarOdoStatus(r.reminder)?.label ?? null,
      }));
      const dueEv = getDueCalendarEvents(db.events ?? [], refDate).map((e) => ({
        title: e.event.title,
        kind: e.event.kind,
        scope: e.event.scope,
        date: e.occurrenceDate,
        daysUntil: e.daysUntil,
      }));
      const dueWork = (db.workTasks ?? [])
        .filter(
          (t) =>
            normalizeWorkStage(t.status) !== "Completed" &&
            t.dueDate &&
            t.dueDate <= horizon,
        )
        .map((t) => ({
          code: t.code,
          title: t.title,
          project: t.projectName || t.company || "Work",
          stage: normalizeWorkStage(t.status),
          dueDate: t.dueDate,
        }))
        .slice(0, 12);
      const year = Number(refDate.slice(0, 4)) || 2026;
      const holidays = getCambodiaHolidays(year)
        .filter((h) => h.date >= refDate && h.date <= horizon)
        .map((h) => ({
          date: h.date,
          name: h.title,
          khName: h.khTitle ?? "",
        }));
      return {
        tool,
        data: {
          refDate,
          horizonDate: horizon,
          reminders: dueRem,
          events: dueEv,
          workTasks: dueWork,
          cambodiaHolidays: holidays,
          latestCarOdoKm: snap.latestCarOdoKm,
        },
      };
    }

    case "lookup_client_summary": {
      const query = String(args["query"] ?? "")
        .trim()
        .toLowerCase();
      const matches = db.clients
        .filter(
          (c) =>
            !query ||
            c.name.toLowerCase().includes(query) ||
            c.code.toLowerCase().includes(query) ||
            c.contact.toLowerCase().includes(query),
        )
        .slice(0, 8)
        .map((c) => {
          let billedUSD = 0;
          let owedUSD = 0;
          let docs = 0;
          for (const inv of db.invoices) {
            if (inv.clientId !== c.id) continue;
            docs += 1;
            const v = invoiceView(inv, db);
            billedUSD += v.totalUSD;
            if (v.status !== "Draft") owedUSD += v.balanceUSD;
          }
          const projectCount = db.projects.filter(
            (p) => p.clientId === c.id,
          ).length;
          return {
            code: c.code,
            name: c.name,
            status: c.status,
            projectCount,
            documentCount: docs,
            billedUSD: Math.round(billedUSD * 100) / 100,
            owedUSD: Math.round(owedUSD * 100) / 100,
          };
        });
      return {
        tool,
        data: {
          query,
          matches,
        },
      };
    }

    case "list_category_spending": {
      const scope = args["scope"] === "Studio" ? "Studio" : "Personal";
      const month =
        typeof args["month"] === "string" && /^\d{4}-\d{2}$/.test(args["month"])
          ? args["month"]
          : snap.month;
      if (scope === "Personal") {
        const personalMonthExps = db.expenses.filter(
          (e) => expenseAccount(e) === "Personal" && e.date.startsWith(month),
        );
        return {
          tool,
          data: {
            scope,
            month,
            categories: snap.categoryPace.slice(0, 12).map((c) => ({
              category: c.category,
              spentUSD: Math.round(c.spentUSD * 100) / 100,
              limitUSD: Math.round(c.limitUSD * 100) / 100,
              pct: c.pct,
              baseline3moUSD: Math.round(c.baseline3moUSD * 100) / 100,
              status: c.status,
              subCategories: summarizeSubCategories(
                personalMonthExps.filter(
                  (e) => (e.category || "Other") === c.category,
                ),
                rate,
              )
                .slice(0, 5)
                .map((s) => ({
                  subCategory: s.subCategory,
                  spentUSD: Math.round(s.totalUSD * 100) / 100,
                  count: s.count,
                })),
            })),
          },
        };
      }
      const byCat = new Map<string, number>();
      const studioMonthExps = db.expenses.filter(
        (e) => expenseAccount(e) === "Studio" && e.date.startsWith(month),
      );
      for (const e of studioMonthExps) {
        byCat.set(
          e.category,
          (byCat.get(e.category) ?? 0) + recordToUSD(e, rate),
        );
      }
      const categories = Array.from(byCat.entries())
        .map(([category, spentUSD]) => ({
          category,
          spentUSD: Math.round(spentUSD * 100) / 100,
          subCategories: summarizeSubCategories(
            studioMonthExps.filter((e) => (e.category || "Other") === category),
            rate,
          )
            .slice(0, 5)
            .map((s) => ({
              subCategory: s.subCategory,
              spentUSD: Math.round(s.totalUSD * 100) / 100,
              count: s.count,
            })),
        }))
        .sort((a, b) => b.spentUSD - a.spentUSD);
      return {
        tool,
        data: {
          scope,
          month,
          totalUSD: Math.round(snap.studioMonthTotalUSD * 100) / 100,
          categories,
        },
      };
    }
  }
}

/**
 * Compact pre-computed read-only bundle passed to /api/ai so Gemini can execute
 * its FunctionDeclarations strictly against verified TypeScript computations.
 */
export function buildReadOnlyToolBundle(
  db: DB,
  question: string,
  refDate: string = today(),
): Record<AiReadToolName, Record<string, unknown>> {
  const clientQueryMatch = db.clients.find(
    (c) =>
      c.name.trim().length >= 3 &&
      question.toLowerCase().includes(c.name.trim().toLowerCase()),
  );
  const projectQueryMatch = db.projects.find((p) => {
    const ql = question.toLowerCase();
    return (
      (p.name.trim().length >= 3 && ql.includes(p.name.trim().toLowerCase())) ||
      (p.code.trim().length >= 3 && ql.includes(p.code.trim().toLowerCase()))
    );
  });
  return {
    get_financial_summary: executeAiReadTool(
      db,
      "get_financial_summary",
      {},
      refDate,
    ).data,
    list_overdue_invoices: executeAiReadTool(
      db,
      "list_overdue_invoices",
      { limit: 10 },
      refDate,
    ).data,
    list_projects_health: executeAiReadTool(
      db,
      "list_projects_health",
      { statusFilter: "active" },
      refDate,
    ).data,
    summarize_project: executeAiReadTool(
      db,
      "summarize_project",
      { query: projectQueryMatch?.name ?? clientQueryMatch?.name ?? "" },
      refDate,
    ).data,
    list_upcoming_schedule: executeAiReadTool(
      db,
      "list_upcoming_schedule",
      { days: 14 },
      refDate,
    ).data,
    lookup_client_summary: executeAiReadTool(
      db,
      "lookup_client_summary",
      { query: clientQueryMatch?.name ?? "" },
      refDate,
    ).data,
    list_category_spending: executeAiReadTool(
      db,
      "list_category_spending",
      { scope: /\bstudio\b/i.test(question) ? "Studio" : "Personal" },
      refDate,
    ).data,
  };
}

/**
 * Instant local read-only query engine (runs offline with zero latency).
 */
export function askDataLocal(
  db: DB,
  question: string,
  refDate: string = today(),
): AiAskResponse {
  const ql = question.toLowerCase();
  const matchedProj = db.projects.find(
    (p) =>
      (p.name.trim().length >= 3 && ql.includes(p.name.trim().toLowerCase())) ||
      (p.code.trim().length >= 3 && ql.includes(p.code.trim().toLowerCase())),
  );
  if (
    matchedProj ||
    (/\bsummariz(?:e|ing)|summary\b/i.test(ql) && /\bproject\b/i.test(ql))
  ) {
    const sumRes = executeAiReadTool(
      db,
      "summarize_project",
      { query: matchedProj?.name ?? "" },
      refDate,
    );
    if (sumRes.data["found"] === true) {
      const d = sumRes.data;
      return {
        answer: `${String(d["code"])} · ${String(d["name"])} (${String(d["client"])}) is ${String(d["status"])} (${String(d["health"])}). Quote $${Number(d["quoteUSD"]).toFixed(2)}, billed $${Number(d["billedUSD"]).toFixed(2)} (collected $${Number(d["paidUSD"]).toFixed(2)}, unpaid $${Number(d["unpaidUSD"]).toFixed(2)}), costs $${Number(d["expenseUSD"]).toFixed(2)} → ${Number(d["marginPct"])}% margin.`,
        facts: [
          { label: "Status", value: String(d["status"]) },
          {
            label: "Billed / Quote",
            value: `$${Math.round(Number(d["billedUSD"]) || Number(d["quoteUSD"])).toLocaleString("en-US")}`,
          },
          {
            label: "Margin",
            value: `${Number(d["marginPct"])}%`,
          },
        ],
        routeHint: { label: "Open Projects", to: "/projects" },
        toolsUsed: ["summarize_project"],
        source: "local",
      };
    }
  }

  const snap = computeCentralIntelligence(db, refDate);
  const res = askCentralDB(db, snap, question);
  const q = question.toLowerCase();
  const toolsUsed: AiReadToolName[] = [];
  if (/\b(?:overdue|unpaid|invoice|a\/r|owe)\b/.test(q)) {
    toolsUsed.push("list_overdue_invoices");
  }
  if (/\b(?:project|pipeline|quote|health|delayed)\b/.test(q)) {
    toolsUsed.push("list_projects_health");
  }
  if (
    /\b(?:odo|prius|car|birthday|reminder|schedule|week|work|holiday)\b/.test(q)
  ) {
    toolsUsed.push("list_upcoming_schedule");
  }
  if (toolsUsed.length === 0) {
    toolsUsed.push("get_financial_summary", "list_category_spending");
  }
  const facts: AiAskFact[] = res.facts.map((f) => ({
    label: f.label,
    value: f.value,
  }));
  return {
    answer: res.answer,
    facts,
    ...(res.routeHint ? { routeHint: res.routeHint } : {}),
    toolsUsed,
    source: "local",
  };
}
