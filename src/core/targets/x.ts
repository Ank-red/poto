import { validateImageDimensions } from "../media/types";
import type {
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
  XAuthMode,
  XOAuthSessionStatus,
} from "../types";
import { normalizeSecureRemoteEndpoint, sanitizeExternalHttpUrl } from "../url";

/** X（t.co）における URL 1件あたりの固定換算文字数 */
export const X_URL_WEIGHTED_LENGTH = 23;

/** X ターゲットの既定添付ファイル上限 */
export const X_DEFAULT_MAX_FILES = 4;

/** Worker `/api/x/*` 状態変更 POST リクエストへ必須付与する CSRF 防御ヘッダ */
export const POTO_REQUEST_HEADER_NAME = "X-Poto-Request";
export const POTO_REQUEST_HEADER_VALUE = "1";

const X_URL_PATTERN = /https?:\/\/[^\s\u3000<>"{}|\\^`[\]]+/gi;
const TRAILING_PUNCTUATION_PATTERN = /[.,!?;:)'"\]}、。！？）」』】]+$/;

function isSingleWeightCodePoint(code: number): boolean {
  return (
    (code >= 0x0000 && code <= 0x10ff) ||
    (code >= 0x2000 && code <= 0x200d) ||
    (code >= 0x2010 && code <= 0x201f) ||
    (code >= 0x2032 && code <= 0x2037)
  );
}

function countNonUrlSegmentWeight(segment: string): number {
  let weight = 0;
  for (const char of segment) {
    const code = char.codePointAt(0) ?? 0;
    weight += isSingleWeightCodePoint(code) ? 1 : 2;
  }
  return weight;
}

/**
 * X（旧Twitter）の加重文字数仕様（CJK・全角・絵文字は 2 ウェイト、URL は長さに関わらず 23 文字換算）で
 * 投稿本文の換算文字数を計算する。
 * @param text 計測対象の投稿本文
 */
export function countXWeightedLength(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  let total = 0;
  let lastIndex = 0;
  X_URL_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null = X_URL_PATTERN.exec(text);
  while (match !== null) {
    const rawUrl = match[0];
    const start = match.index;
    const trimmedUrl = rawUrl.replace(TRAILING_PUNCTUATION_PATTERN, "");
    const trailing = rawUrl.slice(trimmedUrl.length);

    if (start > lastIndex) {
      total += countNonUrlSegmentWeight(text.slice(lastIndex, start));
    }

    // プロトコルのみ（例: "https://"）などホスト部が無い文字列は通常テキストとして数える
    if (/^https?:\/\/[^/.\s]+\.[^/\s]+/i.test(trimmedUrl)) {
      total += X_URL_WEIGHTED_LENGTH;
      if (trailing.length > 0) {
        total += countNonUrlSegmentWeight(trailing);
      }
    } else {
      total += countNonUrlSegmentWeight(rawUrl);
    }

    lastIndex = start + rawUrl.length;
    match = X_URL_PATTERN.exec(text);
  }

  if (lastIndex < text.length) {
    total += countNonUrlSegmentWeight(text.slice(lastIndex));
  }

  return total;
}

/**
 * X 中継プロキシ（Cloudflare Workers `/api/x/post` または任意の外部中継URL）の
 * JSON レスポンス形式。
 *
 * リクエスト仕様:
 * - Method: `POST`
 * - Header: 外部中継URL時は任意で `Authorization: Bearer <target.token>`
 * - Body: `multipart/form-data`
 *   - `text`: 投稿本文 (`string`)
 *   - `files`: 添付ファイル (`File`、複数回 append)
 */
interface XRelayResponse {
  id?: string;
  url?: string;
  error?: string;
  message?: string;
}

function isAvifFile(file: File): boolean {
  return (
    file.type.toLowerCase() === "image/avif" ||
    file.name.toLowerCase().endsWith(".avif")
  );
}

/**
 * X API v2 (`/2/media/upload`) は AVIF 形式に非対応のため、X OAuth 自動投稿時のみ
 * 原本 File とは別コピーを WebP/JPEG へ変換する。
 * ※Misskey 側の原本 AVIF パススルーには一切影響しない。
 */
async function convertAvifForXApi(file: File): Promise<File> {
  if (
    !isAvifFile(file) ||
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      validateImageDimensions(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) {
        return file;
      }
      context.drawImage(bitmap, 0, 0);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((result) => resolve(result), "image/jpeg", 0.92);
      });

      if (!blob) {
        return file;
      }

      const convertedName = file.name.replace(/\.avif$/i, "") + ".jpg";
      return new File([blob], convertedName, {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

/**
 * X（旧Twitter）向け投稿アダプタサービスクラス。
 * 以下の3方式に対応する：
 * 1. `intent`: 無料・設定不要の Web Intent（公式投稿画面へ本文を引き渡す）
 * 2. `oauth`: Cloudflare Workers 同居の OAuth 2.0 PKCE エンドポイント（`/api/x/*`）経由の自動投稿
 * 3. `relay`: 設定画面で指定した任意の外部中継プロキシURL経由の自動投稿
 */
export class XTargetService implements TargetAdapter {
  readonly type = "x" as const;

  /**
   * ターゲット設定から実際に使用する X 連携方式を判定する。
   * @param target X ターゲット設定
   */
  resolveMode(target: PostTarget): XAuthMode {
    if (
      target.xMode === "intent" ||
      target.xMode === "oauth" ||
      target.xMode === "relay"
    ) {
      return target.xMode;
    }
    return target.endpoint?.trim() ? "relay" : "intent";
  }

  /**
   * 同一オリジンの Cloudflare Worker (`/api/x/session`) から X OAuth 2.0 連携状態を取得する。
   * ローカル開発サーバー等で Worker が動いていない場合は安全に未設定扱いへフォールバックする。
   */
  async fetchOAuthSession(): Promise<XOAuthSessionStatus> {
    try {
      const response = await fetch("/api/x/session", {
        method: "GET",
        credentials: "same-origin",
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("application/json")) {
        return { configured: false, connected: false };
      }

      const data = (await response.json()) as Partial<XOAuthSessionStatus>;
      return {
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        username: typeof data.username === "string" ? data.username : undefined,
        name: typeof data.name === "string" ? data.name : undefined,
        targetId: typeof data.targetId === "string" ? data.targetId : undefined,
      };
    } catch {
      return { configured: false, connected: false };
    }
  }

  /**
   * Cloudflare Worker 上の X OAuth 2.0 PKCE 認可開始URLを構築する。
   * @param targetId 連携対象のターゲットID
   * @param returnTo 認証後に復帰する画面種別
   */
  buildOAuthStartUrl(
    targetId: string,
    returnTo: "onboarding" | "settings" | "compose",
  ): string {
    const params = new URLSearchParams({
      targetId,
      returnTo,
    });
    return `/api/x/auth?${params.toString()}`;
  }

  /**
   * Cloudflare Worker 上の X OAuth セッションCookieを破棄してログアウトする。
   */
  async logoutOAuth(): Promise<void> {
    await fetch("/api/x/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
      },
    });
  }

  /**
   * 指定された X 連携方式に応じて投稿を実行する。
   * @param target 投稿先の X 設定
   * @param payload 投稿本文と添付ファイル一覧
   */
  async post(
    target: PostTarget,
    payload: PostPayload,
  ): Promise<TargetPostResult> {
    const baseResult = {
      targetId: target.id,
      targetName: target.name,
      targetType: target.type,
    };

    const weightedLength = countXWeightedLength(payload.text);
    if (weightedLength > target.maxTextLength) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error: `文字数上限（${target.maxTextLength}文字・日本語は約${Math.floor(target.maxTextLength / 2)}文字）を超えています（現在 X換算 ${weightedLength}文字）。`,
      };
    }

    if (payload.text.trim().length === 0 && payload.files.length === 0) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error: "投稿する本文または添付ファイルがありません。",
      };
    }

    const mode = this.resolveMode(target);
    if (mode === "intent") {
      return this.postViaWebIntent(baseResult, payload);
    }
    if (mode === "oauth") {
      return this.postViaWorkerOAuth(baseResult, target, payload);
    }
    return this.postViaExternalRelay(baseResult, target, payload);
  }

  private postViaWebIntent(
    baseResult: Pick<
      TargetPostResult,
      "targetId" | "targetName" | "targetType"
    >,
    payload: PostPayload,
  ): TargetPostResult {
    const intentUrl = new URL("https://x.com/intent/tweet");
    if (payload.text.trim().length > 0) {
      intentUrl.searchParams.set("text", payload.text);
    }

    const urlString = sanitizeExternalHttpUrl(intentUrl.toString());
    const opened =
      urlString && typeof window !== "undefined"
        ? window.open(urlString, "_blank", "noopener,noreferrer")
        : null;

    const attachmentNote =
      payload.files.length > 0
        ? `Web Intent 仕様上、添付ファイル（${payload.files.length}件）は自動送信されないため X 側画面で手動添付してください。`
        : undefined;

    if (!opened) {
      return {
        ...baseResult,
        ok: true,
        postUrl: urlString,
        uploadedFileCount: 0,
        note:
          attachmentNote ??
          "ポップアップがブロックされた場合は、右の「投稿を開く」リンクから X の投稿画面を開いてください。",
      };
    }

    return {
      ...baseResult,
      ok: true,
      postUrl: urlString,
      uploadedFileCount: 0,
      note:
        attachmentNote ??
        "X の投稿画面を開きました（無料 Web Intent モード）。",
    };
  }

  private async postViaWorkerOAuth(
    baseResult: Pick<
      TargetPostResult,
      "targetId" | "targetName" | "targetType"
    >,
    target: PostTarget,
    payload: PostPayload,
  ): Promise<TargetPostResult> {
    try {
      const formData = new FormData();
      formData.append("text", payload.text);
      if (target.id.trim().length > 0) {
        formData.append("targetId", target.id.trim());
      }
      const expectedHandle = target.accountHandle?.trim().replace(/^@+/, "");
      if (expectedHandle) {
        formData.append("expectedUsername", expectedHandle);
      }

      let convertedAvifCount = 0;
      for (const file of payload.files) {
        const prepared = await convertAvifForXApi(file);
        if (prepared !== file) {
          convertedAvifCount += 1;
        }
        formData.append("files", prepared, prepared.name);
      }

      const response = await fetch("/api/x/post", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          [POTO_REQUEST_HEADER_NAME]: POTO_REQUEST_HEADER_VALUE,
        },
        body: formData,
      });

      const data = await this.parseRelayResponse(response);
      if (!response.ok) {
        const serverMessage = data?.error ?? data?.message;
        return {
          ...baseResult,
          ok: false,
          uploadedFileCount: 0,
          error:
            serverMessage ||
            `X OAuth 自動投稿エンドポイントがエラーを返しました (HTTP ${response.status})`,
        };
      }

      return {
        ...baseResult,
        ok: true,
        postId: typeof data?.id === "string" ? data.id : undefined,
        postUrl: sanitizeExternalHttpUrl(data?.url),
        uploadedFileCount: payload.files.length,
        note:
          convertedAvifCount > 0
            ? `X API の形式制約に合わせて、AVIF ${convertedAvifCount}件のみ X 宛てに JPEG 変換して送信しました（Misskey には AVIF のまま送信されます）。`
            : undefined,
      };
    } catch (error: unknown) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error:
          error instanceof Error
            ? error.message
            : "X OAuth 自動投稿中に不明なエラーが発生しました。",
      };
    }
  }

  private async postViaExternalRelay(
    baseResult: Pick<
      TargetPostResult,
      "targetId" | "targetName" | "targetType"
    >,
    target: PostTarget,
    payload: PostPayload,
  ): Promise<TargetPostResult> {
    try {
      const endpointUrl = this.normalizeRelayEndpoint(target.endpoint ?? "");

      // 外部中継プロキシへは原本 File / Blob を無変換のまま渡す
      const formData = new FormData();
      formData.append("text", payload.text);
      for (const file of payload.files) {
        formData.append("files", file, file.name);
      }

      const headers = new Headers();
      const token = target.token?.trim();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }

      const response = await fetch(endpointUrl, {
        method: "POST",
        headers,
        body: formData,
      });

      const data = await this.parseRelayResponse(response);

      if (!response.ok) {
        const serverMessage = data?.error ?? data?.message;
        const detail = serverMessage
          ? `X 中継エンドポイントがエラーを返しました (HTTP ${response.status}: ${serverMessage})`
          : `X 中継エンドポイントがエラーを返しました (HTTP ${response.status})`;

        return {
          ...baseResult,
          ok: false,
          uploadedFileCount: 0,
          error: detail,
        };
      }

      return {
        ...baseResult,
        ok: true,
        postId: typeof data?.id === "string" ? data.id : undefined,
        postUrl: sanitizeExternalHttpUrl(data?.url),
        uploadedFileCount: payload.files.length,
      };
    } catch (error: unknown) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error:
          error instanceof Error
            ? error.message
            : "X への投稿中に不明なエラーが発生しました。",
      };
    }
  }

  private normalizeRelayEndpoint(endpoint: string): string {
    const trimmed = endpoint.trim();
    if (!trimmed) {
      throw new Error(
        "X 投稿用の中継エンドポイントURLが未設定です。設定画面から中継URLを指定するか、無料の Web Intent モードへ切り替えてください。",
      );
    }

    return normalizeSecureRemoteEndpoint(trimmed, "X 中継エンドポイントURL");
  }

  private async parseRelayResponse(
    response: Response,
  ): Promise<XRelayResponse | null> {
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return null;
    }

    try {
      return (await response.json()) as XRelayResponse;
    } catch {
      return null;
    }
  }
}

/** アプリ全体で共有する `XTargetService` インスタンス */
export const xTargetService = new XTargetService();
