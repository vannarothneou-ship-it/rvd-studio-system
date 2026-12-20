import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LazyMotion, domMax } from "motion/react";
import { useUIStore } from "@/lib/ui-store";
import { Shell } from "./Shell";

let mockR2Enabled = false;
let mockR2State: {
  phase: "idle" | "syncing" | "synced" | "conflict" | "error";
  lastSyncedAt: string | null;
  lastError: string | null;
  pendingChanges: number;
  conflict: null;
} = {
  phase: "idle",
  lastSyncedAt: null,
  lastError: null,
  pendingChanges: 0,
  conflict: null,
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    hash,
    className,
    onClick,
    ...rest
  }: {
    children?: React.ReactNode;
    to?: string;
    hash?: string;
    className?: string;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a
      href={hash ? `${to ?? ""}#${hash}` : (to ?? "#")}
      className={className}
      onClick={onClick}
      {...rest}
    >
      {children}
    </a>
  ),
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => string;
  }) => select({ location: { pathname: "/" } }),
  useNavigate: () => vi.fn(),
}));

vi.mock("@/lib/r2-sync-adapter", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/r2-sync-adapter")>();
  return {
    ...actual,
    isR2SyncEnabled: () => mockR2Enabled,
    subscribeR2SyncEnabled: () => () => {},
    getR2SyncState: () => mockR2State,
    subscribeR2SyncState: () => () => {},
  };
});

vi.mock("@/components/rv/ReceiptScannerContext", () => ({
  ReceiptScannerProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  useReceiptScanner: () => ({ openScanner: vi.fn() }),
}));

vi.mock("@/components/rv/QuickAddSheet", () => ({
  QuickAddSheet: () => null,
}));

vi.mock("@/components/rv/CommandPalette", () => ({
  CommandPalette: () => null,
}));

describe("Shell mobile navigation & theme controls", () => {
  beforeEach(() => {
    mockR2Enabled = false;
    mockR2State = {
      phase: "idle",
      lastSyncedAt: null,
      lastError: null,
      pendingChanges: 0,
      conflict: null,
    };
    window.localStorage.clear();
    document.documentElement.classList.remove("light", "dark");
    useUIStore.setState({
      theme: "dark",
      scope: "All",
      textScale: 100,
      privacyHidden: false,
      editingLayout: false,
      hydrated: true,
    });
  });

  it("renders accessible Dark/Light theme toggle, Quick Controls sheet, and labeled 5-tab mobile nav", () => {
    render(
      <LazyMotion features={domMax}>
        <Shell>
          <div>Dashboard body</div>
        </Shell>
      </LazyMotion>,
    );

    // Always-visible Dark/Light Theme Toggle exists in the mobile header and toggles DOM theme classes
    const themeButtons = screen.getAllByRole("button", {
      name: /Switch to light mode/i,
    });
    expect(themeButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(themeButtons[0]!);
    expect(useUIStore.getState().theme).toBe("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Open Mobile Quick Controls sheet and verify Dark/Light mode, Text Size, Workspace Scope, and Scan Receipt are accessible
    const controlsBtn = screen.getByRole("button", {
      name: /Quick display & studio controls/i,
    });
    fireEvent.click(controlsBtn);
    expect(screen.getByText("Display & Quick Controls")).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /Scan Receipt/i }).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /^Dark mode$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Light mode$/i })).toBeTruthy();

    // Switch back to Dark via Quick Controls sheet
    fireEvent.click(screen.getByRole("button", { name: /^Dark mode$/i }));
    expect(useUIStore.getState().theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Mobile bottom nav includes 5 clear tab labels (Today, Money, Projects, Calendar, More)
    const mobileNav = screen.getByRole("navigation", {
      name: /Mobile navigation/i,
    });
    expect(mobileNav.textContent).toContain("Today");
    expect(mobileNav.textContent).toContain("Money");
    expect(mobileNav.textContent).toContain("Projects");
    expect(mobileNav.textContent).toContain("Calendar");
    expect(mobileNav.textContent).toContain("More");
    expect(screen.queryByText(/Saving local database/i)).toBeNull();
  });

  it("shows a global Cloudflare conflict banner linking to /settings#cloud-sync", () => {
    mockR2Enabled = true;
    mockR2State = {
      phase: "conflict",
      lastSyncedAt: null,
      lastError: null,
      pendingChanges: 1,
      conflict: null,
    };

    render(
      <LazyMotion features={domMax}>
        <Shell>
          <div>Dashboard body</div>
        </Shell>
      </LazyMotion>,
    );

    expect(screen.getByText("Cloudflare sync needs your choice")).toBeTruthy();
    const resolveLink = screen.getByRole("link", {
      name: /Resolve in Settings/i,
    });
    expect(resolveLink.getAttribute("href")).toBe("/settings#cloud-sync");
  });
});
