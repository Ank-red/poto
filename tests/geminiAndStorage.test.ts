import { describe, expect, test } from "bun:test";
import {
  GeminiFilterService,
  isFilterAbortError,
} from "../src/core/ai/geminiFilter";
import { StorageService } from "../src/core/storage/storageService";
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
