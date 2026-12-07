import { afterEach, describe, expect, test } from "bun:test";
import {
  createDefaultNgWordSettings,
  DEFAULT_NG_WORD_PRESETS,
  NgWordService,
  normalizeNgWordText,
  parseNgWordListContent,
} from "../src/core/filter/ngWordService";
import { DB_VERSION } from "../src/core/storage/storageService";
import type { CachedNgWordList, NgWordSettings } from "../src/core/types";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("NgWordService", () => {
  const service = new NgWordService();

  test("IndexedDB スキーマが v2 で既定プリセットがデフォルトONになっている", () => {
    expect(DB_VERSION).toBe(2);
    const defaults = createDefaultNgWordSettings();
    expect(defaults.enabled).toBe(true);
    expect(defaults.subscriptions.length).toBe(DEFAULT_NG_WORD_PRESETS.length);
    expect(defaults.subscriptions.every((sub) => sub.enabled)).toBe(true);
    expect(
      defaults.subscriptions.some((sub) =>
        sub.url.includes("MosasoM/inappropriate-words-ja"),
      ),
    ).toBe(true);
    expect(
      defaults.subscriptions.some((sub) =>
        sub.url.includes("censor-text/profanity-list"),
      ),
    ).toBe(true);
  });

  test("NFKC正規化・大小文字正規化で照合し、原文の正確な範囲をハイライト分割する", () => {
    const settings: NgWordSettings = {
      enabled: true,
      subscriptions: [
        {
          id: "sub-ja",
          name: "日本語テスト辞書",
          url: "https://example.com/ja.txt",
          enabled: true,
        },
        {
          id: "sub-en",
          name: "英語テスト辞書",
          url: "https://example.com/en.txt",
          enabled: true,
        },
      ],
      customWords: ["バカタレ"],
      excludedWords: ["テスト除外"],
    };

    const caches: Record<string, CachedNgWordList> = {
      "sub-ja": {
        id: "sub-ja",
        url: "https://example.com/ja.txt",
        words: ["ガチギレ", "テスト除外"],
        fetchedAt: "2026-12-07T00:00:00.000Z",
      },
      "sub-en": {
        id: "sub-en",
        url: "https://example.com/en.txt",
        words: ["fuck", "ass"],
        fetchedAt: "2026-12-07T00:00:00.000Z",
      },
    };

    expect(normalizeNgWordText("ＦＵＣＫｱｲｳ")).toBe("fuckアイウ");

    // 全角英数・半角カナ・除外ワード・部分一致誤爆ケース(class/pass)を同時に検証
    const text = "passするclassでＦＵＣＫとｶﾞﾁｷﾞﾚしたけどテスト除外はOK";
    const result = service.checkText(text, settings, caches);

    expect(result.hit).toBe(true);
    expect(result.matchedWords).toEqual(["fuck", "ガチギレ"]);
    expect(result.matches).toHaveLength(2);
    expect(result.matches[0].matchedText).toBe("ＦＵＣＫ");
    expect(result.matches[1].matchedText).toBe("ｶﾞﾁｷﾞﾚ");

    // セグメントを結合すると原文と完全一致する
    expect(result.segments.map((s) => s.text).join("")).toBe(text);
    const highlighted = result.segments
      .filter((s) => s.matched)
      .map((s) => s.text);
    expect(highlighted).toEqual(["ＦＵＣＫ", "ｶﾞﾁｷﾞﾚ"]);
  });

  test("除外ワードやフィルタOFF時はヒットしない", () => {
    const settings: NgWordSettings = {
      enabled: true,
      subscriptions: [],
      customWords: ["ダメ言葉"],
      excludedWords: ["ﾀﾞﾒ言葉"],
    };

    expect(service.checkText("ダメ言葉を含む", settings, {}).hit).toBe(false);

    const disabledSettings: NgWordSettings = {
      ...settings,
      enabled: false,
      excludedWords: [],
    };
    expect(service.checkText("ダメ言葉を含む", disabledSettings, {}).hit).toBe(
      false,
    );
  });

  test("テキスト行・コメント・JSON配列・オブジェクト形式の辞書を柔軟にパースする", () => {
    const textParsed = parseNgWordListContent(
      "# comment\n// comment2\n単語A\n単語B, 単語C\n単語a\n",
    );
    expect(textParsed).toEqual(["単語A", "単語B", "単語C"]);

    const jsonArrayParsed = parseNgWordListContent('["foo", "BAR", "foo"]');
    expect(jsonArrayParsed).toEqual(["foo", "BAR"]);

    const jsonObjParsed = parseNgWordListContent('{"words":["alpha","beta"]}');
    expect(jsonObjParsed).toEqual(["alpha", "beta"]);
  });

  test("fetchSubscription が ETag 付き条件付きリクエストと 304 キャッシュ維持を処理する", async () => {
    let sentIfNoneMatch: string | null = null;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const headers = new Headers(init?.headers);
      sentIfNoneMatch = headers.get("If-None-Match");
      if (sentIfNoneMatch === '"etag-v1"') {
        return new Response(null, { status: 304 });
      }
      return new Response("ワード1\nワード2\n", {
        status: 200,
        headers: { ETag: '"etag-v1"' },
      });
    }) as typeof fetch;

    const sub = {
      id: "sub-test",
      name: "Test List",
      url: "https://example.com/list.txt",
      enabled: true,
    };

    const first = await service.fetchSubscription(sub, null);
    expect(first.ok).toBe(true);
    expect(first.notModified).toBe(false);
    expect(first.wordCount).toBe(2);
    expect(first.cached?.etag).toBe('"etag-v1"');

    const second = await service.fetchSubscription(sub, first.cached);
    expect(sentIfNoneMatch).toBe('"etag-v1"');
    expect(second.ok).toBe(true);
    expect(second.notModified).toBe(true);
    expect(second.wordCount).toBe(2);
  });
});
