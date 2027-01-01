import { afterEach, describe, expect, test } from "bun:test";
import { AhoCorasickAutomaton } from "../src/core/filterAhoCorasick.ts";
import {
  createDefaultNgWordSettings,
  DEFAULT_NG_WORD_PRESETS,
  MAX_NG_WORD_LENGTH,
  MAX_SUBSCRIPTION_BYTES,
  MAX_SUBSCRIPTION_WORDS,
  NgWordService,
  normalizeNgWordText,
  parseNgWordListContent,
  sanitizeWordList,
} from "../src/core/filterNgWordService.ts";
import { DB_VERSION } from "../src/core/storageService.ts";
import type { CachedNgWordList, NgWordSettings } from "../src/core/types.ts";

const originalFetch = globalThis.fetch;

function setMockFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): void {
  globalThis.fetch = handler as unknown as typeof fetch;
}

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
    expect(result.matches[0]?.matchedText).toBe("ＦＵＣＫ");
    expect(result.matches[1]?.matchedText).toBe("ｶﾞﾁｷﾞﾚ");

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
    const etagState: { sentIfNoneMatch: string | null } = {
      sentIfNoneMatch: null,
    };
    setMockFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      etagState.sentIfNoneMatch = headers.get("If-None-Match");
      if (etagState.sentIfNoneMatch === '"etag-v1"') {
        return new Response(null, { status: 304 });
      }
      return new Response("ワード1\nワード2\n", {
        status: 200,
        headers: { ETag: '"etag-v1"' },
      });
    });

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
    expect(etagState.sentIfNoneMatch).toBe('"etag-v1"');
    expect(second.ok).toBe(true);
    expect(second.notModified).toBe(true);
    expect(second.wordCount).toBe(2);
  });

  test("AhoCorasickAutomaton が失敗遷移・重複一致・正規表現メタ文字を安全に線形時間照合する", () => {
    const automaton = new AhoCorasickAutomaton<string>();
    automaton.addPattern("ab", "p1");
    automaton.addPattern("bc", "p2");
    automaton.addPattern("abc", "p3");
    automaton.addPattern("c", "p4");
    automaton.addPattern("(a+)+$", "regex-literal");
    automaton.build();

    const hits = automaton.search("ＡＢcと(a+)+$");
    expect(hits.map((h) => [h.pattern, h.matchedText, h.payload])).toEqual([
      ["ab", "ＡＢ", "p1"],
      ["abc", "ＡＢc", "p3"],
      ["bc", "Ｂc", "p2"],
      ["c", "c", "p4"],
      ["(a+)+$", "(a+)+$", "regex-literal"],
    ]);
  });

  test("50,000語辞書と長文でも線形時間で高速に照合できる", () => {
    const hugeWords: string[] = [];
    for (let i = 0; i < MAX_SUBSCRIPTION_WORDS; i += 1) {
      hugeWords.push(`ngtoken_${i.toString(36)}`);
    }

    const settings: NgWordSettings = {
      enabled: true,
      subscriptions: [
        {
          id: "sub-huge",
          name: "Huge Dict",
          url: "https://example.com/huge.txt",
          enabled: true,
        },
      ],
      customWords: [],
      excludedWords: [],
    };
    const caches: Record<string, CachedNgWordList> = {
      "sub-huge": {
        id: "sub-huge",
        url: "https://example.com/huge.txt",
        words: hugeWords,
        fetchedAt: "2026-12-07T00:00:00.000Z",
      },
    };

    const longText = `${"安全な文章です。".repeat(4000)}ngtoken_z0${"続きのテキスト。".repeat(2000)}`;
    const startedAt = performance.now();
    const result = service.checkText(longText, settings, caches);
    const elapsedMs = performance.now() - startedAt;

    expect(result.hit).toBe(true);
    expect(result.matchedWords).toContain("ngtoken_z0");
    expect(elapsedMs).toBeLessThan(2000);
  });

  test("normalizeSubscriptionUrl が https 以外・認証情報付き・ローカル/プライベート/特殊IPv6宛先をすべて拒否する", () => {
    const disallowedUrls = [
      "http://example.com/list.txt",
      "ftp://example.com/list.txt",
      "https://user:pass@example.com/list.txt",
      "https://user@example.com/list.txt",
      "https://localhost/list.txt",
      "https://sub.localhost/list.txt",
      "https://127.0.0.1/list.txt",
      "https://127.1/list.txt",
      "https://0.0.0.0/list.txt",
      "https://10.0.0.5/list.txt",
      "https://100.64.0.1/list.txt",
      "https://172.16.0.1/list.txt",
      "https://172.31.255.254/list.txt",
      "https://192.0.0.1/list.txt",
      "https://192.0.0.254/list.txt",
      "https://192.0.2.1/list.txt",
      "https://192.88.99.1/list.txt",
      "https://192.168.1.10/list.txt",
      "https://198.51.100.5/list.txt",
      "https://203.0.113.9/list.txt",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/list.txt",
      "https://[0:0:0:0:0:0:0:1]/list.txt",
      "https://[::ffff:127.0.0.1]/list.txt",
      "https://[::ffff:8.8.8.8]/list.txt",
      "https://[::ffff:0:127.0.0.1]/list.txt",
      "https://[64:ff9b::127.0.0.1]/list.txt",
      "https://[64:ff9b::8.8.8.8]/list.txt",
      "https://[64:ff9b:1::1]/list.txt",
      "https://[2002:7f00:0001::1]/list.txt",
      "https://[2001:0000:4136:e378::1]/list.txt",
      "https://[fe80::1]/list.txt",
      "https://[fc00::1]/list.txt",
      "https://[fd00::1]/list.txt",
      "https://printer.local/list.txt",
      "https://metadata/list.txt",
    ];

    for (const badUrl of disallowedUrls) {
      expect(() => service.normalizeSubscriptionUrl(badUrl)).toThrow();
    }

    expect(
      service.normalizeSubscriptionUrl(
        "https://raw.githubusercontent.com/MosasoM/inappropriate-words-ja/master/Offensive.txt",
      ),
    ).toBe(
      "https://raw.githubusercontent.com/MosasoM/inappropriate-words-ja/master/Offensive.txt",
    );
    // 172.32.0.1 はパブリックIP帯なので許可される
    expect(
      service.normalizeSubscriptionUrl("https://172.32.0.1/list.txt"),
    ).toBe("https://172.32.0.1/list.txt");
  });

  test("fetchSubscription が 2MB 上限超過（Content-Length / ストリーム）・タイムアウト用 signal・危険リダイレクトを遮断する", async () => {
    const sub = {
      id: "sub-sec",
      name: "Security Test",
      url: "https://example.com/words.txt",
      enabled: true,
    };

    // 1. タイムアウト用 AbortSignal が渡されること + Content-Length 2MB 超拒否
    let receivedSignal: AbortSignal | undefined;
    setMockFetch(async (_input: RequestInfo | URL, init?: RequestInit) => {
      receivedSignal = init?.signal ?? undefined;
      return new Response("ok", {
        status: 200,
        headers: { "Content-Length": String(MAX_SUBSCRIPTION_BYTES + 1) },
      });
    });

    const tooLargeHeaderRes = await service.fetchSubscription(sub, null);
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(tooLargeHeaderRes.ok).toBe(false);
    expect(tooLargeHeaderRes.error).toContain("2MB");

    // 2. Content-Length 無しでストリームが 2MB を超えたら読み取り途中で打ち切り拒否
    let cancelled = false;
    setMockFetch(async () => {
      const chunk = new Uint8Array(600 * 1024).fill(0x61); // 600KB
      let sentChunks = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sentChunks >= 5) {
            controller.close();
            return;
          }
          sentChunks += 1;
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, { status: 200 });
    });

    const streamOverRes = await service.fetchSubscription(sub, null);
    expect(streamOverRes.ok).toBe(false);
    expect(cancelled).toBe(true);
    expect(streamOverRes.error).toContain("2MB");

    // 3. リダイレクト先 URL がプライベート IP / NAT64 / 平文 http の場合も拒否しボディを破棄する
    for (const badRedirect of [
      "https://127.0.0.1/internal.txt",
      "https://[64:ff9b::169.254.169.254]/meta",
      "http://example.com/downgrade.txt",
    ]) {
      setMockFetch(async () => {
        const res = new Response("secret", { status: 200 });
        Object.defineProperty(res, "url", {
          value: badRedirect,
        });
        return res;
      });

      const redirectSsrfRes = await service.fetchSubscription(sub, null);
      expect(redirectSsrfRes.ok).toBe(false);
    }
  });

  test("AhoCorasick オートマトンを辞書フィンガープリント単位でキャッシュし再構築を回避する", () => {
    const cachedService = new NgWordService();
    const settings: NgWordSettings = {
      enabled: true,
      subscriptions: [
        {
          id: "sub-cache",
          name: "キャッシュテスト辞書",
          url: "https://example.com/cache.txt",
          enabled: true,
        },
      ],
      customWords: ["禁止語A"],
      excludedWords: [],
    };
    const caches: Record<string, CachedNgWordList> = {
      "sub-cache": {
        id: "sub-cache",
        url: "https://example.com/cache.txt",
        words: ["辞書語B", "辞書語C"],
        fetchedAt: "2026-12-08T00:00:00.000Z",
      },
    };

    expect(cachedService.automatonBuildCount).toBe(0);

    // 同一辞書での連続照合は初回1回のみ構築し以降はキャッシュを再利用する
    expect(
      cachedService.checkText("テスト 禁止語A", settings, caches).hit,
    ).toBe(true);
    expect(
      cachedService.checkText("テスト 辞書語B", settings, caches).hit,
    ).toBe(true);
    expect(cachedService.checkText("安全な投稿", settings, caches).hit).toBe(
      false,
    );
    expect(cachedService.automatonBuildCount).toBe(1);

    // 辞書内容（カスタムワードや除外ワード）が変化した場合のみ再構築される
    const updatedSettings: NgWordSettings = {
      ...settings,
      excludedWords: ["禁止語A"],
    };
    expect(
      cachedService.checkText("テスト 禁止語A", updatedSettings, caches).hit,
    ).toBe(false);
    expect(cachedService.automatonBuildCount).toBe(2);
  });

  test("sanitizeWordList が 128 文字超ワードの除外と 50,000 語上限を強制する", () => {
    const valid128 = "あ".repeat(MAX_NG_WORD_LENGTH);
    const invalid129 = "い".repeat(MAX_NG_WORD_LENGTH + 1);
    expect(sanitizeWordList([valid128, invalid129])).toEqual([valid128]);

    const overWords: string[] = [];
    for (let i = 0; i < MAX_SUBSCRIPTION_WORDS + 25; i += 1) {
      overWords.push(`w_${i}`);
    }
    const sanitized = sanitizeWordList(overWords);
    expect(sanitized.length).toBe(MAX_SUBSCRIPTION_WORDS);
  });
});
