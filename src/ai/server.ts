import {
  FunctionCallingConfigMode,
  type FunctionDeclaration,
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
} from "@google/genai";
import { aiApiRequestSchema, type AiReadToolName } from "./types";

export const AI_MODEL = "gemini-4-hydrogen";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 24;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function jsonReply(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

function checkRateLimit(ip: string): number | null {
  const now = Date.now();
  const bucket = ipBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return null;
  }
  if (bucket.count >= RATE_MAX_REQ) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }
  bucket.count += 1;
  return null;
}

function isAllowedOriginHeader(
  request: Request,
  envObj?: Record<string, unknown>,
): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const reqHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (reqHost && originHost === reqHost) return true;

  const extra =
    typeof envObj?.["ALLOWED_ORIGIN"] === "string"
      ? envObj["ALLOWED_ORIGIN"]
      : (process.env["ALLOWED_ORIGIN"] ?? "");
  if (extra) {
    const allowed = extra
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.some((a) => a === origin.toLowerCase() || a === originHost)) {
      return true;
    }
  }
  return false;
}

function resolveApiKey(envObj?: Record<string, unknown>): string {
  const fromEnvObj =
    typeof envObj?.["GEMINI_API_KEY"] === "string"
      ? envObj["GEMINI_API_KEY"]
      : typeof envObj?.["GOOGLE_GENERATIVE_AI_API_KEY"] === "string"
        ? envObj["GOOGLE_GENERATIVE_AI_API_KEY"]
        : "";
  return (
    fromEnvObj ||
    process.env["GEMINI_API_KEY"] ||
    process.env["GOOGLE_GENERATIVE_AI_API_KEY"] ||
    ""
  ).trim();
}

function createAiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function resolveUpstreamStatus(err: unknown): number {
  const rawStatus = (err as { status?: unknown; code?: unknown } | null)
    ?.status;
  if (typeof rawStatus === "number" && rawStatus >= 400 && rawStatus < 600) {
    return rawStatus;
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (/not configured/i.test(msg)) return 503;
  if (/429|resource_exhausted|quota/i.test(msg)) return 429;
  if (/403|permission_denied|api_key/i.test(msg)) return 502;
  return 502;
}

function safePublicAiError(status: number, err: unknown): string {
  if (status === 503) {
    return "AI service is not configured. Check GEMINI_API_KEY in Settings > Secrets.";
  }
  if (status === 429) {
    return "AI service quota reached. Please try again in a moment.";
  }
  const msg = err instanceof Error ? err.message : "";
  if (/json/i.test(msg)) {
    return "AI returned an unreadable response. Please rephrase and try again.";
  }
  return "AI assistant could not complete that request right now.";
}

const READ_ONLY_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_financial_summary",
    description:
      "Read overall Studio and Personal liquid balances, 3-month average income/burn, savings rate, runway months, and A/R totals.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          description: "Scope filter: 'All', 'Studio', or 'Personal'.",
        },
      },
    },
  },
  {
    name: "list_overdue_invoices",
    description:
      "Read unpaid and overdue Studio invoices with client names, due dates, and remaining balances.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: {
          type: Type.NUMBER,
          description: "Max number of invoices to inspect (default 10).",
        },
      },
    },
  },
  {
    name: "list_projects_health",
    description:
      "Read active and delayed Studio projects, pipeline value, unbilled accepted quotes, and deadlines.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        statusFilter: {
          type: Type.STRING,
          description: "Filter: 'active', 'delayed', or 'all'.",
        },
      },
    },
  },
  {
    name: "summarize_project",
    description:
      "Summarize a single Studio project with status, schedule health, quote amount, billed vs paid vs unpaid totals, logged expenses, profit margin, linked documents, and active tasks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Project code, project name, or client name.",
        },
      },
    },
  },
  {
    name: "list_upcoming_schedule",
    description:
      "Read upcoming tasks, calendar events, birthdays, Cambodia holidays, and Prius car ODO maintenance reminders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        days: {
          type: Type.NUMBER,
          description: "Number of upcoming days to inspect (1-30).",
        },
      },
    },
  },
  {
    name: "lookup_client_summary",
    description:
      "Look up client billing totals, outstanding balance, and project counts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Client name or partial name.",
        },
      },
    },
  },
  {
    name: "list_category_spending",
    description:
      "Read current-month Personal or Studio spending by category against budget limits and 3-month averages.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          description: "'Personal' or 'Studio'.",
        },
      },
    },
  },
];

