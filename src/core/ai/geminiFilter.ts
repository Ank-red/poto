import type { FilterDecision, FilterRequest } from "../types";
import {
  DEFAULT_FILTER_SYSTEM_PROMPT,
  isFilterAbortError,
  parseFilterDecisionJson,
} from "./promptBuilder";
import {
  GEMINI_FILTER_MODEL,
  geminiFilterProvider,
} from "./providers/geminiProvider";

export {
  DEFAULT_FILTER_SYSTEM_PROMPT,
  GEMINI_FILTER_MODEL,
  isFilterAbortError,
};

/**
 * 後方互換用の Gemini フィルタサービスクラス。
 * 実体は `GeminiFilterProvider`（主要4カテゴリ `BLOCK_NONE`・`temperature: 0.2`・原則 `pass` プロンプト）へ委譲する。
 */
export class GeminiFilterService {
  /**
   * 入力テキストと添付件数を評価し、構造化された判定結果を返す。
   * @param request APIキー・本文・添付件数・カスタム方針・厳格度
   */
  async evaluate(request: FilterRequest): Promise<FilterDecision> {
    return geminiFilterProvider.evaluate({
      apiKey: request.apiKey,
      text: request.text,
      fileCount: request.fileCount,
      customPrompt: request.customPrompt,
      strictness: request.strictness,
      thinkingLevel: request.thinkingLevel,
      signal: request.signal,
    });
  }

  /**
   * 入力された Gemini APIキーで `gemini-4-hydrogen` モデル情報を取得し、
   * トークン消費なしでキーの有効性と疎通を簡易確認する。
   * @param apiKey 検証する Gemini APIキー
   */
  async verifyApiKey(
    apiKey: string,
  ): Promise<{ model: string; displayName?: string }> {
    return geminiFilterProvider.verifyApiKey(apiKey);
  }

  /**
   * モデルの構造化 JSON 文字列を検証・正規化して `FilterDecision` を返す。
   * @param rawJson モデル出力のJSON文字列
   * @param originalText `revise` 時に修正案が空だった場合のフォールバック原文
   */
  parseDecision(rawJson: string, originalText: string): FilterDecision {
    return parseFilterDecisionJson(rawJson, originalText);
  }
}

/** アプリ全体で共有する `GeminiFilterService` インスタンス */
export const geminiFilterService = new GeminiFilterService();
