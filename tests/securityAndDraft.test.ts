import { afterEach, describe, expect, test } from "bun:test";
import { DraftSyncController } from "../src/core/storage/draftSyncController";
import { SettingsService } from "../src/core/storage/settingsService";
import { MastodonTargetService } from "../src/core/targets/mastodon";
import {
  MisskeyTargetService,
  resolveValidatedMiAuthSessionId,
} from "../src/core/targets/misskey";
import { XTargetService } from "../src/core/targets/x";
import type { PostTarget } from "../src/core/types";
import { sanitizeExternalHttpUrl } from "../src/core/url";

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, "localStorage", {
    value: originalLocalStorage,
    configurable: true,
    writable: true,
  });
});

describe("[PT-01] 外部投稿 URL サニタイズ (sanitizeExternalHttpUrl)", () => {
  test("http/https のみ許可し、javascript:/vbscript:/data:/プロトコル相対/認証付きを拒否する", () => {
    expect(sanitizeExternalHttpUrl("https://misskey.io/notes/abc")).toBe(
      "https://misskey.io/notes/abc",
    );
    expect(sanitizeExternalHttpUrl("http://example.com/post/1")).toBe(
      "http://example.com/post/1",
    );

    const dangerousUrls: unknown[] = [
      "",
      "   ",
      undefined,
      null,
      123,
      "javascript:alert(1)",
      "JAVASCRIPT:void(0)",
      "  javascript:alert(document.cookie)  ",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://poto.ank.red/1234",
      "file:///etc/passwd",
      "//evil.example/phish",
      "\\\\evil.example\\share",
      "https://evil.example/\nalert(1)",
      "https://user:pass@evil.example/post",
    ];

    for (const bad of dangerousUrls) {
      expect(sanitizeExternalHttpUrl(bad)).toBeUndefined();
    }
  });

  test("SNS アダプタが外部応答の危険な postUrl を保存前に無害化する", async () => {
    // 1. Mastodon: data.url が javascript: の場合は安全なオリジン基準 URL へフォールバック
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          id: "status-1",
          url: "javascript:alert(1)",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const mastodon = new MastodonTargetService();
    const mdTarget: PostTarget = {
      id: "md-xss",
      name: "Mastodon",
      type: "mastodon",
      endpoint: "https://mstdn.example",
      token: "tok",
      maxTextLength: 500,
      maxFiles: 4,
      enabled: true,
    };
    const mdRes = await mastodon.post(mdTarget, { text: "hi", files: [] });
    expect(mdRes.ok).toBe(true);
    expect(mdRes.postUrl).toBe("https://mstdn.example/statuses/status-1");

    // 2. X OAuth / Relay: 外部応答の危険 URL を undefined で除去する
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          id: "tw-xss",
          url: "javascript:alert(localStorage.getItem('poto:settings:v1'))",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const xService = new XTargetService();
    const xOAuthRes = await xService.post(
      {
        id: "x-oauth",
        name: "X",
        type: "x",
        xMode: "oauth",
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
      { text: "hello", files: [] },
    );
    expect(xOAuthRes.ok).toBe(true);
    expect(xOAuthRes.postUrl).toBeUndefined();

    const xRelayRes = await xService.post(
      {
        id: "x-relay",
        name: "X Relay",
        type: "x",
        xMode: "relay",
        endpoint: "https://relay.example.com/post",
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
      { text: "hello", files: [] },
    );
    expect(xRelayRes.ok).toBe(true);
    expect(xRelayRes.postUrl).toBeUndefined();
  });
});

describe("[PT-07] リモート SNS URL の https 強制・SSRF 拒否・localStorage 保護", () => {
  test("Misskey / Mastodon / X Relay が平文 http やプライベート IP を拒否する", async () => {
    const misskey = new MisskeyTargetService();
    const mastodon = new MastodonTargetService();
    const xService = new XTargetService();

    const blockedOrigins = [
      "http://misskey.io",
      "http://localhost:3000",
      "https://localhost",
      "https://127.0.0.1",
      "https://192.168.1.10",
      "https://169.254.169.254",
      "https://[::1]",
      "https://user:pass@misskey.io",
      "//evil.example",
    ];

    for (const url of blockedOrigins) {
      expect(() => misskey.normalizeOrigin(url)).toThrow();
      expect(() => mastodon.normalizeOrigin(url)).toThrow();
    }

    expect(misskey.normalizeOrigin("misskey.io")).toBe("https://misskey.io");
    expect(mastodon.normalizeOrigin("mastodon.social")).toBe(
      "https://mastodon.social",
    );

    const relayResult = await xService.post(
      {
        id: "x-http",
        name: "X Relay",
        type: "x",
        xMode: "relay",
        endpoint: "http://relay.example.com/post",
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
      { text: "test", files: [] },
    );
    expect(relayResult.ok).toBe(false);
    expect(relayResult.error).toContain("https://");
  });

  test("SettingsService.saveSettings が QuotaExceededError 時にクラッシュせず false を返す", () => {
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: () => null,
        setItem: () => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        },
        removeItem: () => undefined,
      },
      configurable: true,
      writable: true,
    });

    const service = new SettingsService();
    const defaults = service.createDefaultSettings();
    expect(service.saveSettings(defaults)).toBe(false);
  });
});

