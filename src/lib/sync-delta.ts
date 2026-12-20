import { z } from "zod";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_KEYS.has(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isIdRecord(
  value: unknown,
): value is Record<string, unknown> & { id: string } {
  return (
    isPlainObject(value) &&
    typeof value["id"] === "string" &&
    value["id"].length > 0
  );
}

function isRecordArray(
  value: unknown,
): value is Array<Record<string, unknown> & { id: string }> {
  return Array.isArray(value) && value.every(isIdRecord);
}

function isDynamicRecordMap(value: unknown): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  if (keys.length === 0) return true;
  return keys.every((k) => isSafeKey(k) && isPlainObject(value[k]));
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualJson(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqualJson(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Keys that represent plain key→object record maps rather than fixed config
 * objects (e.g. settings). Treated as map deltas so updating a single case
 * study or category limit sends only that entry.
 */
const MAP_DELTA_KEYS = new Set(["caseStudies", "categoryLimits"]);

export interface RecordsDelta {
  kind: "records";
  upserts: Array<Record<string, unknown> & { id: string }>;
  deletes: string[];
}

export interface MapDelta {
  kind: "map";
  set: Record<string, unknown>;
  deletes: string[];
}

export interface ValueDelta {
  kind: "value";
  value?: unknown;
}

export type CollectionDelta = RecordsDelta | MapDelta | ValueDelta;

export interface SnapshotDeltaPayload {
  entries: Record<string, CollectionDelta>;
  changedKeys: string[];
}

export interface SnapshotDeltaResult extends SnapshotDeltaPayload {
  hasChanges: boolean;
}

const safeKeySchema = z
  .string()
  .min(1)
  .max(200)
  .refine((k) => isSafeKey(k), "Unsafe object key");

const idRecordSchema = z
  .object({
    id: z.string().min(1).max(300),
  })
  .catchall(z.unknown());

export const collectionDeltaSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("records"),
    upserts: z.array(idRecordSchema).max(20_000),
    deletes: z.array(z.string().min(1).max(300)).max(20_000),
  }),
  z.object({
    kind: z.literal("map"),
    set: z.record(z.unknown()).refine(
      (obj) => Object.keys(obj).every(isSafeKey),
      "Unsafe key in map delta",
    ),
    deletes: z.array(safeKeySchema).max(10_000),
  }),
  z.object({
    kind: z.literal("value"),
    value: z.unknown(),
  }),
]);

export const snapshotDeltaSchema = z.object({
  entries: z.record(collectionDeltaSchema).refine(
    (obj) => Object.keys(obj).every(isSafeKey),
    "Unsafe key in delta entries",
  ),
  changedKeys: z.array(safeKeySchema).max(200),
});