export const QUICK_ADD_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "createTransaction",
    description:
      "Prepare an expense or income confirm card (Personal or Studio, USD or KHR) with category, subCategory, payment method, and date.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        txType: {
          type: Type.STRING,
          description: "'expense' or 'income'.",
        },
        account: {
          type: Type.STRING,
          description: "'Personal' or 'Studio'.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive numeric amount in the chosen currency, or 0.",
        },
        currency: {
          type: Type.STRING,
          description: "'USD' or 'KHR'.",
        },
        category: {
          type: Type.STRING,
          description:
            "Expense category (Food, Prius 2012, Transportation, Utilities, Kid, Personal Spending, Medical & Healthcare, Saving & Investing, Software and subscriptions, Printing and production, Other) or income source.",
        },
        subCategory: {
          type: Type.STRING,
          description:
            "Specific sub-category inside category (e.g. 'Coffee & Drinks', 'Lunch', 'Dinner', 'Groceries' under Food; 'Gasoline', 'Ride-hailing (Grab / PassApp)' under Transportation; 'Fuel', 'Oil & Fluids' under Prius 2012).",
        },
        vendor: {
          type: Type.STRING,
          description: "'Debit' or 'Credit'.",
        },
        description: {
          type: Type.STRING,
          description: "Concise item, vendor, or note.",
        },
        date: {
          type: Type.STRING,
          description: "Resolved ISO date YYYY-MM-DD.",
        },
      },
      required: [
        "txType",
        "account",
        "amount",
        "currency",
        "category",
        "description",
        "date",
      ],
    },
  },
  {
    name: "createTask",
    description: "Prepare a Studio/Work deliverable task confirm card.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        workProject: {
          type: Type.STRING,
          description: "Work project tag (e.g. DBG, Connexion, OCIC).",
        },
        title: {
          type: Type.STRING,
          description: "Concise deliverable task title.",
        },
        artworkCount: {
          type: Type.NUMBER,
          description: "Piece count >= 1.",
        },
        date: {
          type: Type.STRING,
          description: "Due date YYYY-MM-DD.",
        },
      },
      required: ["workProject", "title", "date"],
    },
  },
  {
    name: "createReminder",
    description:
      "Prepare a reminder confirm card (Car service ODO mileage, yearly Birthday, Bill/Rent, or General reminder).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        reminderCategory: {
          type: Type.STRING,
          description: "'car-odo', 'birthday', 'bill', or 'general'.",
        },
        title: {
          type: Type.STRING,
          description: "Reminder title.",
        },
        date: {
          type: Type.STRING,
          description: "Target or check date YYYY-MM-DD.",
        },
        odoKm: {
          type: Type.NUMBER,
          description:
            "Target odometer km when reminderCategory='car-odo', else 0.",
        },
        recurrence: {
          type: Type.STRING,
          description: "'none', 'daily', 'weekly', 'monthly', or 'yearly'.",
        },
        description: {
          type: Type.STRING,
          description: "Optional context note.",
        },
      },
      required: ["reminderCategory", "title", "date", "recurrence"],
    },
  },
  {
    name: "createInvoice",
    description:
      "Prepare a Studio Invoice or Quotation draft confirm card for a client.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        docKind: {
          type: Type.STRING,
          description: "'Invoice' or 'Quotation'.",
        },
        clientName: {
          type: Type.STRING,
          description: "Client name.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Numeric amount in chosen currency, or 0.",
        },
        currency: {
          type: Type.STRING,
          description: "'USD' or 'KHR'.",
        },
        description: {
          type: Type.STRING,
          description: "Service scope or line-item title.",
        },
        date: {
          type: Type.STRING,
          description: "Due date or valid-until ISO date YYYY-MM-DD.",
        },
      },
      required: [
        "docKind",
        "clientName",
        "amount",
        "currency",
        "description",
        "date",
      ],
    },
  },
  {
    name: "convertDocument",
    description:
      "Prepare a confirm card to convert an existing Quotation, Agreement, or Invoice into the next document type.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        sourceQuery: {
          type: Type.STRING,
          description: "Document number (e.g. QUO-2026-002) or client name.",
        },
        targetKind: {
          type: Type.STRING,
          description:
            "Target document kind: 'Agreement', 'Invoice', or 'Delivery note'.",
        },
      },
      required: ["sourceQuery", "targetKind"],
    },
  },
  {
    name: "createCalendarEvent",
    description:
      "Prepare a Studio, Personal, or Work calendar event/deadline confirm card.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventScope: {
          type: Type.STRING,
          description: "'Studio', 'Personal', or 'Work'.",
        },
        title: {
          type: Type.STRING,
          description: "Event title.",
        },
        date: {
          type: Type.STRING,
          description: "ISO date YYYY-MM-DD.",
        },
        description: {
          type: Type.STRING,
          description: "Optional context note.",
        },
      },
      required: ["eventScope", "title", "date"],
    },
  },
];

