/** OAuth / MiAuth リダイレクト待機中の sessionStorage セッション情報を安全に保存・消費するヘルパー */

/** sessionStorage で共有する MiAuth 一時保存キー */
export const PENDING_MIAUTH_KEY = "poto:miauth:pending";

/** sessionStorage で共有する Mastodon OAuth 一時保存キー */
export const PENDING_MASTODON_OAUTH_KEY = "poto:mastodon:oauth:pending";

/** sessionStorage に一時保存する Misskey MiAuth 待機情報 */
export interface PendingMiAuthSession {
  /** MiAuth 用に生成した一意セッションID */
  sessionId: string;
  /** 連携先のターゲットID */
  targetId: string;
  /** 正規化済み Misskey オリジンURL */
  endpoint: string;
  /** 復帰先画面 */
  returnTo: "onboarding" | "settings" | "compose";
}

/** sessionStorage に一時保存する Mastodon OAuth 2.0 PKCE 待機情報 */
export interface PendingMastodonOAuthSession {
  /** CSRF 防止用 state 文字列 */
  state: string;
  /** PKCE code_verifier */
  codeVerifier: string;
  /** 動的登録された OAuth client_id */
  clientId: string;
  /** 動的登録された OAuth client_secret（返却時のみ） */
  clientSecret?: string;
  /** 連携先のターゲットID */
  targetId: string;
  /** 正規化済み Mastodon オリジンURL */
  endpoint: string;
  /** 認可登録時に使用した redirect_uri */
  redirectUri: string;
  /** 復帰先画面 */
  returnTo: "onboarding" | "settings" | "compose";
}

/**
 * 認可フロー用のランダムセッション UUID を生成する。
 */
export function createAuthSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * 認可待機セッションを `sessionStorage` へ保存する。
 * 書き込み不可環境では明確なエラーを送出する。
 * @param key ストレージキー
 * @param payload 保存する待機セッション情報
 * @param serviceLabel エラーメッセージ用の認可方式名（例: `"MiAuth"`）
 */
export function savePendingAuthSession<T>(
  key: string,
  payload: T,
  serviceLabel: string,
): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    throw new Error(
      `ブラウザのセッションストレージに書き込めないため ${serviceLabel} を開始できません。`,
    );
  }
}

/**
 * 認可待機セッションを `sessionStorage` から読み出して即座に削除する（ワンタイム消費）。
 * @param key ストレージキー
 */
export function consumePendingAuthSession<T>(
  key: string,
): { status: "ok"; data: T } | { status: "missing" } | { status: "invalid" } {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
  } catch {
    return { status: "missing" };
  }

  if (!raw) {
    return { status: "missing" };
  }

  try {
    return { status: "ok", data: JSON.parse(raw) as T };
  } catch {
    return { status: "invalid" };
  }
}
