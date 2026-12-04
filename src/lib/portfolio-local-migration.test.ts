import { describe, expect, it, vi } from "vitest";
import type { PortfolioMetadataClient } from "./portfolio-metadata";
import {
  dataUrlToBytes,
  dataUrlToFile,
  listLocalMigrationCheckpoints,
  saveLocalMigrationCheckpoint,
  verifyLocalMigrationAsset,
} from "./portfolio-local-migration";

describe("portfolio local migration asset verification", () => {
  it("requires owner-scoped metadata and a readable matching original object", async () => {
    const metadata = {
      getAssetById: vi.fn().mockResolvedValue({
        asset: {
          id: "650e8400-e29b-41d4-a716-446655440000",
          title: "sample",
          original_name: "sample.txt",
          mime_type: "text/plain",
          size_bytes: 4,
          width: null,
          height: null,
          processing_status: "ready",
        },
        signedUrl: "https://r2.example.test/sample",
        requestedVariant: "original",
      }),
    } as unknown as PortfolioMetadataClient;
    const fetcher = vi.fn().mockResolvedValue(new Response("test", {
      status: 200,
      headers: { "content-type": "text/plain" },
    }));

    await expect(verifyLocalMigrationAsset(
      metadata,
      "650e8400-e29b-41d4-a716-446655440000",
      { sizeBytes: 4, name: "sample.txt" },
      fetcher,
    )).resolves.toBeUndefined();
    expect(metadata.getAssetById).toHaveBeenCalledWith("650e8400-e29b-41d4-a716-446655440000", "original");
    expect(fetcher).toHaveBeenCalledWith("https://r2.example.test/sample", {
      method: "GET",
      cache: "no-store",
    });
  });

  it("rejects an R2 object whose MIME type differs from its metadata", async () => {
    const metadata = {
      getAssetById: vi.fn().mockResolvedValue({
        asset: {
          id: "650e8400-e29b-41d4-a716-446655440000",
          title: "sample",
          original_name: "sample.txt",
          mime_type: "text/plain",
          size_bytes: 4,
          width: null,
          height: null,
          processing_status: "ready",
        },
        signedUrl: "https://r2.example.test/sample",
        requestedVariant: "original",
      }),
    } as unknown as PortfolioMetadataClient;

    await expect(verifyLocalMigrationAsset(
      metadata,
      "650e8400-e29b-41d4-a716-446655440000",
      { sizeBytes: 4, name: "sample.txt" },
      vi.fn().mockResolvedValue(new Response("test", {
        status: 200,
        headers: { "content-type": "application/json" },
      })),
    )).rejects.toThrow("MIME type does not match");
  });
});

describe("portfolio local migration data conversion", () => {
  it("reconstructs the exact bytes and MIME type from a base64 data URL", () => {
    const dataUrl = "data:application/pdf;base64,JVBERi0xLjQ=";
    const file = dataUrlToFile(dataUrl, "sample.pdf");
    expect(file.name).toBe("sample.pdf");
    expect(file.type).toBe("application/pdf");
    expect(Array.from(dataUrlToBytes(dataUrl))).toEqual([
      37, 80, 68, 70, 45, 49, 46, 52,
    ]);
  });

  it("decodes percent-encoded text data URLs", () => {
    const dataUrl = "data:text/plain,hello%20RothVan";
    expect(new TextDecoder().decode(dataUrlToBytes(dataUrl))).toBe("hello RothVan");
    expect(dataUrlToFile(dataUrl, "note.txt").type).toBe("text/plain");
  });

  it("persists multipart recovery checkpoints in a separate IndexedDB journal", async () => {
    const key = "multipart-resume-test-" + crypto.randomUUID();
    const multipart = {
      assetId: "650e8400-e29b-41d4-a716-446655440000",
      objectKey: "550e8400-e29b-41d4-a716-446655440000/assets/650e8400-e29b-41d4-a716-446655440000/original/large.psd",
      uploadId: "opaque-r2-upload-id",
      sessionId: "750e8400-e29b-41d4-a716-446655440000",
      partSizeBytes: 16 * 1024 * 1024,
      fileName: "large.psd",
      sizeBytes: 80 * 1024 * 1024,
      fingerprint: "a".repeat(64),
      completedParts: [
        { partNumber: 1, etag: "part-etag-1", sha256: "b".repeat(64) },
        { partNumber: 2, etag: "part-etag-2", sha256: "c".repeat(64) },
      ],
      createdAt: "2026-12-04T00:00:00.000Z",
    };
    await saveLocalMigrationCheckpoint({
      key,
      source: "studio-media",
      sourceId: "media-asset",
      status: "uploading",
      assetId: multipart.assetId,
      sizeBytes: multipart.sizeBytes,
      multipart,
    });

    const stored = (await listLocalMigrationCheckpoints()).find((entry) => entry.key === key);
    expect(stored?.multipart).toEqual(multipart);
    expect(stored?.status).toBe("uploading");
  });

  it("rejects non-data URL sources", () => {
    expect(() => dataUrlToFile("https://example.test/file.pdf", "file.pdf")).toThrow(
      "not a valid data URL",
    );
  });
});
