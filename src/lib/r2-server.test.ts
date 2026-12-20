import { afterEach, describe, expect, it, vi } from "vitest";
import { handleR2Request, resetR2RateLimitsForTest } from "./r2-server";

const userId = "550e8400-e29b-41d4-a716-446655440000";
const env = {
  SUPABASE_URL: "https://demo.supabase.co",
  SUPABASE_ANON_KEY: "anon-demo-key",
  R2_ACCOUNT_ID: "account-demo",
  R2_ACCESS_KEY_ID: "access-demo",
  R2_SECRET_ACCESS_KEY: "secret-demo",
  R2_BUCKET_NAME: "rothvan-portfolio",
  APP_URL: "https://rvd-studio-system.vercel.app",
};

function request(body?: unknown, authorization = "Bearer valid-user-token") {
  return new Request("https://rvd-studio-system.vercel.app/api/portfolio-storage", {
    method: body ? "POST" : "GET",
    headers: {
      host: "rvd-studio-system.vercel.app",
      origin: "https://rvd-studio-system.vercel.app",
      ...(body ? { "content-type": "application/json" } : {}),
      ...(authorization ? { authorization } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe("portfolio R2 server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetR2RateLimitsForTest();
  });

  it("reports an unconfigured provider without exposing credentials", async () => {
    const response = await handleR2Request(request(), {});
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, configured: false, provider: "cloudflare-r2" });
    expect(JSON.stringify(body)).not.toContain("R2_SECRET_ACCESS_KEY");
  });

  it("reports R2 and Supabase readiness independently without exposing values", async () => {
    const r2Only = await handleR2Request(request(), {
      R2_ACCOUNT_ID: env.R2_ACCOUNT_ID,
      R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY,
      R2_BUCKET_NAME: env.R2_BUCKET_NAME,
    });
    await expect(r2Only.json()).resolves.toMatchObject({
      ok: true, configured: true, supabaseConfigured: false, ready: false,
    });

    const fullyConfigured = await handleR2Request(request(), env);
    const body = await fullyConfigured.json();
    expect(body).toMatchObject({
      ok: true, configured: true, supabaseConfigured: true, ready: true,
    });
    expect(JSON.stringify(body)).not.toContain(env.R2_SECRET_ACCESS_KEY);
    expect(JSON.stringify(body)).not.toContain(env.SUPABASE_ANON_KEY);
  });

  it("rejects cross-origin requests", async () => {
    const response = await handleR2Request(
      new Request("https://rvd-studio-system.vercel.app/api/portfolio-storage", {
        method: "POST",
        headers: { host: "rvd-studio-system.vercel.app", origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ action: "createUpload" }),
      }),
      env,
    );
    expect(response.status).toBe(403);
  });

  it("requires a verified Supabase session before signing an upload", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const response = await handleR2Request(request({
      action: "createUpload",
      assetId: userId,
      fileName: "logo.png",
      contentType: "image/png",
      sizeBytes: 1024,
    }, ""), env);
    expect(response.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects unsupported file types before contacting object storage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "createUpload",
      assetId: userId,
      fileName: "payload.exe",
      contentType: "application/x-msdownload",
      sizeBytes: 1024,
    }), env);
    expect(response.status).toBe(415);
  });

  it("creates a short-lived, user-scoped direct PUT URL without returning credentials", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId, email: "owner@example.test" }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "createUpload",
      assetId: userId,
      fileName: "Brand Logo Final.png",
      contentType: "image/png",
      sizeBytes: 1024,
      sha256: "a".repeat(64),
    }), env);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      ok: boolean; objectKey: string; uploadUrl: string; method: string;
      requiredHeaders: Record<string, string>; expiresInSeconds: number;
    };
    expect(body.ok).toBe(true);
    expect(body.objectKey).toContain(`${userId}/assets/${userId}/original/`);
    expect(body.uploadUrl).toContain("account-demo.r2.cloudflarestorage.com");
    expect(body.uploadUrl).toContain("X-Amz-Signature=");
    expect(body.method).toBe("PUT");
    expect(body.requiredHeaders["Content-Type"]).toBe("image/png");
    expect(body.expiresInSeconds).toBe(300);
    expect(JSON.stringify(body)).not.toContain("secret-demo");
  });

  it("does not sign reads outside the authenticated user's object prefix", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "signRead",
      objectKey: "another-user/assets/asset/original/file.png",
    }), env);
    expect(response.status).toBe(403);
  });

  it("verifies upload size with an authenticated provider HEAD request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: { "content-length": "1024", etag: '"abc123"', "content-type": "image/png" },
      }));
    const response = await handleR2Request(request({
      action: "completeUpload",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/logo.png`,
      expectedSizeBytes: 1024,
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true, verified: true, sizeBytes: 1024, etag: "abc123",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("HEAD");
  });
  it("copies only user-owned objects and verifies the destination", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response("<CopyObjectResult/>", { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-length": "1024", etag: "\"copied\"", "content-type": "image/png" } }));
    const response = await handleR2Request(request({
      action: "copyObject",
      sourceKey: `${userId}/assets/source/original/logo.png`,
      destinationKey: `${userId}/assets/source/preview/logo.webp`,
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, key: `${userId}/assets/source/preview/logo.webp`, sizeBytes: 1024, etag: "copied" });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("PUT");
    expect((fetchSpy.mock.calls[1]?.[1]?.headers as Record<string, string>)["x-amz-copy-source"]).toContain("/rothvan-portfolio/");
  });

  it("initiates multipart uploads only for authenticated supported assets", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response("<InitiateMultipartUploadResult><UploadId>upload-token-123</UploadId></InitiateMultipartUploadResult>", { status: 200 }));
    const response = await handleR2Request(request({
      action: "initiateMultipart",
      assetId: userId,
      fileName: "large-design.psd",
      contentType: "application/vnd.adobe.photoshop",
      sizeBytes: 80 * 1024 * 1024,
      fingerprint: "a".repeat(64),
      sessionId: "750e8400-e29b-41d4-a716-446655440000",
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      objectKey: `${userId}/assets/${userId}/original/large-design.psd`,
      uploadId: "upload-token-123",
      partSizeBytes: 16 * 1024 * 1024,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("uploads=");
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("POST");
    expect(fetchSpy.mock.calls[1]?.[1]?.headers).toMatchObject({
      "x-amz-meta-rv-fingerprint": "a".repeat(64),
      "x-amz-meta-rv-asset-id": userId,
      "x-amz-meta-rv-upload-session": "750e8400-e29b-41d4-a716-446655440000",
    });
  });

  it("signs only parts for the authenticated asset namespace", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "signMultipartPart",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      uploadId: "upload-token-123",
      partNumber: 2,
    }), env);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, method: "PUT", partNumber: 2 });
    expect(body.url).toContain("partNumber=2");
    expect(body.url).toContain("uploadId=upload-token-123");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("completes multipart uploads and verifies the exact final object size", async () => {
    const expectedSizeBytes = 80 * 1024 * 1024;
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response("<CompleteMultipartUploadResult/>", { status: 200 }))
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: {
          "content-length": String(expectedSizeBytes),
          etag: '"multipart-final"',
          "content-type": "application/vnd.adobe.photoshop",
          "x-amz-meta-rv-fingerprint": "a".repeat(64),
          "x-amz-meta-rv-asset-id": userId,
          "x-amz-meta-rv-upload-session": "750e8400-e29b-41d4-a716-446655440000",
        },
      }));
    const response = await handleR2Request(request({
      action: "completeMultipart",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      uploadId: "upload-token-123",
      expectedSizeBytes,
      expectedFingerprint: "a".repeat(64),
      expectedSessionId: "750e8400-e29b-41d4-a716-446655440000",
      parts: [1, 2, 3, 4, 5].map((partNumber) => ({ partNumber, etag: `part-etag-${partNumber}` })),
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true, verified: true, sizeBytes: expectedSizeBytes, etag: "multipart-final",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("POST");
    expect(String(fetchSpy.mock.calls[1]?.[1]?.body)).toContain('<ETag>"part-etag-1"</ETag>');
    expect(fetchSpy.mock.calls[2]?.[1]?.method).toBe("HEAD");
  });

  it("verifies a previously completed multipart object against its fingerprint", async () => {
    const expectedSizeBytes = 80 * 1024 * 1024;
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: {
          "content-length": String(expectedSizeBytes),
          etag: '"multipart-final"',
          "content-type": "application/vnd.adobe.photoshop",
          "x-amz-meta-rv-fingerprint": "b".repeat(64),
          "x-amz-meta-rv-asset-id": userId,
          "x-amz-meta-rv-upload-session": "750e8400-e29b-41d4-a716-446655440000",
        },
      }));
    const response = await handleR2Request(request({
      action: "verifyMultipartObject",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      expectedSizeBytes,
      expectedFingerprint: "b".repeat(64),
      expectedSessionId: "750e8400-e29b-41d4-a716-446655440000",
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      verified: true,
      sizeBytes: expectedSizeBytes,
      etag: "multipart-final",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("HEAD");
  });

  it("rejects a completed multipart object from a different upload session", async () => {
    const expectedSizeBytes = 80 * 1024 * 1024;
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: {
          "content-length": String(expectedSizeBytes),
          "x-amz-meta-rv-fingerprint": "b".repeat(64),
          "x-amz-meta-rv-asset-id": userId,
          "x-amz-meta-rv-upload-session": "850e8400-e29b-41d4-a716-446655440000",
        },
      }));
    const response = await handleR2Request(request({
      action: "verifyMultipartObject",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      expectedSizeBytes,
      expectedFingerprint: "b".repeat(64),
      expectedSessionId: "750e8400-e29b-41d4-a716-446655440000",
    }), env);
    expect(response.status).toBe(409);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("rejects a completed multipart object with a mismatched source fingerprint", async () => {
    const expectedSizeBytes = 80 * 1024 * 1024;
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: {
          "content-length": String(expectedSizeBytes),
          "x-amz-meta-rv-fingerprint": "c".repeat(64),
          "x-amz-meta-rv-asset-id": userId,
          "x-amz-meta-rv-upload-session": "750e8400-e29b-41d4-a716-446655440000",
        },
      }));
    const response = await handleR2Request(request({
      action: "verifyMultipartObject",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      expectedSizeBytes,
      expectedFingerprint: "d".repeat(64),
      expectedSessionId: "750e8400-e29b-41d4-a716-446655440000",
    }), env);
    expect(response.status).toBe(409);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("aborts a multipart upload only inside the authenticated asset namespace", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const response = await handleR2Request(request({
      action: "abortMultipart",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      uploadId: "upload-token-123",
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, aborted: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("DELETE");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("uploadId=upload-token-123");
  });

  it("rejects non-contiguous multipart parts before contacting R2", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "completeMultipart",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/large.psd`,
      uploadId: "upload-token-123",
      expectedSizeBytes: 80 * 1024 * 1024,
      expectedFingerprint: "e".repeat(64),
      expectedSessionId: "750e8400-e29b-41d4-a716-446655440000",
      parts: [{ partNumber: 1, etag: "abc123" }, { partNumber: 3, etag: "def456" }],
    }), env);
    expect(response.status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects multipart keys containing traversal segments", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: userId }), { status: 200 }),
    );
    const response = await handleR2Request(request({
      action: "signMultipartPart",
      assetId: userId,
      objectKey: `${userId}/assets/${userId}/original/../../other-user/file.psd`,
      uploadId: "upload-token-123",
      partNumber: 1,
    }), env);
    expect(response.status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects object keys containing traversal segments", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }));
    const response = await handleR2Request(request({
      action: "signRead",
      objectKey: `${userId}/assets/../../other-user/private.png`,
    }), env);
    expect(response.status).toBe(403);
  });

  it("rejects oversized POST payloads even when Content-Length is omitted", async () => {
    const oversizedPayload = JSON.stringify({
      action: "signRead",
      objectKey: `${userId}/assets/${"x".repeat(20_000)}`,
    });
    const response = await handleR2Request(
      new Request("https://rvd-studio-system.vercel.app/api/portfolio-storage", {
        method: "POST",
        headers: {
          host: "rvd-studio-system.vercel.app",
          origin: "https://rvd-studio-system.vercel.app",
          "content-type": "application/json",
          authorization: "Bearer valid-user-token",
        },
        body: oversizedPayload,
      }),
      env,
    );
    expect(response.status).toBe(413);
  });

  it("enforces bounded per-IP rate limiting with Retry-After header", async () => {
    const ip = "203.0.113.42";
    let lastStatus = 200;
    let retryAfter: string | null = null;
    for (let i = 0; i < 121; i += 1) {
      const res = await handleR2Request(
        new Request("https://rvd-studio-system.vercel.app/api/portfolio-storage", {
          method: "POST",
          headers: {
            host: "rvd-studio-system.vercel.app",
            origin: "https://rvd-studio-system.vercel.app",
            "content-type": "application/json",
            "x-forwarded-for": ip,
          },
          body: JSON.stringify({ action: "invalid" }),
        }),
        env,
      );
      lastStatus = res.status;
      retryAfter = res.headers.get("retry-after");
    }
    expect(lastStatus).toBe(429);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
  });
});