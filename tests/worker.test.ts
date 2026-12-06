import { afterEach, describe, expect, test } from "bun:test";
import worker, {
  decryptJson,
  encryptJson,
  isSameOriginPost,
  isSessionUsable,
  type WorkerEnv,
} from "../worker/index";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createMockEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ASSETS: {
      fetch: async () => new Response("asset", { status: 200 }),
    },
    X_CLIENT_ID: "test-client-id",
    X_CLIENT_SECRET: "test-client-secret",
    X_SESSION_SECRET: "test-session-secret",
    ...overrides,
  };
}

describe("Cloudflare Worker X OAuth 2.0 ヘルパー・エンドポイント", () => {
  test("AES-GCM 暗号化 Cookie の往復復号と別鍵拒否が機能する", async () => {
    const payload = {
      accessToken: "acc-123",
      refreshToken: "ref-456",
      expiresAt: Date.now() + 60_000,
      username: "ankred",
    };

    const encrypted = await encryptJson(payload, "secret-A");
    expect(await decryptJson<typeof payload>(encrypted, "secret-A")).toEqual(
      payload,
    );
    expect(await decryptJson<typeof payload>(encrypted, "secret-B")).toBeNull();
  });

  test("isSessionUsable が期限切れ＋リフレッシュ無しセッションを無効判定する", () => {
    const now = 1_700_000_000_000;
    expect(
      isSessionUsable({ accessToken: "tok", expiresAt: now + 10_000 }, now),
    ).toBe(true);
    expect(
      isSessionUsable(
        { accessToken: "tok", refreshToken: "ref", expiresAt: now - 1_000 },
        now,
      ),
    ).toBe(true);
    expect(
      isSessionUsable({ accessToken: "tok", expiresAt: now - 1_000 }, now),
    ).toBe(false);
  });

  test("isSameOriginPost がクロスオリジン POST を拒否する", () => {
    const url = new URL("https://poto.ank.red/api/x/post");

    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: { Origin: "https://poto.ank.red" },
        }),
        url,
      ),
    ).toBe(true);

    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: { Origin: "https://evil.example" },
        }),
        url,
      ),
    ).toBe(false);

    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
        }),
        url,
      ),
    ).toBe(false);
  });

  test("GET /api/x/session が期限切れセッションを connected: false として返す", async () => {
    const env = createMockEnv();
    const expiredCookie = await encryptJson(
      {
        accessToken: "expired-token",
        expiresAt: Date.now() - 10_000,
        username: "olduser",
      },
      env.X_SESSION_SECRET!,
    );

    const response = await worker.fetch(
      new Request("https://poto.ank.red/api/x/session", {
        headers: { Cookie: `poto_x_session=${expiredCookie}` },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      configured: true,
      connected: false,
    });
  });

  test("POST /api/x/post でリフレッシュ後の400エラー時にも新しい Set-Cookie を保持して返す", async () => {
    const env = createMockEnv();
    const expiringCookie = await encryptJson(
      {
        accessToken: "old-access",
        refreshToken: "old-refresh",
        expiresAt: Date.now() - 1_000,
        username: "tester",
      },
      env.X_SESSION_SECRET!,
    );

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input) === "https://api.x.com/2/oauth2/token") {
        return new Response(
          JSON.stringify({
            access_token: "new-access",
            refresh_token: "rotated-refresh",
            expires_in: 7200,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const emptyForm = new FormData();
    emptyForm.append("text", "   ");

    const response = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: emptyForm,
      }),
      env,
    );

    expect(response.status).toBe(400);
    const setCookie = response.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("poto_x_session=");
  });
});
