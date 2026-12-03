import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, FolderKanban } from "lucide-react";
import { cn } from "@/lib/utils";

type WorkspaceSection = "client-projects" | "work-portfolio";

export function ProjectsWorkspaceNav({
  active,
}: {
  active: WorkspaceSection;
}) {
  const links = [
    {
      id: "client-projects" as const,
      label: "Client Projects",
      description: "Studio pipeline, schedules & billing",
      to: "/projects" as const,
      icon: FolderKanban,
    },
    {
      id: "work-portfolio" as const,
      label: "Work & Portfolio",
      description: "Internal tasks, case studies & gallery",
      to: "/work" as const,
      icon: BriefcaseBusiness,
    },
  ];

  return (
    <nav
      aria-label="Projects workspace"
      className="mb-5 grid grid-cols-1 gap-2 rounded-2xl border border-border/80 bg-card/55 p-2 sm:grid-cols-2"
    >
      {links.map((item) => {
        const Icon = item.icon;
        const selected = active === item.id;
        return (
          <Link
            key={item.id}
            to={item.to}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "flex min-h-14 items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors",
              selected
                ? "border-primary/45 bg-primary/10 text-foreground"
                : "border-transparent text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground",
            )}
          >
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
              <span className="block text-sm font-semibold">{item.label}</span>
              <span className="mt-0.5 block truncate text-[0.68rem] text-muted-foreground">
                {item.description}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
