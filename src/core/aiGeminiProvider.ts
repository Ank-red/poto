/** `@google/genai` SDK (`gemini-4-helium`) を用いるクラウド AI フィルタプロバイダ実装 */
import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
  Type,
} from "@google/genai";
import type { SafetySetting, Schema } from "@google/genai";
/** `@google/genai` SDK (`gemini-4-helium`) を用いるクラウド AI フィルタプロバイダ実装 */
import {
  buildFilterSystemPrompt,
  buildFilterUserPrompt,
  isFilterAbortError,
  parseFilterDecisionJson,
} from "./aiPromptBuilder.ts";
import type {
  AiEvaluateRequest,
  AiFilterProvider,
  AiProviderAvailability,
} from "./aiTypes.ts";
import type { AiThinkingLevel, FilterDecision } from "./types.ts";

/** フィルタリングに使用する固定 Gemini AI モデル名 */
const GEMINI_FILTER_MODEL = "gemini-4-helium";

/** Google AI Studio API キー発行ページURL */
export const GOOGLE_AI_STUDIO_API_KEY_URL =
  "https://aistudio.google.com/apikey";

/** 過剰な安全ブロックによる誤判定・空レスポンスを防ぐため、 主要 4 カテゴリへ明示的に `BLOCK_NONE` を指定する安全設定。 */
export const GEMINI_SAFETY_SETTINGS: SafetySetting[] = [
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
];

const filterResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    status: {
      type: Type.STRING,
      enum: ["pass", "revise", "drop"],
      description: "判定結果: pass / revise / drop のいずれか",
    },
    reason: {
      type: Type.STRING,
      description:
        "pass のときは書き手が言いたいことの要点を1〜2文でフラットにまとめる（許可・評価の言い回しは書かない）。revise / drop のときは攻撃・晒しに当たる部分を1文で示す",
    },
    revisedText: {
      type: Type.STRING,
      nullable: true,
      description:
        "status が revise のときの改善案。元の文体・口調・一人称・熱量を変えず、攻撃的な部分だけを丸める。pass や drop のときは null。",
    },
  },
  required: ["status", "reason"],
};