describe("[PT-02] Misskey MiAuth コールバックの Session ID 検証", () => {
  test("クエリの session が pending.sessionId と不一致なら拒否し、一致・省略時は pending.sessionId のみ返す", () => {
    const pending = { sessionId: "session-victim-123" };

    // 一致時は許可
    expect(
      resolveValidatedMiAuthSessionId(
        new URLSearchParams("miauth=1&session=session-victim-123"),
        pending,
      ),
    ).toEqual({ ok: true, sessionId: "session-victim-123" });

    // クエリ省略時は pending.sessionId を使用
    expect(
      resolveValidatedMiAuthSessionId(new URLSearchParams("miauth=1"), pending),
    ).toEqual({ ok: true, sessionId: "session-victim-123" });

    // 攻撃者の session が混入（Session Fixation / Login CSRF）した場合は即時拒否
    const mismatch = resolveValidatedMiAuthSessionId(
      new URLSearchParams("miauth=1&session=session-attacker-999"),
      pending,
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.error).toContain("一致しない");
    }

    // pending.sessionId が欠損している場合も拒否
    expect(
      resolveValidatedMiAuthSessionId(
        new URLSearchParams("miauth=1&session=session-attacker-999"),
        { sessionId: "" },
      ).ok,
    ).toBe(false);
  });
});

describe("[PT-04] DraftSyncController 下書き永続化・タブ切替維持・デバウンスキャンセル", () => {
  test("入力中テキストと添付画像がスナップショットで常時同期され、タブ切替相当の再復元でも消えない", async () => {
    const savedEvents: Array<{ text: string; fileNames: string[] }> = [];
    const controller = new DraftSyncController(
      {
        async saveDraft(text, files) {
          savedEvents.push({ text, fileNames: files.map((f) => f.name) });
        },
        async clearDraft() {
          savedEvents.push({ text: "", fileNames: [] });
        },
      },
      50,
    );

    const avifFile = new File([new Uint8Array([1, 2, 3])], "photo.avif", {
      type: "image/avif",
    });

    controller.scheduleSave("執筆中のテキスト", [avifFile]);
    expect(controller.hasPendingSave()).toBe(true);

    // タブ切替時に flush して戻ってきたときに同じ内容が取得できる
    await controller.flush();
    expect(controller.hasPendingSave()).toBe(false);
    expect(controller.getSnapshot().text).toBe("執筆中のテキスト");
    expect(controller.getSnapshot().files).toHaveLength(1);
    expect(controller.getSnapshot().files[0].name).toBe("photo.avif");
    expect(savedEvents).toEqual([
      { text: "執筆中のテキスト", fileNames: ["photo.avif"] },
    ]);
  });

  test("投稿完了・クリア時に保留中のデバウンス保存タイマーが確実にキャンセルされ古い下書きが復活しない", async () => {
    const operations: string[] = [];
    const controller = new DraftSyncController(
      {
        async saveDraft(text) {
          operations.push(`save:${text}`);
        },
        async clearDraft() {
          operations.push("clear");
        },
      },
      40,
    );

    controller.scheduleSave("送信直前の下書き", []);
    expect(controller.hasPendingSave()).toBe(true);

    // デバウンス発火前に送信完了によるクリアを実行
    await controller.clear();
    expect(controller.hasPendingSave()).toBe(false);
    expect(controller.getSnapshot()).toEqual({ text: "", files: [] });

    // デバウンス時間を過ぎても古い saveDraft は発火しない
    await new Promise((resolve) => setTimeout(resolve, 70));
    await controller.waitForIdle();

    expect(operations).toEqual(["clear"]);
  });

  test("非同期 saveDraft の進行中に clear を呼んでも最終的に clearDraft が勝つ", async () => {
    const operations: string[] = [];
    let markSaveStarted: (() => void) | null = null;
    const saveStarted = new Promise<void>((resolve) => {
      markSaveStarted = resolve;
    });
    let releaseFirstSave: (() => void) | null = null;

    const controller = new DraftSyncController(
      {
        async saveDraft(text) {
          operations.push(`save-start:${text}`);
          markSaveStarted?.();
          await new Promise<void>((resolve) => {
            releaseFirstSave = resolve;
          });
          operations.push(`save-end:${text}`);
        },
        async clearDraft() {
          operations.push("clear");
        },
      },
      10,
    );

    controller.scheduleSave("保存中テキスト", []);
    const flushPromise = controller.flush();
    await saveStarted;
    const clearPromise = controller.clear();

    releaseFirstSave?.();
    await Promise.all([flushPromise, clearPromise]);

    expect(operations).toEqual([
      "save-start:保存中テキスト",
      "save-end:保存中テキスト",
      "clear",
    ]);
  });
});
