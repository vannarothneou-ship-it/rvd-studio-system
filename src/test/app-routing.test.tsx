import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  EmptyState,
  SkeletonCard,
  SkeletonPage,
} from "@/components/rv/Skeletons";
import { routeTree } from "@/routeTree.gen";

describe("App routing", () => {
  it("matches every existing and Phase 1 route cleanly", () => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
    expect(router.matchRoutes("/calendar").at(-1)?.routeId).toBe("/calendar");
    expect(router.matchRoutes("/more").at(-1)?.routeId).toBe("/more");
    expect(router.matchRoutes("/studio").at(-1)?.routeId).toBe("/studio");
    expect(router.matchRoutes("/work").at(-1)?.routeId).toBe("/work");
    expect(router.matchRoutes("/personal").at(-1)?.routeId).toBe("/personal");
    expect(router.matchRoutes("/finance").at(-1)?.routeId).toBe("/finance");
    expect(router.matchRoutes("/clients").at(-1)?.routeId).toBe("/clients");
    expect(router.matchRoutes("/projects").at(-1)?.routeId).toBe("/projects");
    expect(router.matchRoutes("/invoices").at(-1)?.routeId).toBe("/invoices");
    expect(router.matchRoutes("/invoices/new").at(-1)?.routeId).toBe(
      "/invoices/$id",
    );
    expect(router.matchRoutes("/services").at(-1)?.routeId).toBe("/services");
    expect(router.matchRoutes("/settings").at(-1)?.routeId).toBe("/settings");
    expect(router.matchRoutes("/print/sample-id").at(-1)?.routeId).toBe(
      "/print/$id",
    );
  });

  it("renders shared skeleton and empty-state primitives cleanly", () => {
    const skelHtml = renderToStaticMarkup(<SkeletonPage />);
    const cardHtml = renderToStaticMarkup(<SkeletonCard lines={2} />);
    const emptyHtml = renderToStaticMarkup(
      <EmptyState title="No items" description="Add one now" />,
    );

    expect(skelHtml).toContain("Loading view");
    expect(cardHtml).toContain("glass");
    expect(emptyHtml).toContain("No items");
    expect(emptyHtml).toContain("Add one now");
  });
});