const GEMINI_API_KEY_PATTERN = /AIza[0-9A-Za-z_-]{10,}/g;
const QUERY_KEY_PARAM_PATTERN = /([?&](?:api_?)?key=)[^&\s"'<>]+/gi;
const HEADER_KEY_PATTERN = /(x-goog-api-key\s*[:=]\s*)[^\s"',;}\]]+/gi;
const BEARER_TOKEN_PATTERN = /(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi;

/**
 * Gemini API エラーメッセージから API キー（`AIza...` / `key=...` / ヘッダ値等）をマスクし、
 * 画面表示やログへの秘密情報漏えいを防止する。
 *
 * @param message 元のエラーメッセージ
 */
export function sanitizeGeminiErrorMessage(message: string): string {
  return message
    .replace(GEMINI_API_KEY_PATTERN, "[REDACTED_API_KEY]")
    .replace(QUERY_KEY_PARAM_PATTERN, "$1[REDACTED]")
    .replace(HEADER_KEY_PATTERN, "$1[REDACTED]")
    .replace(BEARER_TOKEN_PATTERN, "$1[REDACTED]");
}

function toSanitizedGeminiError(error: unknown, fallback: string): Error {
  if (error instanceof Error) {
    const sanitized = sanitizeGeminiErrorMessage(error.message);
    const wrapped = new Error(sanitized || fallback);
    wrapped.name = error.name;
    return wrapped;
  }
  return new Error(fallback);
}

function resolveSdkThinkingLevel(level?: AiThinkingLevel): ThinkingLevel {
  if (level === "high") {
    return ThinkingLevel.HIGH;
  }
  if (level === "medium") {
    return ThinkingLevel.MEDIUM;
  }
  return ThinkingLevel.LOW;
}

/**
 * `promptFeedback.blockReason` や `candidates[0].finishReason` を検査し、
 * ブロックや異常終了時にユーザーへ分かりやすいエラーメッセージを返す。
 */
export function describeGeminiResponseIssue(response: {
  text?: string;
  promptFeedback?: { blockReason?: string; blockReasonMessage?: string };
  candidates?: Array<{ finishReason?: string; finishMessage?: string }>;
}): string | null {
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason && blockReason !== "BLOCK_REASON_UNSPECIFIED") {
    const detail = response.promptFeedback?.blockReasonMessage
      ? ` (${response.promptFeedback.blockReasonMessage})`
      : "";
    return `Gemini API の安全ポリシーによりプロンプトがブロックされました [${blockReason}]${detail}。文面を見直すか、フィルタなしで投稿できます。`;
  }

  const firstCandidate = response.candidates?.[0];
  const finishReason = firstCandidate?.finishReason;
  const rawText = response.text?.trim();

  if (
    !rawText &&
    finishReason &&
    finishReason !== "STOP" &&
    finishReason !== "FINISH_REASON_UNSPECIFIED"
  ) {
    const detail = firstCandidate?.finishMessage
      ? ` (${firstCandidate.finishMessage})`
      : "";
    return `Gemini API の出力が途中で停止しました [${finishReason}]${detail}。`;
  }

  if (!rawText) {
    return "AIフィルタから空のレスポンスが返却されました。";
  }

  return null;
}

/**
 * `@google/genai` SDK (`gemini-4-helium`) を用いるクラウド AI フィルタプロバイダ。 主要4カテゴリの
 * `BLOCK_NONE` 指定・`temperature: 0.2`・原則 `pass` ベースライン＋few-shot 例で
 * 過剰なネガティブ判定を抑止する。
 */
export class GeminiFilterProvider implements AiFilterProvider {
  readonly id = "gemini" as const;
  readonly label = "Gemini API（クラウド・高精度）";
  readonly description =
    "Google AI Studio の APIキーを使い gemini-4-helium で高精度に文面判定します。全ブラウザ対応。";

  async checkAvailability(): Promise<AiProviderAvailability> {
    return {
      status: "available",
      requiresApiKey: true,
      ready: true,
      modelLabel: GEMINI_FILTER_MODEL,
      reason: "Google AI Studio の APIキーを入力するとすぐ利用できます。",
    };
  }

  async evaluate(request: AiEvaluateRequest): Promise<FilterDecision> {
    if (request.signal?.aborted) {
      throw new DOMException(
        "AIフィルタ判定がキャンセルされました。",
        "AbortError",
      );
    }

    const apiKey = request.apiKey?.trim() ?? "";
    if (!apiKey) {
      throw new Error(
        "Gemini APIキーが設定されていません。設定画面から入力してください。",
      );
    }

    const systemInstruction = buildFilterSystemPrompt({
      strictness: request.strictness,
      customPrompt: request.customPrompt,
    });
    const userContent = buildFilterUserPrompt(request.text, request.fileCount);

    const ai = new GoogleGenAI({ apiKey });

    // Gemini 4 Helium は既定で high 思考になるため、投稿前フィルタでは低遅延な low を既定にする
    let response: Awaited<ReturnType<typeof ai.models.generateContent>>;
    try {
      response = await ai.models.generateContent({
        model: GEMINI_FILTER_MODEL,
        contents: userContent,
        config: {
          systemInstruction,
          temperature: 0.2,
          safetySettings: GEMINI_SAFETY_SETTINGS,
          responseMimeType: "application/json",
          responseSchema: filterResponseSchema,
          thinkingConfig: {
            thinkingLevel: resolveSdkThinkingLevel(request.thinkingLevel),
          },
          abortSignal: request.signal,
        },
      });
    } catch (error: unknown) {
      if (isFilterAbortError(error)) {
        throw error;
      }
      throw toSanitizedGeminiError(
        error,
        "Gemini API での文面判定中にエラーが発生しました。",
      );
    }

    const issue = describeGeminiResponseIssue(response);
    if (issue) {
      throw new Error(sanitizeGeminiErrorMessage(issue));
    }

    const rawText = response.text?.trim() ?? "";
    return parseFilterDecisionJson(rawText, request.text);
  }

  /**
   * 入力された Gemini APIキーで `gemini-4-helium` モデル情報を取得し、 トークン消費なしでキーの有効性と疎通を簡易確認する。
   *
   * @param apiKey 検証する Gemini APIキー（前後空白は自動トリム）
   */
  async verifyApiKey(
    apiKey: string,
  ): Promise<{ model: string; displayName?: string }> {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      throw new Error("先に Gemini APIキーを入力してください。");
    }

    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    try {
      const info = await ai.models.get({ model: GEMINI_FILTER_MODEL });
      return {
        model: info.name || GEMINI_FILTER_MODEL,
        displayName: info.displayName,
      };
    } catch (error: unknown) {
      throw toSanitizedGeminiError(
        error,
        "Gemini APIキーの接続確認に失敗しました。",
      );
    }
  }
}

/** アプリ全体で共有する Gemini プロバイダインスタンス */
export const geminiFilterProvider = new GeminiFilterProvider();
