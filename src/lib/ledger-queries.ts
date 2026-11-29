import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { BackupStatus } from "@/lib/backup-status";
import type { ActivityLogRecord, NoteRecord } from "@/lib/schemas";
import { getDB, setDB, type DB } from "@/lib/store";

async function loadRepository() {
  const mod = await import("@/lib/repository");
  return mod.ledgerRepository;
}

export const LEDGER_QUERY_KEYS = {
  root: ["ledger"] as const,
  snapshot: ["ledger", "snapshot"] as const,
  backupStatus: ["ledger", "backupStatus"] as const,
  notes: ["ledger", "notes"] as const,
  activityLog: ["ledger", "activityLog"] as const,
} as const;

export function syncSnapshotToQueryClient(
  queryClient: QueryClient,
  snapshot: DB,
) {
  queryClient.setQueryData(LEDGER_QUERY_KEYS.snapshot, snapshot);
  queryClient.setQueryData(LEDGER_QUERY_KEYS.notes, snapshot.notes ?? []);
  queryClient.setQueryData(
    LEDGER_QUERY_KEYS.activityLog,
    snapshot.activityLog ?? [],
  );
}

/**
 * Primary async query backed by Dexie repository with immediate synchronous fallback.
 */
export function useLedgerSnapshotQuery() {
  return useQuery<DB>({
    queryKey: LEDGER_QUERY_KEYS.snapshot,
    queryFn: async () => (await loadRepository()).getSnapshot(),
    initialData: () => getDB(),
    staleTime: 30_000,
  });
}

export function useBackupStatusQuery() {
  return useQuery<BackupStatus>({
    queryKey: LEDGER_QUERY_KEYS.backupStatus,
    queryFn: async () => (await loadRepository()).getBackupStatus(),
    staleTime: 60_000,
  });
}

/**
 * Optimistic mutation hook for any DB transformation — updates TanStack Query cache
 * and reactive store synchronously, rolls back cleanly on error, and persists to Dexie.
 */
export function useOptimisticLedgerMutation<TVariables = void>(options?: {
  activity?: (vars: TVariables) => Omit<ActivityLogRecord, "id" | "timestamp">;
}) {
  const queryClient = useQueryClient();

  return useMutation<
    DB,
    Error,
    { updater: (prev: DB) => DB; variables?: TVariables },
    { previousSnapshot: DB }
  >({
    mutationFn: async ({ updater, variables }) => {
      const prev = getDB();
      const next = updater(prev);
      const activity =
        options?.activity && variables !== undefined
          ? options.activity(variables)
          : undefined;
      const repo = await loadRepository();
      return repo.saveSnapshot(next, activity);
    },
    onMutate: async ({ updater }) => {
      await queryClient.cancelQueries({ queryKey: LEDGER_QUERY_KEYS.root });
      const previousSnapshot = getDB();
      let nextSnapshot = previousSnapshot;
      setDB((cur) => {
        nextSnapshot = updater(cur);
        return nextSnapshot;
      });
      syncSnapshotToQueryClient(queryClient, nextSnapshot);
      return { previousSnapshot };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousSnapshot) {
        const rollback = context.previousSnapshot;
        setDB(() => rollback);
        syncSnapshotToQueryClient(queryClient, rollback);
      }
    },
    onSuccess: (saved) => {
      syncSnapshotToQueryClient(queryClient, saved);
    },
  });
}

export function useAddQuickNoteMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    NoteRecord,
    Error,
    {
      title: string;
      body?: string;
      scope?: NoteRecord["scope"];
      pinned?: boolean;
      linkedProjectId?: string;
    },
    { previousSnapshot: DB }
  >({
    mutationFn: async (input) => (await loadRepository()).addNote(input),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: LEDGER_QUERY_KEYS.root });
      const previousSnapshot = getDB();
      const now = new Date().toISOString();
      const optimisticNote: NoteRecord = {
        id: `note-opt-${Date.now()}`,
        title: input.title.trim() || "Quick note",
        body: input.body?.trim() ?? "",
        scope: input.scope ?? "Personal",
        pinned: Boolean(input.pinned),
        linkedProjectId: input.linkedProjectId,
        createdAt: now,
        updatedAt: now,
      };
      const nextSnapshot: DB = {
        ...previousSnapshot,
        notes: [optimisticNote, ...(previousSnapshot.notes ?? [])],
      };
      syncSnapshotToQueryClient(queryClient, nextSnapshot);
      return { previousSnapshot };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousSnapshot) {
        syncSnapshotToQueryClient(queryClient, context.previousSnapshot);
      }
    },
    onSettled: async () => {
      const repo = await loadRepository();
      const snap = await repo.getSnapshot();
      syncSnapshotToQueryClient(queryClient, snap);
    },
  });
}
