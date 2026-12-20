import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { WorkflowRouteError } from "@/components/rv/WorkflowErrorBoundary";
import { useUIStore } from "@/lib/ui-store";

export const Route = createFileRoute("/finance")({
  head: () => ({
    meta: [{ title: "Studio Money · RothVan Studio" }],
  }),
  component: FinanceRedirectPage,
  errorComponent: WorkflowRouteError,
});

function FinanceRedirectPage() {
  const navigate = useNavigate();
  const setScope = useUIStore((s) => s.setScope);

  useEffect(() => {
    setScope("Studio");
    void navigate({ to: "/personal", replace: true });
  }, [navigate, setScope]);

  return null;
}
