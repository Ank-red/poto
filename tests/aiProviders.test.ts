import { describe, expect, test } from "bun:test";
import { HarmBlockThreshold, HarmCategory } from "@google/genai";
import {
  buildFilterSystemPrompt,
  extractJsonObjectString,
  parseFilterDecisionJson,
} from "../src/core/ai/promptBuilder";
import { AiProviderRegistry } from "../src/core/ai/providerRegistry";
import {
  BrowserAiFilterProvider,
  detectBrowserLanguageModel,
  normalizeBrowserAvailability,
  type BrowserLanguageModelDetector,
  type BrowserLanguageModelHandle,
} from "../src/core/ai/providers/browserAiProvider";
import {
  describeGeminiResponseIssue,
  GEMINI_SAFETY_SETTINGS,
  GeminiFilterProvider,
} from "../src/core/ai/providers/geminiProvider";
import {
  checkLocalGemmaCapability,
  LocalGemmaFilterProvider,
  MIN_LOCAL_GEMMA_BUFFER_BYTES,
} from "../src/core/ai/providers/localGemmaProvider";

describe("AI プロンプト構築と JSON パーサ", () => {
  test("原則 pass・日本語 few-shot 例・厳格度プリセット・カスタム方針が反映される", () => {
    const standard = buildFilterSystemPrompt({ strictness: "standard" });
    expect(standard).toContain("原則 pass");
    expect(standard).toContain("few-shot");
    expect(standard).toContain("厳格度プリセット: 標準");

    const relaxed = buildFilterSystemPrompt({
      strictness: "relaxed",
      customPrompt: "ゲームの感想は常に通す",
    });
    expect(relaxed).toContain("厳格度プリセット: 緩め");
    expect(relaxed).toContain("ゲームの感想は常に通す");

    const strict = buildFilterSystemPrompt({ strictness: "strict" });
    expect(strict).toContain("厳格度プリセット: 厳しめ");
  });

  test("コードフェンスや前後説明文が付いた出力からも安全に JSON を抽出・パースできる", () => {
    const fenced = [
      "判定結果は以下の通りです。",
      "```json",
      '{"status":"revise","reason":"表現がやや強めです。","revisedText":"穏やかな表現にしました"}',
      "```",
      "以上です。",
    ].join("\n");

    expect(extractJsonObjectString(fenced)).toBe(
      '{"status":"revise","reason":"表現がやや強めです。","revisedText":"穏やかな表現にしました"}',
    );
    expect(parseFilterDecisionJson(fenced, "原文")).toEqual({
      status: "revise",
      reason: "表現がやや強めです。",
      revisedText: "穏やかな表現にしました",
    });

    const inlineJson =
      '思考メモ: 問題なし -> {"status":"pass","reason":"日常の感想です。","revisedText":null} 完了';
    expect(parseFilterDecisionJson(inlineJson, "原文")).toEqual({
      status: "pass",
      reason: "日常の感想です。",
    });
  });
});

describe("Gemini プロバイダの安全設定とレスポンス異常ハンドリング", () => {
  test("主要 4 カテゴリに BLOCK_NONE が明示指定されている", () => {
    const categories = GEMINI_SAFETY_SETTINGS.map((s) => s.category);
    expect(categories).toContain(HarmCategory.HARM_CATEGORY_HARASSMENT);
    expect(categories).toContain(HarmCategory.HARM_CATEGORY_HATE_SPEECH);
    expect(categories).toContain(HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT);
    expect(categories).toContain(HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT);
    expect(
      GEMINI_SAFETY_SETTINGS.every(
        (s) => s.threshold === HarmBlockThreshold.BLOCK_NONE,
      ),
    ).toBe(true);
  });

  test("promptFeedback.blockReason や finishReason 異常を日本語メッセージで説明する", () => {
    expect(
      describeGeminiResponseIssue({
        promptFeedback: { blockReason: "SAFETY" },
      }),
    ).toContain("SAFETY");

    expect(
      describeGeminiResponseIssue({
        text: "",
        candidates: [{ finishReason: "MAX_TOKENS" }],
      }),
    ).toContain("MAX_TOKENS");

    expect(
      describeGeminiResponseIssue({
        text: '{"status":"pass","reason":"OK"}',
        candidates: [{ finishReason: "STOP" }],
      }),
    ).toBeNull();
  });
});

