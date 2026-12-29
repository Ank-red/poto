/** SNS ターゲットアダプタ共通の HTTP JSON 安全読込・エラー整形・投稿入力検証ヘルパー */
import type { PostPayload, PostTarget, TargetPostResult } from "./types.ts";

/**
 * Response ボディを安全に JSON として読み込む。JSON 以外の応答時は `null` を返す。
 *
 * @param response Fetch レスポンス
 */
export async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * HTTP ステータスとエラー詳細文字列からユーザー向けのエラーメッセージを整形する。
 *
 * @param detail API 応答から抽出した詳細メッセージ
 * @param status HTTP ステータスコード
 * @param fallback 基本エラーメッセージ
 */
export function extractTargetErrorMessage(
  detail: string | undefined,
  status: number,
  fallback: string,
): string {
  if (detail) {
    return `${fallback} (HTTP ${status}: ${detail})`;
  }
  return `${fallback} (HTTP ${status})`;
}

/**
 * 投稿先ターゲットとペイロードの共通前提条件（文字数上限・空投稿）を検証する。
 *
 * @param target 投稿先設定
 * @param payload 投稿本文・添付ファイル
 * @returns エラーメッセージ（問題なければ `null`）
 */
export function validateTargetPostPayload(
  target: PostTarget,
  payload: PostPayload,
): string | null {
  if (payload.text.length > target.maxTextLength) {
    return `文字数上限（${target.maxTextLength}文字）を超えています（現在 ${payload.text.length}文字）。`;
  }
  if (payload.text.trim().length === 0 && payload.files.length === 0) {
    return "投稿する本文または添付ファイルがありません。";
  }
  return null;
}

/**
 * 投稿失敗時の `TargetPostResult` を生成する。
 *
 * @param baseResult ターゲット基本識別情報
 * @param errorMessage エラーメッセージ
 */
export function createTargetFailureResult(
  baseResult: Pick<TargetPostResult, "targetId" | "targetName" | "targetType">,
  errorMessage: string,
): TargetPostResult {
  return {
    ...baseResult,
    ok: false,
    uploadedFileCount: 0,
    error: errorMessage,
  };
}
