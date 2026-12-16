// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

function readNodeRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function writeWebResponseToNode(
  webRes: Response,
  res: ServerResponse,
): Promise<void> {
  res.statusCode = webRes.status;
  const setCookies =
    typeof webRes.headers.getSetCookie === "function"
      ? webRes.headers.getSetCookie()
      : [];
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie" && setCookies.length > 0) return;
    res.setHeader(key, value);
  });
  if (setCookies.length > 0) {
    res.setHeader("set-cookie", setCookies);
  }
  const arrBuf = await webRes.arrayBuffer();
  res.end(Buffer.from(arrBuf));
}

function devApiRoutesPlugin(): Plugin {
  return {
    name: "rothvan-dev-api-routes",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? "";
        if (!rawUrl.startsWith("/api/")) {
          next();
          return;
        }
        try {
          const entryMod = (await server.ssrLoadModule("/src/server.ts")) as {
            default?: {
              fetch?: (
                request: Request,
                env: unknown,
                ctx: unknown,
              ) => Promise<Response> | Response;
            };
          };
          const fetchFn = entryMod.default?.fetch;
          if (!fetchFn) {
            next();
            return;
          }

          const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
            .split(",")[0]
            ?.trim()
            .toLowerCase();
          const proto = forwardedProto === "https" ? "https" : "http";
          const origin = `${proto}://${req.headers.host || "localhost:3000"}`;
          const fullUrl = new URL(rawUrl, origin).toString();
          const method = (req.method || "GET").toUpperCase();
          const hasBody = method !== "GET" && method !== "HEAD";
          const bodyBuffer = hasBody ? await readNodeRequestBody(req) : null;
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (Array.isArray(value)) {
              for (const v of value) headers.append(key, v);
            } else if (typeof value === "string") {
              headers.set(key, value);
            }
          }
          const webReq = new Request(fullUrl, {
            method,
            headers,
            ...(hasBody && bodyBuffer
              ? { body: new Uint8Array(bodyBuffer) }
              : {}),
          });
          const webRes = await fetchFn(webReq, process.env, {});
          await writeWebResponseToNode(webRes, res);
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

// Vercel sets VERCEL during its build. Override the preset so Nitro emits
// the Vercel Build Output API instead of the config wrapper default target.
const isVercel = Boolean(process.env["VERCEL"]);

export default defineConfig({
  ...(isVercel ? { nitro: { preset: "vercel" } } : {}),
  plugins: [devApiRoutesPlugin()],
  vite: {
    server: {
      allowedHosts: true,
      hmr: { overlay: false },
    },
    optimizeDeps: {
      include: [
        "@dnd-kit/core",
        "@dnd-kit/utilities",
        "@tanstack/react-query",
        "@tanstack/react-router",
        "clsx",
        "cmdk",
        "d3",
        "dexie",
        "lucide-react",
        "motion/react",
        "sonner",
        "tailwind-merge",
        "zod",
        "zustand",
      ],
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
