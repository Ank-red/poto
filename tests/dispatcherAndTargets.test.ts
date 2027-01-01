import { afterEach, describe, expect, test } from "bun:test";
import { PostDispatcherService } from "../src/core/targetDispatcher.ts";
import {
  extractMisskeyFolderId,
  MisskeyTargetService,
} from "../src/core/targetMisskey.ts";
import {
  buildXIntentUrl,
  countXWeightedLength,
  shareToX,
  X_INTENT_POST_URL,
  X_URL_WEIGHTED_LENGTH,
  XTargetService,
} from "../src/core/targetX.ts";
import type { PostTarget, TargetAdapter } from "../src/core/types.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function setMockFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): void {
  globalThis.fetch = handler as unknown as typeof fetch;
}

function createDummyFile(
  name: string,
  type: string,
  bytes: Uint8Array<ArrayBuffer>,
): File {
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
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.error).toContain("Misskey 一時障害");
    expect(results[0]?.truncatedFromCount).toBe(3);
    expect(results[1]?.ok).toBe(true);
    expect(results[1]?.targetType).toBe("mastodon");
    expect(results[1]?.uploadedFileCount).toBe(3);
    expect(results[2]?.ok).toBe(true);
    expect(results[2]?.uploadedFileCount).toBe(3);
  });
});

