import { afterEach, describe, expect, it, vi } from "vitest";
import { setSupabaseSession } from "./supabase-adapter";
import { uploadFileToPortfolioLibrary } from "./portfolio-upload";

const userId = "550e8400-e29b-41d4-a716-446655440000";
const assetId = "650e8400-e29b-41d4-a716-446655440000";

class FakeUploadXhr {
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
  status = 200;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  send(body: File) {
    this.upload.onprogress?.({ loaded: body.size, total: body.size, lengthComputable: true });
    this.onload?.();
  }
}

describe("portfolio upload pipeline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setSupabaseSession(null);
  });

  it("uploads original bytes, verifies the object, then saves private metadata", async () => {
    setSupabaseSession({
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      expiresIn: 3600,
      user: { id: userId, email: "owner@example.test" },
    });
    vi.stubGlobal("XMLHttpRequest", FakeUploadXhr);
    vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(assetId);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        objectKey: userId + "/assets/" + assetId + "/original/brand-mark.png",
        uploadUrl: "https://r2.example.test/signed-put",
        method: "PUT",
        requiredHeaders: { "Content-Type": "image/png" },
        expiresInSeconds: 300,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        objectKey: userId + "/assets/" + assetId + "/original/brand-mark.png",
        sizeBytes: 4,
        etag: "verified-etag",
        contentType: "image/png",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        data: [{ id: assetId, user_id: userId, original_name: "brand-mark.png" }],
      }), { status: 200 }));

    const progress: number[] = [];
    const file = new File(["PNG!"], "brand-mark.png", { type: "image/png" });
    const result = await uploadFileToPortfolioLibrary(file, (item) => progress.push(item.percent));

    expect(result.status).toBe("saved");
    if (result.status === "saved") expect(result.asset.id).toBe(assetId);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({
      action: "createUpload",
      assetId,
      contentType: "image/png",
      sizeBytes: 4,
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toMatchObject({
      action: "completeUpload",
      assetId,
      expectedSizeBytes: 4,
    });
    const metadataBody = JSON.parse(String(fetchSpy.mock.calls[2]?.[1]?.body));
    expect(metadataBody).toMatchObject({
      action: "createAsset",
      asset: {
        id: assetId,
        storageProvider: "r2",
        visibility: "private",
        permissionStatus: "unknown",
        publicationStatus: "draft",
        originalKey: userId + "/assets/" + assetId + "/original/brand-mark.png",
      },
    });
    expect(progress).toContain(100);
  });

  it("returns a metadata retry payload when original upload is verified but metadata save fails", async () => {
    setSupabaseSession({
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      expiresIn: 3600,
      user: { id: userId, email: null },
    });
    vi.stubGlobal("XMLHttpRequest", FakeUploadXhr);
    vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(assetId);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, objectKey: userId + "/assets/" + assetId + "/original/file.pdf",
        uploadUrl: "https://r2.example.test/signed-put", method: "PUT",
        requiredHeaders: { "Content-Type": "application/pdf" }, expiresInSeconds: 300,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, objectKey: userId + "/assets/" + assetId + "/original/file.pdf",
        sizeBytes: 4, etag: "verified", contentType: "application/pdf",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: "Database unavailable." }), { status: 502 }));

    const result = await uploadFileToPortfolioLibrary(
      new File(["PDF!"], "file.pdf", { type: "application/pdf" }),
      () => undefined,
    );
    expect(result.status).toBe("metadata-pending");
    if (result.status === "metadata-pending") {
      expect(result.objectKey).toContain("/assets/" + assetId + "/original/");
      expect(result.metadata.id).toBe(assetId);
      expect(result.error).toContain("Database unavailable");
    }
  });
});