describe("ブラウザ組み込み AI の機能検出とプロバイダ動作", () => {
  test("Chrome Prompt API (LanguageModel) を検出し、ディテクタ追加で他ブラウザにも対応できる", () => {
    expect(detectBrowserLanguageModel({})).toBeNull();

    const mockGlobal = {
      LanguageModel: {
        availability: async () => "available",
        create: async () => ({
          prompt: async () => '{"status":"pass","reason":"OK"}',
        }),
      },
    };
    const detected = detectBrowserLanguageModel(mockGlobal);
    expect(detected).not.toBeNull();
    expect(detected?.engineName).toContain("LanguageModel");

    // 将来の互換 API ディテクタ拡張テスト
    const customDetector: BrowserLanguageModelDetector = (g) => {
      if (typeof g.FutureFirefoxAi === "object" && g.FutureFirefoxAi !== null) {
        return {
          engineName: "Firefox Prompt API",
          availability: async () => "available",
          create: async () => ({ prompt: async () => "" }),
        };
      }
      return null;
    };
    const futureDetected = detectBrowserLanguageModel({ FutureFirefoxAi: {} }, [
      customDetector,
    ]);
    expect(futureDetected?.engineName).toBe("Firefox Prompt API");
  });

  test("availability 正規化・prepare 進捗通知・evaluate とセッション破棄が動作する", async () => {
    expect(normalizeBrowserAvailability("readily")).toBe("available");
    expect(normalizeBrowserAvailability("after-download")).toBe("downloadable");
    expect(normalizeBrowserAvailability("downloading")).toBe("downloading");
    expect(normalizeBrowserAvailability("no")).toBe("unavailable");

    let destroyedCount = 0;
    const mockHandle: BrowserLanguageModelHandle = {
      engineName: "Mock LanguageModel",
      async availability() {
        return "downloadable";
      },
      async create(options) {
        options?.monitor?.({
          addEventListener(_type, listener) {
            listener({ loaded: 0.5, total: 1 });
          },
        });
        return {
          async prompt() {
            return '{"status":"pass","reason":"問題ない日常投稿です。","revisedText":null}';
          },
          destroy() {
            destroyedCount += 1;
          },
        };
      },
    };

    const provider = new BrowserAiFilterProvider(() => mockHandle);
    const avail = await provider.checkAvailability();
    expect(avail.status).toBe("downloadable");
    expect(avail.requiresUserGesture).toBe(true);

    const progressHistory: number[] = [];
    await provider.prepare((p) => progressHistory.push(p.progress));
    expect(progressHistory).toContain(50);
    expect(progressHistory[progressHistory.length - 1]).toBe(100);

    const decision = await provider.evaluate({
      text: "今日はいい天気",
      fileCount: 0,
    });
    expect(decision.status).toBe("pass");
    expect(destroyedCount).toBe(2);
  });
});

