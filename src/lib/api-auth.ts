/**
 * Client half of `api-guard.ts`: attaches the owner's access token (if one has
 * been saved on this device) to calls to protected `/api/*` routes.
 *
 * The token lives in localStorage on the owner's own devices only; it is never
 * bundled into the build. When the server has no OWNER_API_TOKEN configured the
 * header is simply ignored.
 */
export const OWNER_TOKEN_STORAGE_KEY = "rvd-owner-token";

export function getOwnerToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return (window.localStorage.getItem(OWNER_TOKEN_STORAGE_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

export function setOwnerToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = token.trim();
    if (clean) window.localStorage.setItem(OWNER_TOKEN_STORAGE_KEY, clean);
    else window.localStorage.removeItem(OWNER_TOKEN_STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode / quota): token simply isn't saved */
  }
}

export function ownerHeaders(
  base: Record<string, string> = {},
): Record<string, string> {
  const token = getOwnerToken();
  return token ? { ...base, authorization: `Bearer ${token}` } : base;
}
