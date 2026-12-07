import { afterEach, describe, expect, test } from "bun:test";
import { PostDispatcherService } from "../src/core/targets/dispatcher";
import { MisskeyTargetService } from "../src/core/targets/misskey";
import {
  countXWeightedLength,
  POTO_REQUEST_HEADER_NAME,
  POTO_REQUEST_HEADER_VALUE,
  X_URL_WEIGHTED_LENGTH,
  XTargetService,
} from "../src/core/targets/x";
import type { PostTarget, TargetAdapter } from "../src/core/types";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createDummyFile(name: string, type: string, bytes: Uint8Array): File {
  return new File([bytes], name, { type });
}

describe("PostDispatcherService", () => {
  test("上限超過ターゲットの検出と切り詰め・Promise.allSettled 耐性を検証する", async () => {
    const receivedCounts = new Map<string, number>();

    const mockMisskey: TargetAdapter = {
      type: "misskey",
      async post(target, payload) {
        receivedCounts.set(target.id, payload.files.length);
        throw new Error("Misskey 一時障害");
      },
    };

    const mockX: TargetAdapter = {
      type: "x",
      async post(target, payload) {
        receivedCounts.set(target.id, payload.files.length);
        return {
          targetId: target.id,
          targetName: target.name,
          targetType: "x",
          ok: true,
          postUrl: "https://x.com/i/web/status/123",
          uploadedFileCount: payload.files.length,
        };
      },
    };

    const mockMastodon: TargetAdapter = {
      type: "mastodon",
      async post(target, payload) {
        receivedCounts.set(target.id, payload.files.length);
        return {
          targetId: target.id,
          targetName: target.name,
          targetType: "mastodon",
          ok: true,
          postUrl: "https://mastodon.social/@user/456",
          uploadedFileCount: payload.files.length,
        };
      },
    };

    const dispatcher = new PostDispatcherService({
      misskey: mockMisskey,
      mastodon: mockMastodon,
      x: mockX,
    });

    const targets: PostTarget[] = [
      {
        id: "mk-1",
        name: "Misskey.io",
        type: "misskey",
        maxTextLength: 3000,
        maxFiles: 2,
        enabled: true,
      },
      {
        id: "md-1",
        name: "Mastodon",
        type: "mastodon",
        mastodonVisibility: "public",
        maxTextLength: 500,
        maxFiles: 4,
        enabled: true,
      },
      {
        id: "x-1",
        name: "X",
        type: "x",
        xMode: "intent",
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
    ];

    const files = [1, 2, 3].map((n) =>
      createDummyFile(`img${n}.avif`, "image/avif", new Uint8Array([n, 2, 3])),
    );

    const over = dispatcher.getOverLimitTargets(targets, files.length);
    expect(over.map((t) => t.id)).toEqual(["mk-1"]);

    const confirmContent = dispatcher.buildFileLimitConfirmContent(
      over,
      files.length,
    );
    expect(confirmContent.message).toContain("先頭 2 枚");

    const results = await dispatcher.dispatch(targets, {
      text: "テスト",
      files,
    });

    expect(results).toHaveLength(3);
    expect(receivedCounts.get("mk-1")).toBe(2);
    expect(receivedCounts.get("md-1")).toBe(3);
    expect(receivedCounts.get("x-1")).toBe(3);
    // 片方が例外を投げても、他ターゲットの成功結果が維持される
    expect(results[0].ok).toBe(false);
    expect(results[0].error).toContain("Misskey 一時障害");
    expect(results[0].truncatedFromCount).toBe(3);
    expect(results[1].ok).toBe(true);
    expect(results[1].targetType).toBe("mastodon");
    expect(results[1].uploadedFileCount).toBe(3);
    expect(results[2].ok).toBe(true);
    expect(results[2].uploadedFileCount).toBe(3);
  });
});

describe("MisskeyTargetService", () => {
  test("AVIF画像を再エンコードせず原本 File のままアップロードし、公開範囲を送信する", async () => {
    const service = new MisskeyTargetService();
    const rawAvifBytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
    ]);
    const avifFile = createDummyFile("photo.avif", "image/avif", rawAvifBytes);

    let uploadedFile: File | null = null;
    let noteRequestBody: Record<string, unknown> | null = null;

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url.endsWith("/api/drive/files/create")) {
        const body = init?.body as FormData;
        const entry = body.get("file");
        if (entry instanceof File) {
          uploadedFile = entry;
        }
        return new Response(JSON.stringify({ id: "drive-file-001" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/notes/create")) {
        noteRequestBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({ createdNote: { id: "note-999" } }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const target: PostTarget = {
      id: "mk-avif",
      name: "Misskey.io",
      type: "misskey",
      endpoint: "https://misskey.io/",
      token: "secret-token",
      misskeyVisibility: "home",
      misskeyLocalOnly: true,
      maxTextLength: 3000,
      maxFiles: 16,
      enabled: true,
    };

    const result = await service.post(target, {
      text: "AVIFテスト",
      files: [avifFile],
    });

    expect(result.ok).toBe(true);
    expect(result.postUrl).toBe("https://misskey.io/notes/note-999");
    expect(result.uploadedFileCount).toBe(1);
    expect(uploadedFile).not.toBeNull();
    expect(uploadedFile!.name).toBe("photo.avif");
    expect(uploadedFile!.type).toBe("image/avif");
    expect(new Uint8Array(await uploadedFile!.arrayBuffer())).toEqual(
      rawAvifBytes,
    );
    expect(noteRequestBody).toEqual({
      i: "secret-token",
      text: "AVIFテスト",
      fileIds: ["drive-file-001"],
      visibility: "home",
      localOnly: true,
    });
  });
});

describe("XTargetService", () => {
  test("countXWeightedLength が半角1・CJK/絵文字2・URL 23文字換算で正しく計算する", () => {
    expect(countXWeightedLength("")).toBe(0);
    expect(countXWeightedLength("hello")).toBe(5);
    expect(countXWeightedLength("こんにちは")).toBe(10);
    expect(countXWeightedLength("あ".repeat(140))).toBe(280);
    expect(countXWeightedLength("あ".repeat(141))).toBe(282);
    expect(countXWeightedLength("🚀")).toBe(2);
    expect(
      countXWeightedLength(
        "見てね https://example.com/very/long/path/with?query=12345678901234567890",
      ),
    ).toBe(6 + 1 + X_URL_WEIGHTED_LENGTH);
    // URL 直後の日本語句点は URL に含めず 2 ウェイトとして加算される
    expect(countXWeightedLength("https://a.co。")).toBe(
      X_URL_WEIGHTED_LENGTH + 2,
    );
  });

  test("文字数上限超過時は送信せずにエラーを返す（日本語141文字超過を含む）", async () => {
    const service = new XTargetService();
    const target: PostTarget = {
      id: "x-test",
      name: "X",
      type: "x",
      xMode: "intent",
      maxTextLength: 280,
      maxFiles: 4,
      enabled: true,
    };

    const overJapanese = await service.post(target, {
      text: "あ".repeat(141),
      files: [],
    });

    expect(overJapanese.ok).toBe(false);
    expect(overJapanese.error).toContain("文字数上限（280文字");
    expect(overJapanese.error).toContain("X換算 282文字");
  });

  test("外部中継モードで Bearer トークンと原本ファイルを送信する", async () => {
    const service = new XTargetService();
    let capturedAuth: string | null = null;
    let capturedText: FormDataEntryValue | null = null;

    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get("Authorization");
      const formData = init?.body as FormData;
      capturedText = formData.get("text");
      return new Response(
        JSON.stringify({ id: "tw-1", url: "https://x.com/u/status/tw-1" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }) as typeof fetch;

    const target: PostTarget = {
      id: "x-relay",
      name: "X中継",
      type: "x",
      xMode: "relay",
      endpoint: "https://relay.example.com/post",
      token: "my-bearer",
      maxTextLength: 280,
      maxFiles: 20,
      enabled: true,
    };

    const result = await service.post(target, {
      text: "hello relay",
      files: [],
    });

    expect(result.ok).toBe(true);
    expect(result.postUrl).toBe("https://x.com/u/status/tw-1");
    expect(capturedAuth).toBe("Bearer my-bearer");
    expect(capturedText).toBe("hello relay");
  });

  test("OAuth モードの全 /api/x/* POST リクエストへ X-Poto-Request: 1 ヘッダを付与する", async () => {
    const service = new XTargetService();
    const sentRequests: Array<{ url: string; header: string | null }> = [];

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const headers = new Headers(init?.headers);
      sentRequests.push({
        url: String(input),
        header: headers.get(POTO_REQUEST_HEADER_NAME),
      });
      return new Response(
        JSON.stringify({ id: "tw-2", url: "https://x.com/u/status/tw-2" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }) as typeof fetch;

    const target: PostTarget = {
      id: "x-oauth",
      name: "X",
      type: "x",
      xMode: "oauth",
      maxTextLength: 280,
      maxFiles: 4,
      enabled: true,
    };

    const postResult = await service.post(target, {
      text: "oauth post",
      files: [],
    });
    expect(postResult.ok).toBe(true);

    await service.logoutOAuth();

    expect(sentRequests).toEqual([
      { url: "/api/x/post", header: POTO_REQUEST_HEADER_VALUE },
      { url: "/api/x/logout", header: POTO_REQUEST_HEADER_VALUE },
    ]);
  });
});
