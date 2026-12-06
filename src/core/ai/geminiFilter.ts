import { GoogleGenAI, ThinkingLevel, Type, type Schema } from "@google/genai";
import type {
  AiThinkingLevel,
  FilterDecision,
  FilterRequest,
  FilterStatus,
} from "../types";

/** フィルタリングに使用する固定AIモデル名 */
export const GEMINI_FILTER_MODEL = "gemini-4-hydrogen";

/** デフォルトのAI文面フィルタリング方針プロンプト */
export const DEFAULT_FILTER_SYSTEM_PROMPT = [
  "あなたは個人用SNS投稿前フィルタ「poto (Poto Or Tuck Off)」の判定アシスタントです。",
  "ユーザーが公開SNSに投稿しようとしている下書きを読み、以下の3段階で判定してください。",
  "",
  "- pass: 制作進捗・技術メモ・事実共有・穏やかな感想・写真へのキャプションなど、そのまま公開SNSへ投稿して問題ない内容。",
  "- revise: 伝えたい事実はあるが、トゲ・攻撃性・過剰な自虐・誤解を招く表現が混ざる内容。元の文体・一人称・要点を維持した自然な修正案を revisedText に出力する。",
  "- drop: 単なる愚痴・衝動的なネガティブ感情・文脈のない独り言・個人情報露出リスクなど、公開SNSではなく手元の非公開ログへそっとしまっておくべき内容。",
  "",
  "出力ルール:",
  "- reason は日本語の簡潔な1文で判定理由を説明する。",
  "- status が revise の場合のみ revisedText に修正案を入れ、pass / drop の場合は revisedText を null にする。",
].join("\n");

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
      description: "判定理由を日本語の1文で簡潔に記述する",
    },
    revisedText: {
      type: Type.STRING,
      nullable: true,
      description:
        "status が revise のときの修正案（元の文体・一人称を維持）。pass や drop のときは null。",
    },
  },
  required: ["status", "reason"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFilterStatus(value: unknown): value is FilterStatus {
  return value === "pass" || value === "revise" || value === "drop";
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

/** AbortController によるユーザー中断エラーかどうかを判定する */
export function isFilterAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }
  return false;
}

/**
 * `@google/genai` SDK (`gemini-4-hydrogen`) の構造化出力を用いて、
 * SNS投稿前の文面を `pass` / `revise` / `drop` の3段階で判定するサービスクラス。
 */
export class GeminiFilterService {
  /**
   * 入力テキストと添付件数を評価し、構造化された判定結果を返す。
   * @param request APIキー・本文・添付件数・カスタム方針
   * @returns `pass` / `revise` / `drop` の判定結果
   */
  async evaluate(request: FilterRequest): Promise<FilterDecision> {
    const apiKey = request.apiKey.trim();
    if (!apiKey) {
      throw new Error(
        "Gemini APIキーが設定されていません。設定画面から入力してください。",
      );
    }

    const systemInstruction = request.customPrompt?.trim()
      ? `${DEFAULT_FILTER_SYSTEM_PROMPT}\n\n追加のユーザー方針:\n${request.customPrompt.trim()}`
      : DEFAULT_FILTER_SYSTEM_PROMPT;

    const userContent = [
      `添付メディア件数: ${request.fileCount}件`,
      "投稿予定テキスト:",
      "---",
      request.text,
      "---",
    ].join("\n");

    const ai = new GoogleGenAI({ apiKey });

    // Gemini 4 Hydrogen は既定で high 思考になるため、投稿前フィルタでは低遅延な low を既定にする
    const response = await ai.models.generateContent({
      model: GEMINI_FILTER_MODEL,
      contents: userContent,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: filterResponseSchema,
        thinkingConfig: {
          thinkingLevel: resolveSdkThinkingLevel(request.thinkingLevel),
        },
        abortSignal: request.signal,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error("AIフィルタから空のレスポンスが返却されました。");
    }

    return this.parseDecision(rawText, request.text);
  }

  /**
   * 入力された Gemini APIキーで `gemini-4-hydrogen` モデル情報を取得し、
   * トークン消費なしでキーの有効性と疎通を簡易確認する。
   * @param apiKey 検証する Gemini APIキー
   */
  async verifyApiKey(
    apiKey: string,
  ): Promise<{ model: string; displayName?: string }> {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      throw new Error("先に Gemini APIキーを入力してください。");
    }

    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    const info = await ai.models.get({ model: GEMINI_FILTER_MODEL });

    return {
      model: info.name || GEMINI_FILTER_MODEL,
      displayName: info.displayName,
    };
  }

  /**
   * モデルの構造化 JSON 文字列を検証・正規化して `FilterDecision` を返す。
   * @param rawJson モデル出力のJSON文字列
   * @param originalText `revise` 時に修正案が空だった場合のフォールバック原文
   */
  parseDecision(rawJson: string, originalText: string): FilterDecision {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error("AIフィルタのJSONレスポンスを解析できませんでした。");
    }

    if (!isRecord(parsed) || !isFilterStatus(parsed.status)) {
      throw new Error("AIフィルタから不正な判定ステータスが返却されました。");
    }

    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim().length > 0
        ? parsed.reason.trim()
        : "判定理由は取得できませんでした。";

    if (parsed.status === "revise") {
      const candidate =
        typeof parsed.revisedText === "string" &&
        parsed.revisedText.trim().length > 0
          ? parsed.revisedText.trim()
          : originalText;
      return {
        status: "revise",
        reason,
        revisedText: candidate,
      };
    }

    return {
      status: parsed.status,
      reason,
    };
  }
}

/** アプリ全体で共有する `GeminiFilterService` インスタンス */
export const geminiFilterService = new GeminiFilterService();