function mapFunctionCallToQuickAddParsed(
  name: string | undefined,
  args: Record<string, unknown>,
  fallbackDate: string,
): Record<string, unknown> {
  if (name === "createTransaction") {
    return {
      proposalKind: args["txType"] === "income" ? "income" : "expense",
      account: args["account"] === "Studio" ? "Studio" : "Personal",
      amount: Number(args["amount"]) || 0,
      currency: args["currency"] === "KHR" ? "KHR" : "USD",
      category: String(args["category"] ?? "Other"),
      subCategory: String(args["subCategory"] ?? ""),
      vendor: args["vendor"] === "Credit" ? "Credit" : "Debit",
      description: String(args["description"] ?? "Item"),
      date: String(args["date"] ?? fallbackDate),
    };
  }
  if (name === "createTask") {
    return {
      proposalKind: "work-task",
      workProject: String(args["workProject"] ?? "DBG"),
      title: String(args["title"] ?? "Task"),
      artworkCount: Math.max(1, Number(args["artworkCount"]) || 1),
      description: String(args["title"] ?? "Task"),
      date: String(args["date"] ?? fallbackDate),
    };
  }
  if (name === "createReminder") {
    return {
      proposalKind: "reminder",
      reminderCategory: String(args["reminderCategory"] ?? "general"),
      title: String(args["title"] ?? "Reminder"),
      odoKm: Number(args["odoKm"]) || 0,
      recurrence: String(args["recurrence"] ?? "none"),
      description: String(args["description"] ?? args["title"] ?? "Reminder"),
      date: String(args["date"] ?? fallbackDate),
    };
  }
  if (name === "createInvoice") {
    return {
      proposalKind: "invoice",
      docKind: args["docKind"] === "Quotation" ? "Quotation" : "Invoice",
      clientName: String(args["clientName"] ?? "Studio Client"),
      amount: Number(args["amount"]) || 0,
      currency: args["currency"] === "KHR" ? "KHR" : "USD",
      description: String(args["description"] ?? "Design services"),
      date: String(args["date"] ?? fallbackDate),
    };
  }
  if (name === "convertDocument") {
    return {
      proposalKind: "convert-doc",
      sourceQuery: String(args["sourceQuery"] ?? ""),
      targetKind: String(args["targetKind"] ?? "Invoice"),
      description: String(args["sourceQuery"] ?? "Convert document"),
      date: fallbackDate,
    };
  }
  if (name === "createCalendarEvent") {
    return {
      proposalKind: "event",
      eventScope: String(args["eventScope"] ?? "Work"),
      title: String(args["title"] ?? "Event"),
      description: String(args["description"] ?? args["title"] ?? "Event"),
      date: String(args["date"] ?? fallbackDate),
    };
  }
  return args;
}

