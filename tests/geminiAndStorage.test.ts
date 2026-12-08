import { describe, expect, test } from "bun:test";
import {
  GeminiFilterService,
  isFilterAbortError,
} from "../src/core/ai/geminiFilter";
import {
  formatStorageBytes,
  isProtectedBrowserCacheKey,
  StorageService,
} from "../src/core/storage/storageService";
import type { PrivateLogRecord } from "../src/core/types";

describe("GeminiFilterService.parseDecision", () => {
  const service = new GeminiFilterService();

  test("pass / revise / drop の構造化JSONを正しく解析する", () => {
    expect(
      service.parseDecision(
        JSON.stringify({
          status: "pass",
          reason: "制作進捗の共有であり問題ありません。",
          revisedText: null,
        }),
        "原文",
      ),
    ).toEqual({
      status: "pass",
      reason: "制作進捗の共有であり問題ありません。",
    });

    expect(
      service.parseDecision(
        JSON.stringify({
          status: "revise",
          reason: "少し表現を柔らかくすると伝わりやすいです。",
          revisedText: "修正後の文章です。",
        }),
        "トゲのある原文",
      ),
    ).toEqual({
      status: "revise",
      reason: "少し表現を柔らかくすると伝わりやすいです。",
      revisedText: "修正後の文章です。",
    });

    // revisedText が空なら原文へフォールバックする
    expect(
      service.parseDecision(
        JSON.stringify({
          status: "revise",
          reason: "要確認",
          revisedText: "   ",
        }),
        "原文フォールバック",
      ).revisedText,
    ).toBe("原文フォールバック");

    expect(
      service.parseDecision(
        JSON.stringify({
          status: "drop",
          reason: "衝動的な愚痴のため非公開ログ推奨です。",
        }),
        "愚痴",
      ),
    ).toEqual({
      status: "drop",
      reason: "衝動的な愚痴のため非公開ログ推奨です。",
    });
  });

  test("不正JSONや未知ステータスでエラーを送出し、AbortErrorを識別する", () => {
    expect(() => service.parseDecision("{broken", "原文")).toThrow();
    expect(() =>
      service.parseDecision(JSON.stringify({ status: "unknown" }), "原文"),
    ).toThrow();
    expect(isFilterAbortError(new DOMException("aborted", "AbortError"))).toBe(
      true,
    );
    expect(isFilterAbortError(new Error("network"))).toBe(false);
  });
});

describe("StorageService JSONL シリアライズ／パース", () => {
  const storage = new StorageService();

  test("JSONL の出力と解析が往復一致し、不正行や空行を安全に扱う", () => {
    const sampleLogs: PrivateLogRecord[] = [
      {
        id: "log-1",
        text: "今日は疲れた\nでも明日は頑張る",
        reason: "個人的な独り言",
        status: "drop",
        fileNames: ["a.avif", "b.png"],
        createdAt: "2026-12-06T08:00:00.000Z",
      },
      {
        id: "log-2",
        text: "手動メモ",
        reason: "手動退避",
        status: "manual",
        fileNames: [],
        createdAt: "2026-12-06T09:00:00.000Z",
      },
    ];

    const jsonl = storage.formatPrivateLogsAsJsonl(sampleLogs);
    const mixed = `${jsonl}\r\n\r\n{invalid json}\n{"text":""}\n`;
    const parsed = storage.parsePrivateLogsFromJsonl(mixed);

    expect(parsed.records).toEqual(sampleLogs);
    expect(parsed.invalidLines).toBe(2);
  });
});

describe("StorageService ストレージ使用量計測・キャッシュクリア", () => {
  const storage = new StorageService();

  test("formatStorageBytes が B / KB / MB / GB を読みやすく整形する", () => {
    expect(formatStorageBytes(0)).toBe("0 B");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(2048)).toBe("2.00 KB");
    expect(formatStorageBytes(15 * 1024 * 1024)).toBe("15.0 MB");
    expect(formatStorageBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });

  test("estimateStorageUsage が対応環境・非対応環境・例外環境を安全に処理する", async () => {
    const okEstimate = await storage.estimateStorageUsage({
      async estimate() {
        return {
          usage: 12_582_912,
          quota: 1_073_741_824,
          usageDetails: {
            indexedDB: 2_097_152,
            caches: 10_485_760,
          },
        } as StorageEstimate;
      },
    });
    expect(okEstimate).toEqual({
      supported: true,
      usageBytes: 12_582_912,
      quotaBytes: 1_073_741_824,
      indexedDbBytes: 2_097_152,
      cachesBytes: 10_485_760,
    });

    expect(await storage.estimateStorageUsage(undefined)).toEqual({
      supported: false,
    });

    expect(
      await storage.estimateStorageUsage({
        async estimate() {
          throw new Error("Quota API disabled");
        },
      }),
    ).toEqual({ supported: false });
  });

  test("clearBrowserCaches が workbox-precache* を保護しつつモデル等の再取得可能キャッシュのみ削除する", async () => {
    const deleted: string[] = [];
    const count = await storage.clearBrowserCaches({
      async keys() {
        return [
          "workbox-precache",
          "workbox-precache-v2-https://poto.ank.red/",
          "transformers-cache",
          "custom-runtime-cache",
        ];
      },
      async delete(key: string) {
        deleted.push(key);
        return true;
      },
    });

    expect(isProtectedBrowserCacheKey("workbox-precache-v2-origin")).toBe(true);
    expect(isProtectedBrowserCacheKey("transformers-cache")).toBe(false);
    expect(count).toBe(2);
    expect(deleted).toEqual(["transformers-cache", "custom-runtime-cache"]);
    expect(await storage.clearBrowserCaches(undefined)).toBe(0);
  });
});
