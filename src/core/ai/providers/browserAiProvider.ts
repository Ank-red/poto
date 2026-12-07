import type { FilterDecision } from "../../types";
import {
  buildFilterSystemPrompt,
  buildFilterUserPrompt,
  FILTER_RESPONSE_JSON_SCHEMA,
  parseFilterDecisionJson,
} from "../promptBuilder";
import type {
  AiEvaluateRequest,
  AiFilterProvider,
  AiPrepareProgress,
  AiProviderAvailability,
} from "../types";

/** ブラウザ組み込み AI のダウンロード進捗イベント（Chrome Prompt API 準拠） */
export interface BrowserAiDownloadProgressEvent {
  loaded?: number;
  total?: number;
}

/** ブラウザ組み込み AI のダウンロード監視オブジェクト */
export interface BrowserAiMonitor {
  addEventListener(
    type: "downloadprogress",
    listener: (event: BrowserAiDownloadProgressEvent) => void,
  ): void;
}

/** ブラウザ組み込み AI のセッションインスタンス抽象 */
export interface BrowserAiSession {
  prompt(
    input: string,
    options?: {
      responseConstraint?: unknown;
      signal?: AbortSignal;
    },
  ): Promise<string>;
  destroy?(): void;
}

/** ブラウザ組み込み AI API (`LanguageModel` 等) の統一ラッパー */
export interface BrowserLanguageModelHandle {
  /** 検出されたブラウザ API 名称（表示・デバッグ用） */
  readonly engineName: string;
  /** モデル利用可否を確認する */
  availability(options?: Record<string, unknown>): Promise<string>;
  /** 推論セッションを作成する（初回はモデルダウンロードを伴う場合あり） */
  create(options?: {
    initialPrompts?: Array<{
      role: "system" | "user" | "assistant";
      content: string;
    }>;
    temperature?: number;
    topK?: number;
    expectedInputs?: Array<{ type: string; languages?: string[] }>;
    expectedOutputs?: Array<{ type: string; languages?: string[] }>;
    monitor?: (monitor: BrowserAiMonitor) => void;
    signal?: AbortSignal;
  }): Promise<BrowserAiSession>;
}

/** 将来 Firefox 等の互換ブラウザ AI API を追加検出するためのディテクタ型 */
export type BrowserLanguageModelDetector = (
  targetGlobal: Record<string, unknown>,
) => BrowserLanguageModelHandle | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLanguageModelNamespace(candidate: unknown): candidate is {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create: BrowserLanguageModelHandle["create"];
} {
  if (!isRecord(candidate)) {
    return false;
  }
  return (
    typeof candidate.create === "function" &&
    (typeof candidate.availability === "function" ||
      typeof candidate.capabilities === "function")
  );
}

/** 現行 Chrome Prompt API (`globalThis.LanguageModel`) ディテクタ */
const chromePromptApiDetector: BrowserLanguageModelDetector = (
  targetGlobal,
) => {
  const api = targetGlobal.LanguageModel;
  if (!isLanguageModelNamespace(api)) {
    return null;
  }

  return {
    engineName: "Chrome Prompt API (LanguageModel)",
    async availability(options) {
      if (typeof api.availability === "function") {
        return api.availability(options);
      }
      if (typeof api.capabilities === "function") {
        const caps = await api.capabilities();
        return caps?.available ?? "unavailable";
      }
      return "unavailable";
    },
    create(options) {
      return api.create(options);
    },
  };
};

/**
 * ブラウザ組み込み AI ディテクタ一覧。
 * 将来 Firefox 等の互換 API が標準化・実装された際はここへディテクタを1件追加するだけで対応できる。
 */
export const BROWSER_AI_DETECTORS: readonly BrowserLanguageModelDetector[] = [
  chromePromptApiDetector,
];

/**
 * 実行環境のグローバルオブジェクトから利用可能なブラウザ組み込み LanguageModel API を機能検出する。
 * @param targetGlobal 検出対象のグローバルオブジェクト（テスト時モック差し替え用）
 * @param detectors 使用するディテクタ一覧（省略時は標準ディテクタ）
 */
