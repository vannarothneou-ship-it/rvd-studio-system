import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { WorkflowComponentBoundary, WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader, SlidingTabs } from "@/components/rv/ui";
import { SkeletonCard } from "@/components/rv/Skeletons";
import {
  useDB,
  setDB,
  saveCaseStudy,
  caseStudyKey,
  designOutputSummary,
  type ShowcaseWorkItem,
  type DesignMedia,
  type CaseStudyDoc,
} from "@/lib/store";

const LazyPortfolioGallerySection = lazy(() =>
  import("@/components/rv/PortfolioShowcase").then((m) => ({
    default: m.PortfolioGallerySection,
  })),
);
const LazyPortfolioLibrary = lazy(() =>
  import("@/components/rv/PortfolioLibrary").then((m) => ({
    default: m.PortfolioLibrary,
  })),
);
const LazyPortfolioStudio = lazy(() =>
  import("@/components/rv/portfolio-studio/PortfolioStudio").then((m) => ({
    default: m.PortfolioStudio,
  })),
);
const LazyPortfolioMigrationPanel = lazy(() =>
  import("@/components/rv/PortfolioMigrationPanel").then((m) => ({
    default: m.PortfolioMigrationPanel,
  })),
);
const LazyCaseStudyBuilder = lazy(() =>
  import("@/components/rv/CaseStudyBuilder").then((m) => ({
    default: m.CaseStudyBuilder,
  })),
);

type PortfolioView = "gallery" | "studio" | "library";
function normalizePortfolioView(value: unknown): PortfolioView | undefined {
  if (value === "gallery" || value === "summary") return "gallery";
  if (value === "studio") return "studio";
  if (value === "library" || value === "migration") return "library";
  return undefined;
}

export const Route = createFileRoute("/portfolio")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { view?: PortfolioView } => {
    const normalized = normalizePortfolioView(search["view"]);
    return normalized ? { view: normalized } : {};
  },
  head: () => ({
    meta: [
      { title: "Portfolio · RothVan Studio" },
      {
        name: "description",
        content:
          "Curate RothVan Design work, portfolio highlights, visual deck builder and case studies.",
      },
    ],
  }),
  component: PortfolioPage,
  errorComponent: WorkflowRouteError,
});

