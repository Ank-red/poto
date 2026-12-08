import { afterEach, describe, expect, test } from "bun:test";
import worker, {
  decryptJson,
  encryptJson,
  getCookieSecretMaterial,
  isSameOriginPost,
  isSessionUsable,
  parseCookies,
  POTO_REQUEST_HEADER_NAME,
  POTO_REQUEST_HEADER_VALUE,
  validateXUploadFiles,
  X_MAX_SINGLE_FILE_BYTES,
  X_MAX_TOTAL_UPLOAD_BYTES,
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

    const encrypted = await encryptJson(payload, "secret-A-minimum-16chars");
    expect(
      await decryptJson<typeof payload>(encrypted, "secret-A-minimum-16chars"),
    ).toEqual(payload);
    expect(
      await decryptJson<typeof payload>(encrypted, "secret-B-minimum-16chars"),
    ).toBeNull();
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

  test("getCookieSecretMaterial が公開値 X_CLIENT_ID フォールバックを禁止し 16 文字以上を必須化する", async () => {
    const onlyClientIdEnv = createMockEnv({
      X_CLIENT_SECRET: undefined,
      X_SESSION_SECRET: undefined,
    });
    expect(getCookieSecretMaterial(onlyClientIdEnv)).toBeNull();

    const shortSecretEnv = createMockEnv({
      X_SESSION_SECRET: "too-short-15chr",
      X_CLIENT_SECRET: "valid-client-secret-16+",
    });
    expect(getCookieSecretMaterial(shortSecretEnv)).toBeNull();

    const shortClientSecretEnv = createMockEnv({
      X_SESSION_SECRET: undefined,
      X_CLIENT_SECRET: "short-secret",
    });
    expect(getCookieSecretMaterial(shortClientSecretEnv)).toBeNull();

    const validClientSecretEnv = createMockEnv({
      X_SESSION_SECRET: undefined,
      X_CLIENT_SECRET: "0123456789abcdef",
    });
    expect(getCookieSecretMaterial(validClientSecretEnv)).toBe(
      "0123456789abcdef",
    );

    // X_CLIENT_ID のみ設定状態では各エンドポイントが 500 Fail-Closed になる
    const sessionRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/session"),
      onlyClientIdEnv,
    );
    expect(sessionRes.status).toBe(500);

    const authRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/auth"),
      onlyClientIdEnv,
    );
    expect(authRes.status).toBe(500);

    const callbackRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/callback?code=abc&state=xyz"),
      onlyClientIdEnv,
    );
    expect(callbackRes.status).toBe(500);

    const postForm = new FormData();
    postForm.append("text", "hello");
    const postRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
        },
        body: postForm,
      }),
      onlyClientIdEnv,
    );
    expect(postRes.status).toBe(500);

    // X OAuth 自体を全く構成していない場合は GET /api/x/session は 200 未設定応答
    const unconfiguredRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/session"),
      createMockEnv({
        X_CLIENT_ID: undefined,
        X_CLIENT_SECRET: undefined,
        X_SESSION_SECRET: undefined,
      }),
    );
    expect(unconfiguredRes.status).toBe(200);
    expect(await unconfiguredRes.json()).toEqual({
      configured: false,
      connected: false,
    });
  });

  test("isSameOriginPost が Origin/Referer・Sec-Fetch-Site・カスタムヘッダを厳格検証する", () => {
    const url = new URL("https://poto.ank.red/api/x/post");

    // Origin 一致 + same-origin + カスタムヘッダあり -> 許可
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Origin: "https://poto.ank.red",
            "Sec-Fetch-Site": "same-origin",
            [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          },
        }),
        url,
      ),
    ).toBe(true);

    // Origin 欠落時は同一オリジン Referer + カスタムヘッダあり -> 許可
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Referer: "https://poto.ank.red/compose",
            "Sec-Fetch-Site": "same-origin",
            [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          },
        }),
        url,
      ),
    ).toBe(true);

    // Origin も Referer も欠落 -> 拒否
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            "Sec-Fetch-Site": "same-origin",
            [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          },
        }),
        url,
      ),
    ).toBe(false);

    // Origin 欠落かつ Referer が別オリジン -> 拒否
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Referer: "https://evil.example/form",
            [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          },
        }),
        url,
      ),
    ).toBe(false);

    // Origin 不一致 -> 拒否
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Origin: "https://evil.example",
            [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          },
        }),
        url,
      ),
    ).toBe(false);

    // Sec-Fetch-Site: same-site / cross-site / none -> 拒否
    for (const badSite of ["same-site", "cross-site", "none"]) {
      expect(
        isSameOriginPost(
          new Request(url, {
            method: "POST",
            headers: {
              Origin: "https://poto.ank.red",
              "Sec-Fetch-Site": badSite,
              [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
            },
          }),
          url,
        ),
      ).toBe(false);
    }

    // カスタムヘッダ X-Poto-Request 欠落または値違い -> 拒否
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Origin: "https://poto.ank.red",
            "Sec-Fetch-Site": "same-origin",
          },
        }),
        url,
      ),
    ).toBe(false);
    expect(
      isSameOriginPost(
        new Request(url, {
          method: "POST",
          headers: {
            Origin: "https://poto.ank.red",
            "Sec-Fetch-Site": "same-origin",
            [POTO_REQUEST_HEADER_NAME]: "0",
          },
        }),
        url,
      ),
    ).toBe(false);
  });

  test("POST /api/x/post と /api/x/logout が CSRF 違反リクエストを 403 で拒否する", async () => {
    const env = createMockEnv();
    const form = new FormData();
    form.append("text", "test");

    const noOriginNoReferer = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: { [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE },
        body: form,
      }),
      env,
    );
    expect(noOriginNoReferer.status).toBe(403);

    const sameSiteLogout = await worker.fetch(
      new Request("https://poto.ank.red/api/x/logout", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-site",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
        },
      }),
      env,
    );
    expect(sameSiteLogout.status).toBe(403);

    const noCustomHeaderPost = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
        },
        body: form,
      }),
      env,
    );
    expect(noCustomHeaderPost.status).toBe(403);
  });

  test("添付ファイルの枚数・単一サイズ(5MB)・合計サイズ(20MB)超過を拒否する", async () => {
    const env = createMockEnv();
    const validCookie = await encryptJson(
      {
        accessToken: "acc-ok",
        expiresAt: Date.now() + 60_000,
        username: "tester",
      },
      env.X_SESSION_SECRET!,
    );

    // 5枚添付は 400
    const tooManyForm = new FormData();
    tooManyForm.append("text", "5 files");
    for (let i = 0; i < 5; i += 1) {
      tooManyForm.append(
        "files",
        new File([new Uint8Array([1, 2])], `p${i}.png`, { type: "image/png" }),
      );
    }
    const tooManyRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${validCookie}`,
        },
        body: tooManyForm,
      }),
      env,
    );
    expect(tooManyRes.status).toBe(400);

    // 単一ファイル 5MB 超過は 413
    const oversizeFile = new File(
      [new Uint8Array(X_MAX_SINGLE_FILE_BYTES + 1)],
      "huge.png",
      { type: "image/png" },
    );
    const oversizeForm = new FormData();
    oversizeForm.append("text", "too large");
    oversizeForm.append("files", oversizeFile);
    const oversizeRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${validCookie}`,
        },
        body: oversizeForm,
      }),
      env,
    );
    expect(oversizeRes.status).toBe(413);

    // Content-Length が合計上限超過の場合も 413 で早期拒否
    const hugeHeaderForm = new FormData();
    hugeHeaderForm.append("text", "header limit");
    const hugeHeaderRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${validCookie}`,
          "Content-Length": String(X_MAX_TOTAL_UPLOAD_BYTES + 2 * 1024 * 1024),
        },
        body: hugeHeaderForm,
      }),
      env,
    );
    expect(hugeHeaderRes.status).toBe(413);

    // 単体バリデータで 5MB*4=20MB は許可・単一超過は 413 を検証
    const exactLimitFiles = [0, 1, 2, 3].map(
      (i) =>
        new File([new Uint8Array(X_MAX_SINGLE_FILE_BYTES)], `ok${i}.jpg`, {
          type: "image/jpeg",
        }),
    );
    expect(validateXUploadFiles(exactLimitFiles)).toEqual({ ok: true });
    expect(validateXUploadFiles([oversizeFile])).toMatchObject({
      ok: false,
      status: 413,
    });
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

  test("parseCookies が先勝ち（first-match-wins）で兄弟サブドメイン Cookie Shadowing を防止する", () => {
    const req = new Request("https://poto.ank.red/api/x/session", {
      headers: {
        Cookie:
          "poto_x_session=legit-host-cookie; other=1; poto_x_session=evil-sibling-cookie",
      },
    });
    const parsed = parseCookies(req);
    expect(parsed.poto_x_session).toBe("legit-host-cookie");
    expect(parsed.other).toBe("1");
  });

  test("POST /api/x/post が不正ペイロード・アカウント不一致時に Refresh Token を消費せず拒否する", async () => {
    const env = createMockEnv();
    const expiringCookie = await encryptJson(
      {
        accessToken: "old-access",
        refreshToken: "old-refresh",
        expiresAt: Date.now() - 1_000,
        username: "account_a",
        targetId: "x-target-a",
      },
      env.X_SESSION_SECRET!,
    );

    let refreshCalled = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input) === "https://api.x.com/2/oauth2/token") {
        refreshCalled += 1;
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    // 1. 空本文 (400) では Refresh Token を消費しない
    const emptyForm = new FormData();
    emptyForm.append("text", "   ");
    const emptyRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: emptyForm,
      }),
      env,
    );
    expect(emptyRes.status).toBe(400);
    expect(refreshCalled).toBe(0);
    expect(emptyRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(emptyRes.headers.get("Cache-Control")).toBe("no-store");

    // 2. 複数 X アカウント設定時のターゲットID不一致 (409) も Refresh Token 消費前に拒否
    const wrongTargetForm = new FormData();
    wrongTargetForm.append("text", "誤爆テスト");
    wrongTargetForm.append("targetId", "x-target-b");
    const wrongTargetRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: wrongTargetForm,
      }),
      env,
    );
    expect(wrongTargetRes.status).toBe(409);
    expect(refreshCalled).toBe(0);

    // 3. 期待アカウントハンドル不一致 (409) も拒否
    const wrongHandleForm = new FormData();
    wrongHandleForm.append("text", "別ハンドルテスト");
    wrongHandleForm.append("targetId", "x-target-a");
    wrongHandleForm.append("expectedUsername", "account_b");
    const wrongHandleRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: wrongHandleForm,
      }),
      env,
    );
    expect(wrongHandleRes.status).toBe(409);
    expect(refreshCalled).toBe(0);
  });

  test("POST /api/x/post でリフレッシュ後の下流エラー時に新しい Set-Cookie を保持し、回復不能401時は Cookie をクリアする", async () => {
    const env = createMockEnv();
    const expiringCookie = await encryptJson(
      {
        accessToken: "old-access",
        refreshToken: "old-refresh",
        expiresAt: Date.now() - 1_000,
        username: "tester",
        targetId: "x-main",
      },
      env.X_SESSION_SECRET!,
    );

    // ケース1: リフレッシュ成功後に /2/tweets が 429 を返した場合、回転済み新 Set-Cookie を保持する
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
      if (String(input) === "https://api.x.com/2/tweets") {
        return new Response(JSON.stringify({ detail: "Too Many Requests" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const validForm = new FormData();
    validForm.append("text", "投稿テスト");
    validForm.append("targetId", "x-main");
    validForm.append("expectedUsername", "tester");

    const rateLimitRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: validForm,
      }),
      env,
    );

    expect(rateLimitRes.status).toBe(429);
    const rotatedCookie = rateLimitRes.headers.get("Set-Cookie") ?? "";
    expect(rotatedCookie).toContain("poto_x_session=");
    expect(rotatedCookie).not.toContain("Max-Age=0");

    // ケース2: リフレッシュが invalid_grant (400/401) で回復不能失効した場合、失効 Cookie を Max-Age=0 でクリアする
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input) === "https://api.x.com/2/oauth2/token") {
        return new Response(
          JSON.stringify({
            error: "invalid_grant",
            error_description: "Refresh token revoked",
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const revokedForm = new FormData();
    revokedForm.append("text", "失効テスト");
    revokedForm.append("targetId", "x-main");
    const revokedRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/post", {
        method: "POST",
        headers: {
          Origin: "https://poto.ank.red",
          "Sec-Fetch-Site": "same-origin",
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
          Cookie: `poto_x_session=${expiringCookie}`,
        },
        body: revokedForm,
      }),
      env,
    );
    expect(revokedRes.status).toBe(401);
    const clearedCookie = revokedRes.headers.get("Set-Cookie") ?? "";
    expect(clearedCookie).toContain("poto_x_session=");
    expect(clearedCookie).toContain("Max-Age=0");
    expect(revokedRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(revokedRes.headers.get("Cache-Control")).toBe("no-store");
  });

  test("API レスポンスすべてにセキュリティヘッダーが付与される", async () => {
    const env = createMockEnv();
    const sessionRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/session"),
      env,
    );
    expect(sessionRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(sessionRes.headers.get("Cache-Control")).toBe("no-store");
    expect(sessionRes.headers.get("X-Frame-Options")).toBe("DENY");
    expect(sessionRes.headers.get("Referrer-Policy")).toBe("no-referrer");

    const authRes = await worker.fetch(
      new Request("https://poto.ank.red/api/x/auth?targetId=x-1"),
      env,
    );
    expect(authRes.status).toBe(302);
    expect(authRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(authRes.headers.get("Cache-Control")).toBe("no-store");
  });
});