describe("ローカル LLM (Gemma 4 E2B WebGPU) の非対応端末切り捨て判定", () => {
  const desktopBaseEnv = {
    hasGpu: true,
    requestAdapter: async () => ({
      limits: { maxBufferSize: MIN_LOCAL_GEMMA_BUFFER_BYTES * 2 },
    }),
    deviceMemory: 8,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0",
    isMobileHint: false,
    hasWorker: true,
  };

  test("モバイル・WebGPU不在・アダプタnull・バッファ不足・メモリ不足を明確に切り捨てる", async () => {
    const mobile = await checkLocalGemmaCapability({
      ...desktopBaseEnv,
      isMobileHint: true,
    });
    expect(mobile.supported).toBe(false);
    expect(mobile.reason).toContain("モバイル");

    const noGpu = await checkLocalGemmaCapability({
      ...desktopBaseEnv,
      hasGpu: false,
    });
    expect(noGpu.supported).toBe(false);
    expect(noGpu.reason).toContain("WebGPU");

    const nullAdapter = await checkLocalGemmaCapability({
      ...desktopBaseEnv,
      requestAdapter: async () => null,
    });
    expect(nullAdapter.supported).toBe(false);
    expect(nullAdapter.reason).toContain("アダプタ");

    const smallBuffer = await checkLocalGemmaCapability({
      ...desktopBaseEnv,
      requestAdapter: async () => ({
        limits: { maxBufferSize: 64 * 1024 * 1024 },
      }),
    });
    expect(smallBuffer.supported).toBe(false);
    expect(smallBuffer.reason).toContain("バッファ");

    const lowMem = await checkLocalGemmaCapability({
      ...desktopBaseEnv,
      deviceMemory: 2,
    });
    expect(lowMem.supported).toBe(false);
    expect(lowMem.reason).toContain("メモリ");

    const ok = await checkLocalGemmaCapability(desktopBaseEnv);
    expect(ok.supported).toBe(true);
  });

  test("対応端末でも既定では未ダウンロード（downloadable）扱いとなり、レジストリはブラウザAIを最優先推奨する", async () => {
    const gemma = new LocalGemmaFilterProvider(async () => ({
      supported: true,
    }));
    const gemmaAvail = await gemma.checkAvailability();
    expect(gemmaAvail.status).toBe("downloadable");
    expect(gemmaAvail.requiresUserGesture).toBe(true);

    const mockBrowser = new BrowserAiFilterProvider(() => ({
      engineName: "Mock Chrome",
      availability: async () => "available",
      create: async () => ({ prompt: async () => "" }),
    }));

    const registry = new AiProviderRegistry({
      "browser-builtin": mockBrowser,
      "local-gemma": gemma,
    });
    const allAvail = await registry.checkAllAvailability();
    expect(registry.resolveRecommendedProvider(allAvail)).toBe(
      "browser-builtin",
    );

    const noBrowserRegistry = new AiProviderRegistry({
      "browser-builtin": new BrowserAiFilterProvider(() => null),
      "local-gemma": gemma,
    });
    const noBrowserAvail = await noBrowserRegistry.checkAllAvailability();
    expect(noBrowserRegistry.resolveRecommendedProvider(noBrowserAvail)).toBe(
      "gemini",
    );
  });

  test("AiProviderRegistry.checkAllAvailability が単一プロバイダ例外を隔離し、abort/NotAllowedError・JSON揺れを安全に処理する", async () => {
    // 1. JSON 大文字 status や revised_text スネークケースを許容する
    expect(
      parseFilterDecisionJson(
        '{"status":"REVISE","reason":"柔らかく表現","revised_text":"修正済み文"}',
        "原文",
      ),
    ).toEqual({
      status: "revise",
      reason: "柔らかく表現",
      revisedText: "修正済み文",
    });

    // 2. checkAllAvailability で1プロバイダが reject しても他プロバイダの状態は維持される
    const registry = new AiProviderRegistry({
      "browser-builtin": {
        id: "browser-builtin",
        label: "broken",
        description: "broken",
        async checkAvailability() {
          throw new Error("Chrome API crashed");
        },
        async evaluate() {
          return { status: "pass", reason: "ok" };
        },
      },
    });
    const allAvail = await registry.checkAllAvailability();
    expect(allAvail["browser-builtin"].status).toBe("unavailable");
    expect(allAvail["browser-builtin"].reason).toContain("Chrome API crashed");
    expect(allAvail.gemini.status).toBe("available");

    // 3. BrowserAiFilterProvider で NotAllowedError 時にはフォールバック再試行しない
    let createCallCount = 0;
    const gestureRequiredProvider = new BrowserAiFilterProvider(() => ({
      engineName: "Mock Gesture",
      async availability() {
        return "downloadable";
      },
      async create() {
        createCallCount += 1;
        throw new DOMException("User gesture required", "NotAllowedError");
      },
    }));
    await expect(gestureRequiredProvider.prepare()).rejects.toThrow(
      "User gesture required",
    );
    expect(createCallCount).toBe(1);

    // 4. 事前 abort 済み signal なら通信・セッション作成前に AbortError で即中断する
    const abortedController = new AbortController();
    abortedController.abort();
    const gemini = new GeminiFilterProvider();
    await expect(
      gemini.evaluate({
        apiKey: "dummy-key",
        text: "hello",
        fileCount: 0,
        signal: abortedController.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