export async function handleAiRequest(
  request: Request,
  env?: unknown,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonReply({ error: "Method not allowed." }, 405);
  }

  const envObj =
    typeof env === "object" && env !== null
      ? (env as Record<string, unknown>)
      : undefined;

  if (!isAllowedOriginHeader(request, envObj)) {
    return jsonReply({ error: "Origin not permitted." }, 403);
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return jsonReply({ error: "Content-Type must be application/json." }, 415);
  }

  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local";
  const retryAfterSec = checkRateLimit(clientIp);
  if (retryAfterSec !== null) {
    return jsonReply(
      { error: "Too many AI requests. Please wait a moment." },
      429,
      { "retry-after": String(retryAfterSec) },
    );
  }

  const rawText = await request.text();
  if (rawText.length > 64_000) {
    return jsonReply({ error: "AI request payload too large." }, 413);
  }

  let bodyJson: unknown;
  try {
    bodyJson = JSON.parse(rawText);
  } catch {
    return jsonReply({ error: "Invalid JSON request body." }, 400);
  }

  const parsedReq = aiApiRequestSchema.safeParse(bodyJson);
  if (!parsedReq.success) {
    return jsonReply({ error: "Invalid AI request parameters." }, 400);
  }

  const apiKey = resolveApiKey(envObj);
  if (!apiKey) {
    return jsonReply(
      { error: safePublicAiError(503, new Error("not configured")) },
      503,
    );
  }

  const ai = createAiClient(apiKey);
  const req = parsedReq.data;

  try {
    if (req.mode === "quick-add") {
      const clientList = req.clients
        .slice(0, 60)
        .map((c) => c.name)
        .join(", ");
      const docList = req.documents
        .slice(0, 40)
        .map((d) => `${d.no} (${d.kind}, ${d.clientName})`)
        .join(", ");
      const res = await ai.models.generateContent({
        model: AI_MODEL,
        contents: `Reference today date: ${req.refDate}\nKnown clients: ${clientList || "None"}\nExisting documents: ${docList || "None"}\nWork projects: ${req.workProjects.join(", ") || "DBG, Connexion, OCIC"}\nDefault invoice due days: ${req.dueDays}\n\nUser input: "${req.prompt}"`,
        config: {
          systemInstruction:
            "Select the single matching confirm-card function tool for RothVan Studio Ledger (Phnom Penh, USD & KHR, Khmer & English). Use convertDocument when converting an existing quotation/agreement/invoice; createInvoice for new client invoices/quotes; createReminder for birthdays (recurrence='yearly') and car ODO mileage (reminderCategory='car-odo'); createTask for studio work items; createCalendarEvent for calendar milestones/events; createTransaction for expenses or income (auto-picking category and subCategory: e.g. coffee -> Food / Coffee & Drinks, gasoline -> Transportation / Gasoline, ptt fuel -> Prius 2012 / Fuel). Never invent missing amounts.",
          tools: [{ functionDeclarations: QUICK_ADD_TOOL_DECLARATIONS }],
          toolConfig: {
            functionCallingConfig: {
              mode: FunctionCallingConfigMode.ANY,
            },
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const call = res.functionCalls?.[0];
      const parsed = call
        ? mapFunctionCallToQuickAddParsed(
            call.name,
            (call.args ?? {}) as Record<string, unknown>,
            req.refDate,
          )
        : (JSON.parse((res.text ?? "{}").trim()) as Record<string, unknown>);
      return jsonReply({ ok: true, parsed }, 200);
    }

    if (req.mode === "ask") {
      const contents: Content[] = [
        {
          role: "user",
          parts: [
            {
              text: `Reference date: ${req.refDate}. Answer this question strictly using the read-only query tools (do not invent any numbers): ${req.question}`,
            },
          ],
        },
      ];
      const toolsUsed = new Set<AiReadToolName>();

      let response = await ai.models.generateContent({
        model: AI_MODEL,
        contents,
        config: {
          systemInstruction:
            "You are the read-only studio & finance analyst for RothVan Design (Phnom Penh). Call the read-only tools to get verified numbers, then answer concisely in 2-3 sentences citing only numbers returned by the tools. Support both English and Khmer cleanly.",
          tools: [{ functionDeclarations: READ_ONLY_TOOL_DECLARATIONS }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      for (let turn = 0; turn < 2; turn++) {
        const calls = response.functionCalls;
        const modelContent = response.candidates?.[0]?.content;
        if (!calls || calls.length === 0 || !modelContent) break;

        contents.push(modelContent);
        const toolResponseParts = calls.map((fc) => {
          const toolName = fc.name as AiReadToolName;
          toolsUsed.add(toolName);
          const payload =
            req.toolSnapshot[toolName] ??
            ({ note: "No records found for this query." } as Record<
              string,
              unknown
            >);
          return {
            functionResponse: {
              ...(fc.id ? { id: fc.id } : {}),
              name: fc.name ?? "get_financial_summary",
              response: { result: payload },
            },
          };
        });
        contents.push({ role: "user", parts: toolResponseParts });

        response = await ai.models.generateContent({
          model: AI_MODEL,
          contents,
          config: {
            systemInstruction:
              "Summarize the tool outputs concisely in 2-3 plain-language sentences. Never invent or extrapolate any figures not in the tool outputs.",
            tools: [{ functionDeclarations: READ_ONLY_TOOL_DECLARATIONS }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      }

      const answer = (response.text ?? "").trim();
      if (!answer) {
        return jsonReply(
          { error: "AI returned an empty answer. Please try again." },
          502,
        );
      }
      return jsonReply(
        {
          ok: true,
          answer,
          toolsUsed: Array.from(toolsUsed),
        },
        200,
      );
    }

    if (req.mode === "brief") {
      const res = await ai.models.generateContent({
        model: AI_MODEL,
        contents: `Brief type: ${req.briefKind} (${req.refDate})\nVerified metrics JSON:\n${JSON.stringify(req.metrics)}`,
        config: {
          systemInstruction:
            "Write a crisp 2-sentence studio & finance executive summary and 3 concise next-step bullets strictly explaining the verified JSON metrics provided. Never invent numbers.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              bullets: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["summary", "bullets"],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const parsed = JSON.parse((res.text ?? "{}").trim()) as {
        summary?: string;
        bullets?: string[];
      };
      return jsonReply(
        {
          ok: true,
          summary: parsed.summary ?? "",
          bullets: Array.isArray(parsed.bullets)
            ? parsed.bullets.slice(0, 4)
            : [],
        },
        200,
      );
    }

    // req.mode === "draft"
    const res = await ai.models.generateContent({
      model: AI_MODEL,
      contents: `Draft kind: ${req.draftKind}\nContext: ${JSON.stringify(req.context)}`,
      config: {
        systemInstruction:
          "You draft concise, warm, professional client notes, agreement clauses, or payment/quote follow-up messages for RothVan Design (Phnom Penh). Use only the exact amounts, invoice numbers, and dates provided in context. Return plain text only (no markdown headings).",
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    const text = (res.text ?? "").trim();
    return jsonReply({ ok: true, text }, 200);
  } catch (err) {
    console.error("AI endpoint error:", err);
    const status = resolveUpstreamStatus(err);
    return jsonReply({ error: safePublicAiError(status, err) }, status);
  }
}