describe("MisskeyTargetService", () => {
  test("AVIF画像を再エンコードせず原本 File のままアップロードし、公開範囲を送信する", async () => {
    const service = new MisskeyTargetService();
    const rawAvifBytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
    ]);
    const avifFile = createDummyFile("photo.avif", "image/avif", rawAvifBytes);

    const captured: {
      uploadedFile: File | null;
      formKeys: string[];
      uploadedNameField: FormDataEntryValue | null;
      noteRequestBody: Record<string, unknown> | null;
    } = {
      uploadedFile: null,
      formKeys: [],
      uploadedNameField: null,
      noteRequestBody: null,
    };

    setMockFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/drive/files/create")) {
        const body = init?.body as FormData;
        captured.formKeys = Array.from(body.keys());
        captured.uploadedNameField = body.get("name");
        const entry = body.get("file");
        if (entry instanceof File) {
          captured.uploadedFile = entry;
        }
        return new Response(JSON.stringify({ id: "drive-file-001" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/notes/create")) {
        captured.noteRequestBody = JSON.parse(String(init?.body)) as Record<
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
    });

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
    expect(captured.formKeys).toEqual(["i", "name", "file"]);
    expect(captured.uploadedNameField).toBe("photo.avif");
    expect(captured.uploadedFile).not.toBeNull();
    expect(captured.uploadedFile?.name).toBe("photo.avif");
    expect(captured.uploadedFile?.type).toBe("image/avif");
    expect(new Uint8Array(await captured.uploadedFile!.arrayBuffer())).toEqual(
      rawAvifBytes,
    );
    expect(captured.noteRequestBody).toEqual({
      i: "secret-token",
      text: "AVIFテスト",
      fileIds: ["drive-file-001"],
      visibility: "home",
      localOnly: true,
    });
  });

  test("アカウントごとのドライブ保存先フォルダ指定（folderId・URL抽出・一覧取得・新規フォルダ作成）が機能する", async () => {
    const service = new MisskeyTargetService();

    // 1. フォルダIDとドライブフォルダURLの正規化
    expect(extractMisskeyFolderId("")).toBe("");
    expect(extractMisskeyFolderId("  9xyz1234abcd  ")).toBe("9xyz1234abcd");
    expect(
      extractMisskeyFolderId(
        "https://misskey.io/my/drive/folder/9xyz1234abcd?foo=1",
      ),
    ).toBe("9xyz1234abcd");
    expect(extractMisskeyFolderId("https://misskey.io/notes/abc")).toBe("");

    // 2. MiAuth URL に read:drive が含まれる
    const miAuthUrl = new URL(
      service.buildMiAuthUrl(
        "https://misskey.io",
        "sess-1",
        "https://poto.ank.red/?miauth=1",
      ),
    );
    expect(miAuthUrl.searchParams.get("permission")).toBe(
      "write:notes,write:drive,read:drive,read:account",
    );

    const apiTrace: {
      listBody: Record<string, unknown> | null;
      createBody: Record<string, unknown> | null;
      uploadFormKeys: string[];
      uploadedFolderId: FormDataEntryValue | null;
    } = {
      listBody: null,
      createBody: null,
      uploadFormKeys: [],
      uploadedFolderId: null,
    };

    setMockFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/drive/folders")) {
        apiTrace.listBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify([
            { id: "fld-poto", name: "poto投稿用", parentId: "fld-parent" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/drive/folders/create")) {
        apiTrace.createBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({
            id: "fld-created",
            name: "イラスト",
            parentId: "fld-poto",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/drive/files/create")) {
        const form = init?.body as FormData;
        apiTrace.uploadFormKeys = Array.from(form.keys());
        apiTrace.uploadedFolderId = form.get("folderId");
        return new Response(JSON.stringify({ id: "drive-file-777" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/notes/create")) {
        return new Response(
          JSON.stringify({ createdNote: { id: "note-777" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const listed = await service.listDriveFolders(
      "https://misskey.io",
      "tok-1",
      "fld-parent",
    );
    expect(apiTrace.listBody).toEqual({
      i: "tok-1",
      limit: 100,
      folderId: "fld-parent",
    });
    expect(listed).toEqual([
      { id: "fld-poto", name: "poto投稿用", parentId: "fld-parent" },
    ]);

    const created = await service.createDriveFolder(
      "https://misskey.io",
      "tok-1",
      { name: "  イラスト  ", parentId: "fld-poto" },
    );
    expect(apiTrace.createBody).toEqual({
      i: "tok-1",
      name: "イラスト",
      parentId: "fld-poto",
    });
    expect(created).toEqual({
      id: "fld-created",
      name: "イラスト",
      parentId: "fld-poto",
    });

    const imageFile = createDummyFile(
      "art.avif",
      "image/avif",
      new Uint8Array([1, 2, 3]),
    );
    const postRes = await service.post(
      {
        id: "mk-folder",
        name: "Misskey創作",
        type: "misskey",
        endpoint: "https://misskey.io",
        token: "tok-1",
        misskeyFolderId: "https://misskey.io/my/drive/folder/fld-created",
        misskeyFolderName: "poto投稿用 / イラスト",
        maxTextLength: 3000,
        maxFiles: 16,
        enabled: true,
      },
      { text: "フォルダ指定投稿", files: [imageFile] },
    );

    expect(postRes.ok).toBe(true);
    expect(apiTrace.uploadFormKeys).toEqual(["i", "folderId", "name", "file"]);
    expect(apiTrace.uploadedFolderId).toBe("fld-created");

    // read:drive 未付与トークン (403) の場合は分かりやすい案内エラーを返す
    setMockFetch(async () => {
      return new Response(
        JSON.stringify({ error: { code: "PERMISSION_DENIED" } }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    });
    await expect(
      service.listDriveFolders("https://misskey.io", "tok-no-read"),
    ).rejects.toThrow("read:drive");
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

  test("送信時は API を呼ばず、共有用の本文・画像と投稿画面 URL を返す", async () => {
    const service = new XTargetService();
    let fetchCalled = false;
    setMockFetch(async () => {
      fetchCalled = true;
      return new Response("{}");
    });

    const target: PostTarget = {
      id: "x-share",
      name: "X",
      type: "x",
      maxTextLength: 280,
      maxFiles: 4,
      enabled: true,
    };
    const image = createDummyFile(
      "photo.png",
      "image/png",
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );

    const result = await service.post(target, {
      text: "共有テスト #poto",
      files: [image],
    });

    expect(fetchCalled).toBe(false);
    expect(result.ok).toBe(true);
    expect(result.uploadedFileCount).toBe(0);
    expect(result.share?.text).toBe("共有テスト #poto");
    expect(result.share?.files).toHaveLength(1);
    expect(result.share?.files[0]).toBe(image);
    expect(result.postUrl).toBe(buildXIntentUrl("共有テスト #poto"));
    expect(result.postUrl).toStartWith("https://x.com/intent/post?text=");
    expect(result.note).toContain("X で共有");
  });

  test("投稿画面 URL は本文を引き渡し、本文が空ならパラメータを付けない", () => {
    const url = new URL(buildXIntentUrl("こんにちは & さようなら"));
    expect(url.origin + url.pathname).toBe(X_INTENT_POST_URL);
    expect(url.searchParams.get("text")).toBe("こんにちは & さようなら");
    expect(buildXIntentUrl("   ")).toBe(X_INTENT_POST_URL);
  });

  test("共有メニューに対応していれば本文と画像をまとめて共有する", async () => {
    const image = createDummyFile("a.png", "image/png", new Uint8Array([1]));
    let shared: ShareData | null = null;
    const outcome = await shareToX(
      { text: "本文", files: [image] },
      {
        canShare: () => true,
        share: async (data) => {
          shared = data ?? null;
        },
      },
    );
    expect(outcome).toBe("shared");
    expect(shared!.text).toBe("本文");
    expect(shared!.files).toEqual([image]);
  });

  test("画像を共有できない環境では本文だけ共有せず、投稿画面方式へ切り替える", async () => {
    const image = createDummyFile("a.png", "image/png", new Uint8Array([1]));
    let shareCalled = false;
    const outcome = await shareToX(
      { text: "本文", files: [image] },
      {
        canShare: () => false,
        share: async () => {
          shareCalled = true;
        },
      },
    );
    expect(outcome).toBe("unsupported");
    expect(shareCalled).toBe(false);

    expect(await shareToX({ text: "本文", files: [] }, {})).toBe("unsupported");
    expect(await shareToX({ text: "本文", files: [] }, undefined)).toBe(
      "unsupported",
    );
  });

  test("共有メニューを閉じた場合は取りやめとして扱い、その他の失敗は投稿画面方式へ切り替える", async () => {
    const cancelled = await shareToX(
      { text: "本文", files: [] },
      {
        share: async () => {
          throw new DOMException("閉じた", "AbortError");
        },
      },
    );
    expect(cancelled).toBe("cancelled");

    const denied = await shareToX(
      { text: "本文", files: [] },
      {
        share: async () => {
          throw new DOMException("拒否", "NotAllowedError");
        },
      },
    );
    expect(denied).toBe("unsupported");
  });
});
