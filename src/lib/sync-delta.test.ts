import { describe, expect, it } from "vitest";
import {
  applySnapshotDelta,
  computeSnapshotDelta,
  snapshotDeltaSchema,
} from "./sync-delta";

describe("sync-delta", () => {
  it("detects no-op when snapshots are deeply equal", () => {
    const base = {
      schemaVersion: 5,
      clients: [{ id: "c1", name: "Acme" }],
      caseStudies: { "studio:p1": { id: "studio:p1", title: "Brand" } },
      settings: { businessName: "RothVan" },
    };
    const next = structuredClone(base);
    const delta = computeSnapshotDelta(base, next);
    expect(delta.hasChanges).toBe(false);
    expect(delta.changedKeys).toEqual([]);
    expect(delta.entries).toEqual({});
  });

  it("computes and applies record-level upserts and deletes without mutating base", () => {
    const base = {
      clients: [
        { id: "c1", name: "Alpha" },
        { id: "c2", name: "Beta" },
        { id: "c3", name: "Gamma" },
      ],
      projects: [{ id: "p1", name: "Logo" }],
    };
    const next = {
      clients: [
        { id: "c1", name: "Alpha Updated" },
        { id: "c3", name: "Gamma" },
        { id: "c4", name: "Delta" },
      ],
      projects: [{ id: "p1", name: "Logo" }],
    };

    const delta = computeSnapshotDelta(base, next);
    expect(delta.hasChanges).toBe(true);
    expect(delta.changedKeys).toEqual(["clients"]);
    expect(delta.entries["clients"]).toEqual({
      kind: "records",
      upserts: [
        { id: "c1", name: "Alpha Updated" },
        { id: "c4", name: "Delta" },
      ],
      deletes: ["c2"],
    });

    const parsed = snapshotDeltaSchema.parse({
      entries: delta.entries,
      changedKeys: delta.changedKeys,
    });
    const merged = applySnapshotDelta(base, parsed);
    expect(merged).toEqual(next);
    // Verify immutability of base
    expect(base.clients).toHaveLength(3);
    expect(base.clients[0]?.name).toBe("Alpha");
  });

  it("computes and applies map deltas for caseStudies and categoryLimits", () => {
    const base = {
      caseStudies: {
        "studio:p1": { id: "studio:p1", title: "One" },
        "studio:p2": { id: "studio:p2", title: "Two" },
      },
      categoryLimits: {
        Food: 200,
        Rent: 500,
      },
    };
    const next = {
      caseStudies: {
        "studio:p1": { id: "studio:p1", title: "One Edited" },
        "studio:p3": { id: "studio:p3", title: "Three" },
      },
      categoryLimits: {
        Food: 250,
        Rent: 500,
      },
    };

    const delta = computeSnapshotDelta(base, next);
    expect(delta.changedKeys.sort()).toEqual(["caseStudies", "categoryLimits"]);
    expect(delta.entries["caseStudies"]).toEqual({
      kind: "map",
      set: {
        "studio:p1": { id: "studio:p1", title: "One Edited" },
        "studio:p3": { id: "studio:p3", title: "Three" },
      },
      deletes: ["studio:p2"],
    });
    expect(delta.entries["categoryLimits"]).toEqual({
      kind: "map",
      set: { Food: 250 },
      deletes: [],
    });

    const merged = applySnapshotDelta(base, delta);
    expect(merged).toEqual(next);
    expect(base.caseStudies["studio:p1"]?.title).toBe("One");
  });

  it("handles scalar/settings replacements and deleted top-level keys", () => {
    const base: Record<string, unknown> = {
      settings: { businessName: "RothVan", dueDays: 28 },
      extra: "remove-me",
    };
    const next: Record<string, unknown> = {
      settings: { businessName: "RothVan Studio", dueDays: 14 },
    };

    const delta = computeSnapshotDelta(base, next);
    // Simulate JSON round-trip over HTTP (drops undefined value field)
    const wire = JSON.parse(
      JSON.stringify({ entries: delta.entries, changedKeys: delta.changedKeys }),
    );
    const parsed = snapshotDeltaSchema.parse(wire);
    const merged = applySnapshotDelta(base, parsed);
    expect(merged).toEqual(next);
    expect("extra" in merged).toBe(false);
  });

  it("rejects prototype-pollution keys in snapshotDeltaSchema", () => {
    const malicious = JSON.parse(
      '{"entries":{"__proto__":{"kind":"value","value":{"polluted":true}}},"changedKeys":["__proto__"]}',
    );
    expect(snapshotDeltaSchema.safeParse(malicious).success).toBe(false);
  });

  it("keeps single-edit delta drastically smaller than a large snapshot", () => {
    const clients = Array.from({ length: 200 }, (_, i) => ({
      id: `c-${i}`,
      name: `Client ${i} — Brand Identity & Packaging Retainer`,
      notes: "Long history notes repeated across clients for realistic payload sizing.",
    }));
    const base = { clients };
    const next = {
      clients: clients.map((c, i) =>
        i === 5 ? { ...c, name: "Client 5 Updated" } : c,
      ),
    };
    const delta = computeSnapshotDelta(base, next);
    const fullBytes = JSON.stringify(next).length;
    const deltaBytes = JSON.stringify({
      entries: delta.entries,
      changedKeys: delta.changedKeys,
    }).length;
    expect(deltaBytes).toBeLessThan(fullBytes * 0.05);
    expect(applySnapshotDelta(base, delta)).toEqual(next);
  });
});
