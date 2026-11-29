export interface BackupStatus {
  lastBackupAt: string | null;
  daysSinceBackup: number | null;
  needsBackupNudge: boolean;
}

export const BACKUP_NUDGE_DAYS = 7;
const BACKUP_NUDGE_DISMISS_KEY = "rv-backup-nudge-dismissed-at";

export function computeBackupStatus(
  lastBackupAt: string | null | undefined,
  nowMs = Date.now(),
): BackupStatus {
  if (!lastBackupAt) {
    return {
      lastBackupAt: null,
      daysSinceBackup: null,
      needsBackupNudge: true,
    };
  }
  const ts = Date.parse(lastBackupAt);
  if (!Number.isFinite(ts)) {
    return {
      lastBackupAt: null,
      daysSinceBackup: null,
      needsBackupNudge: true,
    };
  }
  const days = Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
  return {
    lastBackupAt,
    daysSinceBackup: days,
    needsBackupNudge: days >= BACKUP_NUDGE_DAYS,
  };
}

export function isBackupNudgeDismissedRecently(nowMs = Date.now()): boolean {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return false;
  }
  const raw = localStorage.getItem(BACKUP_NUDGE_DISMISS_KEY);
  if (!raw) return false;
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < 24 * 60 * 60 * 1000;
}

export function dismissBackupNudgeFor24h(): void {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return;
  }
  localStorage.setItem(BACKUP_NUDGE_DISMISS_KEY, new Date().toISOString());
}
