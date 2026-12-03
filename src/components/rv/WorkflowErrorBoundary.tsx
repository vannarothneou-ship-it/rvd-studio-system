import {
  Component,
  useEffect,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  Link,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { reportLovableError } from "@/lib/lovable-error-reporting";

type WorkflowBoundaryProps = {
  name: string;
  children: ReactNode;
};

type WorkflowBoundaryState = {
  hasError: boolean;
};

export class WorkflowComponentBoundary extends Component<
  WorkflowBoundaryProps,
  WorkflowBoundaryState
> {
  override state: WorkflowBoundaryState = { hasError: false };

  static override getDerivedStateFromError(): WorkflowBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo) {
    reportLovableError(error, { boundary: this.props.name });
  }

  private retry = () => {
    this.setState({ hasError: false });
  };

  override render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <section
        role="alert"
        className="rounded-xl border border-border bg-muted/40 p-4"
      >
        <h3 className="text-sm font-semibold text-foreground">
          This section couldn't load
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          The rest of your workspace is still available. Try loading this
          section again.
        </p>
        <button
          type="button"
          onClick={this.retry}
          className="mt-3 min-h-10 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted"
        >
          Retry section
        </button>
      </section>
    );
  }
}

export function WorkflowRouteError({
  error,
  reset,
}: ErrorComponentProps) {
  const router = useRouter();

  useEffect(() => {
    reportLovableError(error, { boundary: "workflow_route_error" });
  }, [error]);

  return (
    <main
      role="alert"
      className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-center justify-center px-4 py-12 text-center"
    >
      <h1 className="text-xl font-semibold tracking-tight text-foreground">
        This workflow couldn't load
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your saved studio data has not been intentionally changed. Try again,
        or return to the dashboard while this section recovers.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            void router.invalidate();
            reset();
          }}
          className="min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Try again
        </button>
        <Link
          to="/"
          className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-muted"
        >
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
