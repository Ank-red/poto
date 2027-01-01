import { afterEach, describe, expect, test } from "bun:test";
import { MastodonTargetService } from "../src/core/targetMastodon.ts";
import type { PostTarget } from "../src/core/types.ts";

const originalFetch = globalThis.fetch;

function setMockFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): void {
  globalThis.fetch = handler as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createDummyFile(
  name: string,
  type: string,
  bytes: Uint8Array<ArrayBuffer>,
): File {
  return new File([bytes], name, { type });
}

describe("MastodonTargetService", () => {
  test("normalizeOrigin がホスト省略スキーム補完と不正URL拒否を行う", () => {
    const service = new MastodonTargetService();

    expect(service.normalizeOrigin("mastodon.social/")).toBe(
      "https://mastodon.social",
    );
    expect(service.normalizeOrigin("https://mstdn.jp/@user")).toBe(
      "https://mstdn.jp",
    );
    expect(() => service.normalizeOrigin("")).toThrow();
    expect(() => service.normalizeOrigin("ftp://example.com")).toThrow();
  });

  test("fetchInstanceInfo が /api/v2/instance から上限情報と対応MIMEを取得する", async () => {
    const service = new MastodonTargetService();

    setMockFetch(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://mstdn.example/api/v2/instance") {
        return new Response(
          JSON.stringify({
            title: "Mstdn Example",
            version: "4.3.0",
            configuration: {
              statuses: {
                max_characters: 1000,
                max_media_attachments: 6,
              },
              media_attachments: {
                supported_mime_types: [
                  "image/jpeg",
                  "image/png",
                  "image/webp",
                  "image/avif",
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const info = await service.fetchInstanceInfo("https://mstdn.example");
    expect(info).toEqual({
      title: "Mstdn Example",
      version: "4.3.0",
      maxTextLength: 1000,
      maxFiles: 6,
      supportedMimeTypes: [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
      ],
    });
  });

  test("fetchInstanceInfo が /api/v2/instance 404 時に /api/v1/instance へフォールバックする", async () => {
    const service = new MastodonTargetService();
    const calledUrls: string[] = [];

    setMockFetch(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith("/api/v2/instance")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url.endsWith("/api/v1/instance")) {
        return new Response(
          JSON.stringify({
            title: "Legacy Mstdn",
            version: "3.5.0",
            max_toot_chars: 777,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const info = await service.fetchInstanceInfo("https://legacy.example");
    expect(calledUrls).toEqual([
      "https://legacy.example/api/v2/instance",
      "https://legacy.example/api/v1/instance",
    ]);
    expect(info.title).toBe("Legacy Mstdn");
    expect(info.maxTextLength).toBe(777);
    expect(info.maxFiles).toBe(4);
    expect(info.supportedMimeTypes).toEqual([]);
  });

  test("動的アプリ登録・PKCE生成・認可URL構築・トークン交換が一連で動作する", async () => {
    const service = new MastodonTargetService();
    const oauthCaptured: {
      appBody: Record<string, unknown> | null;
      tokenBody: string;
    } = { appBody: null, tokenBody: "" };

    setMockFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://mstdn.example/api/v1/apps") {
        oauthCaptured.appBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({
            client_id: "cid-123",
            client_secret: "csec-456",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://mstdn.example/oauth/token") {
        oauthCaptured.tokenBody = String(init?.body);
        return new Response(
          JSON.stringify({
            access_token: "md-access-token",
            token_type: "Bearer",
            scope: "read:accounts write:media write:statuses",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const redirectUri = "https://poto.ank.red/?mastodon_oauth=1";
    const app = await service.registerApp("https://mstdn.example", redirectUri);
    expect(app).toEqual({ clientId: "cid-123", clientSecret: "csec-456" });
    expect(oauthCaptured.appBody).toMatchObject({
      client_name: "poto",
      redirect_uris: redirectUri,
    });

    const pkce = await service.createPkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(43);

    const authUrl = new URL(
      service.buildAuthorizeUrl("https://mstdn.example", {
        clientId: app.clientId,
        redirectUri,
        state: "state-xyz",
        codeChallenge: pkce.codeChallenge,
      }),
    );
    expect(authUrl.pathname).toBe("/oauth/authorize");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("state")).toBe("state-xyz");

    const token = await service.exchangeCodeForToken("https://mstdn.example", {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      code: "auth-code-999",
      redirectUri,
      codeVerifier: pkce.codeVerifier,
    });
    expect(token.accessToken).toBe("md-access-token");
    expect(oauthCaptured.tokenBody).toContain("code=auth-code-999");
    expect(oauthCaptured.tokenBody).toContain(
      `code_verifier=${pkce.codeVerifier}`,
    );
  });

  test("POST /api/v2/media の HTTP 202 Accepted 時に /api/v1/media/{id} をポーリングしてから投稿する", async () => {
    const service = new MastodonTargetService({
      pollBaseDelayMs: 0,
      maxPollAttempts: 5,
    });

    const rawBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const imageFile = createDummyFile("shot.png", "image/png", rawBytes);

    let pollCount = 0;
    const postCaptured: {
      uploadedFile: File | null;
      statusBody: Record<string, unknown> | null;
    } = { uploadedFile: null, statusBody: null };

    setMockFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://mstdn.example/api/v2/media") {
        const form = init?.body as FormData;
        const entry = form.get("file");
        if (entry instanceof File) {
          postCaptured.uploadedFile = entry;
        }
        return new Response(JSON.stringify({ id: "media-202", url: null }), {
          status: 202,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "https://mstdn.example/api/v1/media/media-202") {
        pollCount += 1;
        if (pollCount < 3) {
          return new Response(JSON.stringify({ id: "media-202", url: null }), {
            status: 206,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            id: "media-202",
            url: "https://cdn.mstdn.example/media-202.png",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://mstdn.example/api/v1/statuses") {
        postCaptured.statusBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({
            id: "st-777",
            url: "https://mstdn.example/@user/st-777",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const target: PostTarget = {
      id: "md-1",
      name: "Mastodon",
      type: "mastodon",
      endpoint: "https://mstdn.example",
      token: "md-secret",
      mastodonVisibility: "unlisted",
      maxTextLength: 500,
      maxFiles: 4,
      enabled: true,
    };

    const result = await service.post(target, {
      text: "202ポーリングテスト",
      files: [imageFile],
    });

    expect(result.ok).toBe(true);
    expect(result.postId).toBe("st-777");
    expect(result.postUrl).toBe("https://mstdn.example/@user/st-777");
    expect(result.uploadedFileCount).toBe(1);
    expect(pollCount).toBe(3);
    expect(postCaptured.uploadedFile).not.toBeNull();
    expect(
      new Uint8Array(await postCaptured.uploadedFile!.arrayBuffer()),
    ).toEqual(rawBytes);
    expect(postCaptured.statusBody).toEqual({
      status: "202ポーリングテスト",
      media_ids: ["media-202"],
      visibility: "unlisted",
    });
  });

  test("202 ポーリングがタイムアウトした場合は失敗結果を返しステータスを作成しない", async () => {
    const service = new MastodonTargetService({
      pollBaseDelayMs: 0,
      maxPollAttempts: 2,
    });
    let statusCalled = false;

    setMockFetch(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v2/media")) {
        return new Response(JSON.stringify({ id: "media-slow", url: null }), {
          status: 202,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/media/media-slow")) {
        return new Response(JSON.stringify({ id: "media-slow", url: null }), {
          status: 206,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/statuses")) {
        statusCalled = true;
      }
      return new Response("Not Found", { status: 404 });
    });

    const target: PostTarget = {
      id: "md-timeout",
      name: "Mastodon",
      type: "mastodon",
      endpoint: "https://mstdn.example",
      token: "md-secret",
      mastodonVisibility: "public",
      maxTextLength: 500,
      maxFiles: 4,
      enabled: true,
    };

    const result = await service.post(target, {
      text: "タイムアウトテスト",
      files: [createDummyFile("slow.png", "image/png", new Uint8Array([1, 2]))],
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain("タイムアウト");
    expect(statusCalled).toBe(false);
  });
});