export function detectBrowserLanguageModel(
  targetGlobal: unknown = globalThis,
  detectors: readonly BrowserLanguageModelDetector[] = BROWSER_AI_DETECTORS,
): BrowserLanguageModelHandle | null {
  if (!isRecord(targetGlobal)) {
    return null;
  }

  for (const detect of detectors) {
    const handle = detect(targetGlobal);
    if (handle) {
      return handle;
    }
  }

  return null;
}

/** ブラウザ API ごとの可用性文字列を共通ステータスへ正規化する */
export function normalizeBrowserAvailability(
  rawStatus: string,
): "available" | "downloadable" | "downloading" | "unavailable" {
  const normalized = rawStatus.trim().toLowerCase();
  if (normalized === "available" || normalized === "readily") {
    return "available";
  }
  if (normalized === "downloadable" || normalized === "after-download") {
    return "downloadable";
  }
  if (normalized === "downloading") {
    return "downloading";
  }
  return "unavailable";
}

function shouldSkipBrowserOptionFallback(
  error: unknown,
  signal?: AbortSignal,
): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (
    error instanceof DOMException &&
    (error.name === "AbortError" ||
      error.name === "NotAllowedError" ||
      error.name === "QuotaExceededError")
  ) {
    return true;
  }
  if (
    error instanceof Error &&
    (error.name === "AbortError" ||
      error.name === "NotAllowedError" ||
      error.name === "QuotaExceededError")
  ) {
    return true;
  }
  return false;
}

const EXPECTED_LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["ja", "en"] }],
  expectedOutputs: [{ type: "text", languages: ["ja"] }],
};

/**
 * ブラウザ組み込み AI（Chrome Prompt API / 将来の互換 API）を用いて
 * API キー不要・端末内完結で投稿文面をフィルタリングするプロバイダ。
 */
export class BrowserAiFilterProvider implements AiFilterProvider {
  readonly id = "browser-builtin" as const;
  readonly label = "ブラウザ組み込み AI（推奨・無料）";
  readonly description =
    "APIキー不要・通信なしでブラウザ内蔵モデルにより高速判定します（Chrome Prompt API 等対応ブラウザ向け）。";

  private readonly resolveHandle: () => BrowserLanguageModelHandle | null;

  constructor(resolveHandle?: () => BrowserLanguageModelHandle | null) {
    this.resolveHandle = resolveHandle ?? (() => detectBrowserLanguageModel());
  }

  async checkAvailability(): Promise<AiProviderAvailability> {
    const handle = this.resolveHandle();
    if (!handle) {
      return {
        status: "unavailable",
        reason:
          "このブラウザは組み込み AI（Prompt API / LanguageModel）に対応していません。",
      };
    }

    try {
      let rawStatus: string;
      try {
        rawStatus = await handle.availability(EXPECTED_LANGUAGE_OPTIONS);
      } catch {
        // expectedInputs/expectedOutputs 未対応バージョンへフォールバック
        rawStatus = await handle.availability();
      }

      const status = normalizeBrowserAvailability(rawStatus);
      if (status === "available") {
        return {
          status: "available",
          ready: true,
          modelLabel: handle.engineName,
          reason:
            "ブラウザ内蔵モデルが準備済みです。APIキー不要で即利用できます。",
        };
      }
      if (status === "downloadable") {
        return {
          status: "downloadable",
          ready: false,
          requiresUserGesture: true,
          modelLabel: handle.engineName,
          reason:
            "対応ブラウザです。下のボタンからブラウザ内蔵モデルのダウンロードを開始できます。",
        };
      }
      if (status === "downloading") {
        return {
          status: "downloading",
          ready: false,
          modelLabel: handle.engineName,
          reason:
            "ブラウザ内蔵モデルをダウンロード中です。完了までお待ちください。",
        };
      }

      return {
        status: "unavailable",
        modelLabel: handle.engineName,
        reason:
          "この端末またはブラウザ設定では組み込み AI モデルを利用できません（空き容量不足や機能無効化など）。",
      };
    } catch (error: unknown) {
      return {
        status: "unavailable",
        modelLabel: handle.engineName,
        reason:
          error instanceof Error
            ? `ブラウザ組み込み AI の確認に失敗しました: ${error.message}`
            : "ブラウザ組み込み AI の利用可否を確認できませんでした。",
      };
    }
  }

