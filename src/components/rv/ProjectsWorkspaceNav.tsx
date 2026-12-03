import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, FolderKanban, Images } from "lucide-react";
import { cn } from "@/lib/utils";

type WorkspaceSection = "client-projects" | "work-tasks" | "portfolio";

const links = [
  {
    id: "client-projects" as const,
    label: "Client Projects",
    description: "Studio pipeline, schedules & billing",
    to: "/projects" as const,
    icon: FolderKanban,
  },
  {
    id: "work-tasks" as const,
    label: "Work Tasks",
    description: "Internal work, deadlines & progress",
    to: "/projects" as const,
    search: { view: "tasks" as const },
    icon: BriefcaseBusiness,
  },
  {
    id: "portfolio" as const,
    label: "Portfolio",
    description: "Selected work, gallery & case studies",
    to: "/portfolio" as const,
    icon: Images,
  },
];

export function ProjectsWorkspaceNav({ active }: { active: WorkspaceSection }) {
  return (
    <nav
      aria-label="Projects workspace"
      className="mb-5 grid grid-cols-1 gap-2 rounded-2xl border border-border/80 bg-card/55 p-2 sm:grid-cols-3"
    >
      {links.map((item) => {
        const Icon = item.icon;
        const selected = active === item.id;
        const linkClass = cn(
          "flex min-h-14 min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors",
          selected
            ? "border-primary/45 bg-primary/10 text-foreground"
            : "border-transparent text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground",
        );
        const content = (
          <>
            <span
              className={cn(
                "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
                selected
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">
                {item.label}
              </span>
              <span className="mt-0.5 hidden truncate text-[0.68rem] text-muted-foreground sm:block">
                {item.description}
              </span>
            </span>
          </>
        );
        if (item.id === "work-tasks") {
          return (
            <Link
              key={item.id}
              to="/projects"
              search={{ view: "tasks" }}
              aria-current={selected ? "page" : undefined}
              className={linkClass}
            >
              {content}
            </Link>
          );
        }
        if (item.id === "portfolio") {
          return (
            <Link
              key={item.id}
              to="/portfolio"
              aria-current={selected ? "page" : undefined}
              className={linkClass}
            >
              {content}
            </Link>
          );
        }
        return (
          <Link
            key={item.id}
            to="/projects"
            aria-current={selected ? "page" : undefined}
            className={linkClass}
          >
            {content}
          </Link>
        );
      })}
    </nav>
  );
}