function PortfolioPage() {
  const db = useDB((state) => state);
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [view, setView] = useState<PortfolioView>(search["view"] ?? "gallery");
  const [projectFilter, setProjectFilter] = useState("All");
  const [showMigration, setShowMigration] = useState(false);
  const [caseStudyItem, setCaseStudyItem] = useState<ShowcaseWorkItem | null>(
    null,
  );
  const output = useMemo(() => designOutputSummary(db), [db]);
  const items = useMemo(
    () =>
      projectFilter === "All"
        ? output.items
        : output.items.filter((item) => item.projectGroup === projectFilter),
    [output.items, projectFilter],
  );

  const searchView = search["view"];
  useEffect(() => {
    setView(searchView ?? "gallery");
  }, [searchView]);

  const changeView = (next: PortfolioView) => {
    setView(next);
    void navigate({ to: "/portfolio", search: { view: next } });
  };

  const openSource = (item: ShowcaseWorkItem) => {
    if (item.source === "studio") {
      void navigate({ to: "/projects" });
      toast.info("Open the project to manage its files and details.");
    } else {
      void navigate({ to: "/projects", search: { view: "tasks" } });
      toast.info(
        "Open the matching work task to manage its files and details.",
      );
    }
  };

  const toggleFeatured = (item: ShowcaseWorkItem) => {
    setDB((current) =>
      item.source === "work"
        ? {
            ...current,
            workTasks: (current.workTasks ?? []).map((task) =>
              task.id === item.id
                ? { ...task, featured: !task.featured }
                : task,
            ),
          }
        : {
            ...current,
            projects: current.projects.map((project) =>
              project.id === item.id
                ? { ...project, featured: !project.featured }
                : project,
            ),
          },
    );
  };

  const persistCaseStudy = (doc: CaseStudyDoc, updatedMedia: DesignMedia[]) => {
    setDB((current) => {
      const withMedia =
        doc.source === "work"
          ? {
              ...current,
              workTasks: (current.workTasks ?? []).map((task) =>
                task.id === doc.itemId
                  ? { ...task, media: updatedMedia }
                  : task,
              ),
            }
          : {
              ...current,
              projects: current.projects.map((project) =>
                project.id === doc.itemId
                  ? { ...project, media: updatedMedia }
                  : project,
              ),
            };
      return saveCaseStudy(withMedia, doc);
    });
    setCaseStudyItem(null);
    toast.success("Case study saved");
  };

  return (
    <>
      <PageHeader
        title="Portfolio"
        subtitle="Curated visual works, deck studio, and cloud assets"
        owner={db.settings.ownerName}
        action={
          <SlidingTabs
            size="sm"
            value={view}
            onChange={changeView}
            options={[
              { id: "gallery", label: "Gallery" },
              { id: "studio", label: "Deck Studio" },
              { id: "library", label: "Cloud Library" },
            ]}
          />
        }
      />

      {view === "gallery" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">
                {items.length} {items.length === 1 ? "work" : "works"}
              </span>
              <span>·</span>
              <span>{output.mediaCount} visuals</span>
              <span>·</span>
              <span>{output.completedTotal} completed</span>
            </div>
            <select
              aria-label="Filter portfolio by project"
              value={projectFilter}
              onChange={(event) => setProjectFilter(event.target.value)}
              className="field h-9 min-w-0 max-w-full py-1 text-xs sm:w-56"
            >
              <option value="All">All projects</option>
              {output.byProjectGroup.map((group) => (
                <option key={group.projectGroup} value={group.projectGroup}>
                  {group.projectGroup}
                </option>
              ))}
            </select>
          </div>
          <WorkflowComponentBoundary name="portfolio_gallery">
            <Suspense fallback={<SkeletonCard lines={5} className="h-[340px]" />}>
              <LazyPortfolioGallerySection
                items={items}
                onOpenPreviewOrAttach={openSource}
                onManage={openSource}
                onToggleFeatured={toggleFeatured}
                onAddNewCompleted={() =>
                  void navigate({ to: "/projects", search: { view: "tasks" } })
                }
                onOpenCaseStudy={setCaseStudyItem}
              />
            </Suspense>
          </WorkflowComponentBoundary>
        </div>
      ) : view === "studio" ? (
        <WorkflowComponentBoundary name="portfolio_deck_studio">
          <Suspense fallback={<SkeletonCard lines={6} className="h-[520px]" />}>
            <LazyPortfolioStudio />
          </Suspense>
        </WorkflowComponentBoundary>
      ) : (
        <div className="space-y-4">
          <Suspense fallback={<SkeletonCard lines={6} className="h-[520px]" />}>
            <LazyPortfolioLibrary />
          </Suspense>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Local Portfolio Migration
                </h3>
                <p className="text-xs text-muted-foreground">
                  Move existing browser-stored project media into your Cloud Library.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMigration((v) => !v)}
                className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/40"
              >
                {showMigration ? "Hide migration" : "Open migration tool"}
              </button>
            </div>
            {showMigration && (
              <div className="mt-4">
                <WorkflowComponentBoundary name="portfolio_migration">
                  <Suspense fallback={<SkeletonCard lines={5} className="h-[320px]" />}>
                    <LazyPortfolioMigrationPanel db={db} />
                  </Suspense>
                </WorkflowComponentBoundary>
              </div>
            )}
          </div>
        </div>
      )}

      {caseStudyItem && (
        <WorkflowComponentBoundary name="portfolio_case_study">
          <Suspense fallback={null}>
          <LazyCaseStudyBuilder
            item={caseStudyItem}
            existingDoc={
              db.caseStudies?.[
                caseStudyKey(caseStudyItem.source, caseStudyItem.id)
              ]
            }
            ownerName={db.settings.ownerName}
            onClose={() => setCaseStudyItem(null)}
            onSave={persistCaseStudy}
          />
          </Suspense>
        </WorkflowComponentBoundary>
      )}
    </>
  );
}