export function computeSnapshotDelta(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): SnapshotDeltaResult {
  const entries: Record<string, CollectionDelta> = {};
  const changedKeys: string[] = [];

  const allKeys = new Set([...Object.keys(base), ...Object.keys(next)]);
  for (const key of allKeys) {
    if (!isSafeKey(key)) continue;

    const baseHas = Object.prototype.hasOwnProperty.call(base, key);
    const nextHas = Object.prototype.hasOwnProperty.call(next, key);

    if (!nextHas) {
      if (baseHas) {
        entries[key] = { kind: "value", value: undefined };
        changedKeys.push(key);
      }
      continue;
    }

    const baseVal = base[key];
    const nextVal = next[key];

    if (deepEqualJson(baseVal, nextVal)) continue;

    if (isRecordArray(nextVal) && (baseVal === undefined || isRecordArray(baseVal))) {
      const baseArr = baseVal ?? [];
      const baseById = new Map<string, Record<string, unknown> & { id: string }>();
      for (const item of baseArr) {
        baseById.set(item.id, item);
      }

      const upserts: Array<Record<string, unknown> & { id: string }> = [];
      const seenIds = new Set<string>();
      for (const item of nextVal) {
        seenIds.add(item.id);
        const prev = baseById.get(item.id);
        if (!prev || !deepEqualJson(prev, item)) {
          upserts.push(item);
        }
      }

      const deletes: string[] = [];
      for (const item of baseArr) {
        if (!seenIds.has(item.id)) {
          deletes.push(item.id);
        }
      }

      if (upserts.length > 0 || deletes.length > 0) {
        entries[key] = { kind: "records", upserts, deletes };
        changedKeys.push(key);
      }
      continue;
    }

    if (
      MAP_DELTA_KEYS.has(key) &&
      isPlainObject(nextVal) &&
      (baseVal === undefined || isPlainObject(baseVal))
    ) {
      const baseMap = (baseVal as Record<string, unknown> | undefined) ?? {};
      const setEntries: Record<string, unknown> = {};
      const deletes: string[] = [];

      for (const mapKey of Object.keys(nextVal)) {
        if (!isSafeKey(mapKey)) continue;
        if (
          !Object.prototype.hasOwnProperty.call(baseMap, mapKey) ||
          !deepEqualJson(baseMap[mapKey], nextVal[mapKey])
        ) {
          setEntries[mapKey] = nextVal[mapKey];
        }
      }

      for (const mapKey of Object.keys(baseMap)) {
        if (!isSafeKey(mapKey)) continue;
        if (!Object.prototype.hasOwnProperty.call(nextVal, mapKey)) {
          deletes.push(mapKey);
        }
      }

      if (Object.keys(setEntries).length > 0 || deletes.length > 0) {
        entries[key] = { kind: "map", set: setEntries, deletes };
        changedKeys.push(key);
      }
      continue;
    }

    entries[key] = { kind: "value", value: nextVal };
    changedKeys.push(key);
  }

  return {
    entries,
    changedKeys,
    hasChanges: changedKeys.length > 0,
  };
}

export function applySnapshotDelta(
  baseSnapshot: Record<string, unknown>,
  delta: SnapshotDeltaPayload,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(baseSnapshot)) {
    if (!isSafeKey(key)) continue;
    result[key] = baseSnapshot[key];
  }

  for (const key of Object.keys(delta.entries)) {
    if (!isSafeKey(key)) continue;
    const entry = delta.entries[key];
    if (!entry) continue;

    if (entry.kind === "records") {
      const currentRaw = result[key];
      const currentList = isRecordArray(currentRaw) ? currentRaw : [];
      const deleteSet = new Set(entry.deletes);
      const upsertMap = new Map<string, Record<string, unknown> & { id: string }>();
      for (const rec of entry.upserts) {
        if (isIdRecord(rec)) {
          upsertMap.set(rec.id, rec);
        }
      }

      const nextList: Array<Record<string, unknown> & { id: string }> = [];
      const placed = new Set<string>();

      for (const item of currentList) {
        if (deleteSet.has(item.id)) continue;
        const replacement = upsertMap.get(item.id);
        if (replacement) {
          nextList.push(replacement);
          placed.add(item.id);
        } else {
          nextList.push(item);
        }
      }

      for (const rec of entry.upserts) {
        if (isIdRecord(rec) && !placed.has(rec.id) && !deleteSet.has(rec.id)) {
          nextList.push(rec);
          placed.add(rec.id);
        }
      }

      result[key] = nextList;
      continue;
    }

    if (entry.kind === "map") {
      const currentRaw = result[key];
      const baseMap = isDynamicRecordMap(currentRaw) || isPlainObject(currentRaw)
        ? currentRaw
        : {};
      const nextMap: Record<string, unknown> = {};
      const deleteSet = new Set(entry.deletes);

      for (const mapKey of Object.keys(baseMap)) {
        if (!isSafeKey(mapKey) || deleteSet.has(mapKey)) continue;
        nextMap[mapKey] = baseMap[mapKey];
      }
      for (const mapKey of Object.keys(entry.set)) {
        if (!isSafeKey(mapKey)) continue;
        nextMap[mapKey] = entry.set[mapKey];
      }

      result[key] = nextMap;
      continue;
    }

    // kind === "value"
    if (entry.value === undefined) {
      delete result[key];
    } else {
      result[key] = entry.value;
    }
  }

  return result;
}
