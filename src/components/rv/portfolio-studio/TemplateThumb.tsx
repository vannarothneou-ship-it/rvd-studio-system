import type { PortfolioBlock } from "@/lib/portfolio-studio/types";

export function TemplateThumb({ blocks }: { blocks: PortfolioBlock[] }) {
  return (
    <svg
      viewBox="0 0 24 12"
      aria-hidden="true"
      className="aspect-[2/1] w-full rounded-md bg-black/25 text-foreground"
    >
      {blocks.map((b) => {
        const g = b.g.L ?? b.g.P;
        if (!g) return null;
        if (b.k === "img") {
          return (
            <rect
              key={b.id}
              x={g[0] + 0.15}
              y={g[1] + 0.15}
              width={Math.max(0.2, g[2] - 0.3)}
              height={Math.max(0.2, g[3] - 0.3)}
              rx={0.6}
              fill="currentColor"
              opacity={0.45}
            />
          );
        }
        return (
          <rect
            key={b.id}
            x={g[0] + 0.2}
            y={g[1] + 0.3}
            width={Math.max(0.2, g[2] - 0.4)}
            height={Math.min(g[3], b.k === "h" ? 1.2 : 0.5)}
            rx={0.2}
            fill="currentColor"
            opacity={0.85}
          />
        );
      })}
    </svg>
  );
}