  /**
   * ユーザー操作（User Gesture）から呼び出し、ブラウザ内蔵モデルのダウンロードと初期化を実行する。
   */
  async prepare(
    onProgress?: (progress: AiPrepareProgress) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const handle = this.resolveHandle();
    if (!handle) {
      throw new Error(
        "このブラウザは組み込み AI（LanguageModel）に対応していません。",
      );
    }

    onProgress?.({
      progress: 0,
      statusText: "ブラウザ組み込み AI のモデルダウンロードを準備中…",
    });

    const createWithMonitor = async (
      includeLanguageHints: boolean,
    ): Promise<BrowserAiSession> =>
      handle.create({
        ...(includeLanguageHints ? EXPECTED_LANGUAGE_OPTIONS : {}),
        signal,
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", (event) => {
            const loaded = typeof event.loaded === "number" ? event.loaded : 0;
            const total = typeof event.total === "number" ? event.total : 1;
            const ratio = total > 0 ? loaded / total : loaded;
            const percent = Math.max(
              0,
              Math.min(100, Math.round(ratio <= 1 ? ratio * 100 : ratio)),
            );
            onProgress?.({
              progress: percent,
              loaded,
              total,
              statusText: `ブラウザ内蔵モデルをダウンロード中… (${percent}%)`,
            });
          });
        },
      });

    let session: BrowserAiSession;
    try {
      session = await createWithMonitor(true);
    } catch (error: unknown) {
      if (shouldSkipBrowserOptionFallback(error, signal)) {
        throw error;
      }
      session = await createWithMonitor(false);
    }

    try {
      onProgress?.({
        progress: 100,
        statusText: "ブラウザ組み込み AI の準備が完了しました。",
      });
    } finally {
      session.destroy?.();
    }
  }

  async evaluate(request: AiEvaluateRequest): Promise<FilterDecision> {
    if (request.signal?.aborted) {
      throw new DOMException(
        "ブラウザ組み込み AI の判定がキャンセルされました。",
        "AbortError",
      );
    }

    const handle = this.resolveHandle();
    if (!handle) {
      throw new Error(
        "このブラウザは組み込み AI に対応していません。設定画面で別の AI プロバイダを選択してください。",
      );
    }

    const systemPrompt = buildFilterSystemPrompt({
      strictness: request.strictness,
      customPrompt: request.customPrompt,
    });
    const userPrompt = buildFilterUserPrompt(request.text, request.fileCount);

    let session: BrowserAiSession;
    try {
      session = await handle.create({
        initialPrompts: [{ role: "system", content: systemPrompt }],
        temperature: 0.2,
        ...EXPECTED_LANGUAGE_OPTIONS,
        signal: request.signal,
      });
    } catch (error: unknown) {
      if (shouldSkipBrowserOptionFallback(error, request.signal)) {
        throw error;
      }
      session = await handle.create({
        initialPrompts: [{ role: "system", content: systemPrompt }],
        temperature: 0.2,
        signal: request.signal,
      });
    }

    try {
      if (request.signal?.aborted) {
        throw new DOMException(
          "ブラウザ組み込み AI の判定がキャンセルされました。",
          "AbortError",
        );
      }

      let rawOutput: string;
      try {
        rawOutput = await session.prompt(userPrompt, {
          responseConstraint: FILTER_RESPONSE_JSON_SCHEMA,
          signal: request.signal,
        });
      } catch (error: unknown) {
        if (shouldSkipBrowserOptionFallback(error, request.signal)) {
          throw error;
        }
        // responseConstraint 未対応の旧ビルド向けフォールバック
        rawOutput = await session.prompt(userPrompt, {
          signal: request.signal,
        });
      }

      if (!rawOutput || !rawOutput.trim()) {
        throw new Error(
          "ブラウザ組み込み AI から空のレスポンスが返却されました。",
        );
      }

      return parseFilterDecisionJson(rawOutput, request.text);
    } finally {
      session.destroy?.();
    }
  }
}

/** アプリ全体で共有するブラウザ組み込み AI プロバイダインスタンス */
export const browserAiFilterProvider = new BrowserAiFilterProvider();
