import { afterEach, describe, expect, it, vi } from "vitest";
import { setSupabaseSession } from "./supabase-adapter";
import { createMultipartFileFingerprint, uploadFileToPortfolioLibrary, type MultipartUploadCheckpoint } from "./portfolio-upload";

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


class FakeMultipartXhr {
  static sent = 0;
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
  status = 200;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open() {}
  send(body: Blob) {
    FakeMultipartXhr.sent += 1;
    this.upload.onprogress?.({ loaded: body.size, total: body.size, lengthComputable: true });
    this.onload?.();
  }
  getResponseHeader(name: string) {
    return name.toLowerCase() === "etag" ? `"part-etag-${FakeMultipartXhr.sent}"` : null;
  }
}

function fakeLargeFile(): File {
  const size = 64 * 1024 * 1024;
  return {
    name: "resume.psd",
    type: "application/vnd.adobe.photoshop",
    size,
    slice(start: number, end: number) {
      return {
        size: end - start,
        arrayBuffer: async () => new ArrayBuffer(Math.min(end - start, 64 * 1024)),
      } as Blob;
    },
  } as File;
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


  it("creates a fingerprint-bound multipart session and persists each completed part", async () => {
    setSupabaseSession({
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      expiresIn: 3600,
      user: { id: userId, email: null },
    });
    FakeMultipartXhr.sent = 0;
    vi.stubGlobal("XMLHttpRequest", FakeMultipartXhr);
    const file = fakeLargeFile();
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        objectKey: userId + "/assets/" + assetId + "/original/resume.psd",
        uploadId: "fresh-multipart-upload-id",
        partSizeBytes: 16 * 1024 * 1024,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, url: "https://r2.example.test/part-1", method: "PUT" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, url: "https://r2.example.test/part-2", method: "PUT" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, url: "https://r2.example.test/part-3", method: "PUT" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, url: "https://r2.example.test/part-4", method: "PUT" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        objectKey: userId + "/assets/" + assetId + "/original/resume.psd",
        sizeBytes: file.size,
        etag: "multipart-etag",
        contentType: file.type,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, data: [{ id: assetId, user_id: userId, original_name: file.name }],
      }), { status: 200 }));
    const checkpoints: MultipartUploadCheckpoint[] = [];

    const result = await uploadFileToPortfolioLibrary(file, () => undefined, assetId, {
      onCheckpoint: (checkpoint) => { checkpoints.push(checkpoint); },
    });

    expect(result.status).toBe("saved");
    expect(FakeMultipartXhr.sent).toBe(4);
    const payloads = fetchSpy.mock.calls.map((call) =>
      typeof call[1]?.body === "string" ? JSON.parse(call[1].body) : null,
    );
    const initiate = payloads.find((payload) => payload?.action === "initiateMultipart");
    const complete = payloads.find((payload) => payload?.action === "completeMultipart");
    expect(initiate).toMatchObject({
      assetId,
      sizeBytes: file.size,
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(complete).toMatchObject({
      assetId,
      expectedSizeBytes: file.size,
      expectedFingerprint: initiate.fingerprint,
      expectedSessionId: initiate.sessionId,
    });
    expect(complete.parts).toHaveLength(4);
    expect(checkpoints).toHaveLength(5);
    expect(checkpoints.at(-1)?.completedParts).toHaveLength(4);
  });

  it("resumes a multipart upload from durable completed-part checkpoints", async () => {
    setSupabaseSession({
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      expiresIn: 3600,
      user: { id: userId, email: null },
    });
    FakeMultipartXhr.sent = 0;
    vi.stubGlobal("XMLHttpRequest", FakeMultipartXhr);
    const file = fakeLargeFile();
    const fingerprint = await createMultipartFileFingerprint(file);
    const partSample = await file.slice(0, 16 * 1024 * 1024).arrayBuffer();
    const partDigest = await crypto.subtle.digest("SHA-256", partSample);
    const partSha256 = Array.from(new Uint8Array(partDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const resume: MultipartUploadCheckpoint = {
      assetId,
      objectKey: userId + "/assets/" + assetId + "/original/resume.psd",
      uploadId: "multipart-upload-id",
      partSizeBytes: 16 * 1024 * 1024,
      fileName: file.name,
      sizeBytes: file.size,
      fingerprint,
      sessionId: "750e8400-e29b-41d4-a716-446655440000",
      completedParts: [
        { partNumber: 1, etag: "saved-etag-1", sha256: partSha256 },
        { partNumber: 2, etag: "saved-etag-2", sha256: partSha256 },
      ],
      createdAt: "2026-12-04T00:00:00.000Z",
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, url: "https://r2.example.test/part-3",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, url: "https://r2.example.test/part-4",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        objectKey: resume.objectKey,
        sizeBytes: file.size,
        etag: "already-completed",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, data: [{ id: assetId, user_id: userId, original_name: file.name }],
      }), { status: 200 }));
    const checkpoints: MultipartUploadCheckpoint[] = [];

    const result = await uploadFileToPortfolioLibrary(file, () => undefined, assetId, {
      resume,
      onCheckpoint: (checkpoint) => { checkpoints.push(checkpoint); },
    });

    expect(result.status).toBe("saved");
    expect(FakeMultipartXhr.sent).toBe(2);
    const actions = fetchSpy.mock.calls.map((call) => {
      const body = call[1]?.body;
      return typeof body === "string" ? JSON.parse(body).action : "signed-head-request";
    });
    expect(actions.filter((action) => action === "signMultipartPart")).toHaveLength(2);
    expect(actions).toContain("verifyMultipartObject");
    expect(actions).not.toContain("initiateMultipart");
    expect(actions).not.toContain("completeMultipart");
    expect(checkpoints).toHaveLength(3);
    expect(checkpoints.at(-1)?.completedParts.map((part) => part.partNumber)).toEqual([1, 2, 3, 4]);
  });

  it("uses a stable bounded fingerprint without reading the full large file", async () => {
    const file = fakeLargeFile();
    const first = await createMultipartFileFingerprint(file);
    const second = await createMultipartFileFingerprint(file);
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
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
