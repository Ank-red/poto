import type {
  MastodonAppRegistration,
  MastodonInstanceInfo,
  MastodonTokenResponse,
  MastodonVerifyResult,
  MastodonVisibility,
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
} from "../types";

/** Mastodon OAuth 2.0 で要求するスコープ一覧（アカウント確認・メディア投稿・ステータス投稿） */
export const MASTODON_OAUTH_SCOPES = "read:accounts write:media write:statuses";

/** Mastodon の既定最大文字数 */
export const MASTODON_DEFAULT_MAX_TEXT_LENGTH = 500;

/** Mastodon の既定最大添付ファイル数 */
export const MASTODON_DEFAULT_MAX_FILES = 4;

interface MastodonErrorBody {
  error?: string;
  error_description?: string;
}

interface MastodonInstanceApiResponse extends MastodonErrorBody {
  title?: string;
  version?: string;
  max_toot_chars?: number;
  configuration?: {
    statuses?: {
      max_characters?: number;
      max_media_attachments?: number;
    };
    media_attachments?: {
      supported_mime_types?: unknown;
    };
  };
}

interface MastodonAppApiResponse extends MastodonErrorBody {
  client_id?: string;
  client_secret?: string;
}

interface MastodonTokenApiResponse extends MastodonErrorBody {
  access_token?: string;
  token_type?: string;
  scope?: string;
}

interface MastodonAccountApiResponse extends MastodonErrorBody {
  username?: string;
  acct?: string;
}

interface MastodonMediaApiResponse extends MastodonErrorBody {
  id?: string;
  url?: string | null;
}

interface MastodonStatusApiResponse extends MastodonErrorBody {
  id?: string;
  url?: string | null;
}

/** `MastodonTargetService` の動作オプション（主に 202 ポーリング間隔の調整用） */
export interface MastodonServiceOptions {
  /** HTTP 202 Accepted 時の初回ポーリング待機時間（ms、既定: 500） */
  pollBaseDelayMs?: number;
  /** HTTP 202 Accepted 時の最大ポーリング試行回数（既定: 12） */
  maxPollAttempts?: number;
}

const textEncoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Mastodon API（`/api/v2/instance`, `/api/v1/apps`, `/oauth/token`, `/api/v2/media`, `/api/v1/statuses`）を扱うサービスクラス。
 * 動的アプリ登録によるブラウザ完結の OAuth 2.0 PKCE 認証、インスタンス上限の自動取得、
 * およびメディア非同期処理（`HTTP 202 Accepted`）の指数バックオフポーリングに対応する。
 */
export class MastodonTargetService implements TargetAdapter {
  readonly type = "mastodon" as const;

  private readonly pollBaseDelayMs: number;
  private readonly maxPollAttempts: number;

  constructor(options?: MastodonServiceOptions) {
    this.pollBaseDelayMs = options?.pollBaseDelayMs ?? 500;
    this.maxPollAttempts = options?.maxPollAttempts ?? 12;
  }

  /**
   * 入力されたインスタンスURLを検証し、`https://host` 形式のオリジン文字列へ正規化する。
   * @param endpoint ユーザー入力のインスタンスURL
   */
  normalizeOrigin(endpoint: string): string {
    const trimmed = endpoint.trim();
    if (!trimmed) {
      throw new Error("MastodonインスタンスURLを入力してください。");
    }

    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      throw new Error(
        `MastodonインスタンスURLの形式が正しくありません: ${endpoint}`,
      );
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(
        "MastodonインスタンスURLは http:// または https:// で指定してください。",
      );
    }

    return parsed.origin;
  }

  /**
   * `GET /api/v2/instance`（非対応時は `/api/v1/instance` へフォールバック）から
   * 最大文字数・最大添付枚数・対応 MIME タイプを取得する。
   * @param endpoint MastodonインスタンスURL
   */
  async fetchInstanceInfo(endpoint: string): Promise<MastodonInstanceInfo> {
    const origin = this.normalizeOrigin(endpoint);

    const v2Response = await fetch(`${origin}/api/v2/instance`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    if (v2Response.ok) {
      const v2Data =
        await this.readJsonSafe<MastodonInstanceApiResponse>(v2Response);
      if (v2Data) {
        return this.parseInstanceResponse(origin, v2Data);
      }
    }

    // 古い Mastodon / 互換サーバー向けに /api/v1/instance へフォールバック
    const v1Response = await fetch(`${origin}/api/v1/instance`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    const v1Data =
      await this.readJsonSafe<MastodonInstanceApiResponse>(v1Response);
    if (!v1Response.ok || !v1Data) {
      throw new Error(
        this.extractErrorMessage(
          v1Data,
          v1Response.status,
          "Mastodon インスタンス情報の取得に失敗しました",
        ),
      );
    }

    return this.parseInstanceResponse(origin, v1Data);
  }

  /**
   * 動的アプリ登録 (`POST /api/v1/apps`) を行い、OAuth 2.0 PKCE 用の `client_id` を取得する。
   * @param endpoint MastodonインスタンスURL
   * @param redirectUri 認可コールバックURL
   */
  async registerApp(
    endpoint: string,
    redirectUri: string,
  ): Promise<MastodonAppRegistration> {
    const origin = this.normalizeOrigin(endpoint);

    const response = await fetch(`${origin}/api/v1/apps`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        client_name: "poto",
        redirect_uris: redirectUri,
        scopes: MASTODON_OAUTH_SCOPES,
        website: "https://poto.ank.red",
      }),
    });

    const data = await this.readJsonSafe<MastodonAppApiResponse>(response);
    if (!response.ok || !data?.client_id) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "Mastodon OAuth アプリの動的登録に失敗しました",
        ),
      );
    }

    return {
      clientId: data.client_id,
      clientSecret:
        typeof data.client_secret === "string" &&
        data.client_secret.trim().length > 0
          ? data.client_secret
          : undefined,
    };
  }

  /**
   * RFC 7636 準拠の PKCE `code_verifier` / `code_challenge` (S256) ペアを生成する。
   */
  async createPkcePair(): Promise<{
    codeVerifier: string;
    codeChallenge: string;
  }> {
    const randomBytes = new Uint8Array(48);
    crypto.getRandomValues(randomBytes);
    const codeVerifier = toBase64Url(randomBytes);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      textEncoder.encode(codeVerifier),
    );
    const codeChallenge = toBase64Url(new Uint8Array(digest));
    return { codeVerifier, codeChallenge };
  }

  /**
   * OAuth 2.0 PKCE 用の認可画面遷移URLを構築する。
   * @param endpoint MastodonインスタンスURL
   * @param params 認可クエリパラメータ
   */
  buildAuthorizeUrl(
    endpoint: string,
    params: {
      clientId: string;
      redirectUri: string;
      state: string;
      codeChallenge: string;
    },
  ): string {
    const origin = this.normalizeOrigin(endpoint);
    const url = new URL("/oauth/authorize", origin);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", params.clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", MASTODON_OAUTH_SCOPES);
    url.searchParams.set("state", params.state);
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  /**
   * コールバックで受け取った認可コードを `POST /oauth/token` でアクセストークンへ交換する。
   * @param endpoint MastodonインスタンスURL
   * @param params トークン交換パラメータ
   */
  async exchangeCodeForToken(
    endpoint: string,
    params: {
      clientId: string;
      clientSecret?: string;
      code: string;
      redirectUri: string;
      codeVerifier: string;
    },
  ): Promise<MastodonTokenResponse> {
    const origin = this.normalizeOrigin(endpoint);
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      client_id: params.clientId,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
      scope: MASTODON_OAUTH_SCOPES,
    });
    if (params.clientSecret) {
      body.set("client_secret", params.clientSecret);
    }

    const response = await fetch(`${origin}/oauth/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
    });

    const data = await this.readJsonSafe<MastodonTokenApiResponse>(response);
    if (!response.ok || !data?.access_token) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "Mastodon アクセストークンの取得に失敗しました",
        ),
      );
    }

    return {
      accessToken: data.access_token,
      tokenType:
        typeof data.token_type === "string" ? data.token_type : "Bearer",
      scope: typeof data.scope === "string" ? data.scope : undefined,
    };
  }

  /**
   * インスタンス情報取得に加え、トークン入力済み時は `/api/v1/accounts/verify_credentials` で認証状態を確認する。
   * @param endpoint MastodonインスタンスURL
   * @param token 任意のアクセストークン
   */
  async verifyConnection(
    endpoint: string,
    token?: string,
  ): Promise<MastodonVerifyResult> {
    const instance = await this.fetchInstanceInfo(endpoint);
    const versionLabel = instance.version ? ` (v${instance.version})` : "";
    const trimmedToken = token?.trim() ?? "";

    if (!trimmedToken) {
      return {
        instance,
        tokenStatus: "none",
        message: `接続OK: ${instance.title}${versionLabel} / 上限 ${instance.maxTextLength}文字・最大${instance.maxFiles}枚（トークン未入力）`,
      };
    }

    const origin = this.normalizeOrigin(endpoint);
    const response = await fetch(
      `${origin}/api/v1/accounts/verify_credentials`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${trimmedToken}`,
          Accept: "application/json",
        },
      },
    );

    const data = await this.readJsonSafe<MastodonAccountApiResponse>(response);
    if (response.ok && data?.username) {
      return {
        instance,
        tokenStatus: "valid",
        username: data.username,
        acct: typeof data.acct === "string" ? data.acct : data.username,
        message: `認証OK: @${data.username} @ ${instance.title}${versionLabel} / 上限 ${instance.maxTextLength}文字・最大${instance.maxFiles}枚`,
      };
    }

    if (response.status === 403) {
      return {
        instance,
        tokenStatus: "valid_no_read_account",
        message: `接続OK: ${instance.title}${versionLabel} / 上限 ${instance.maxTextLength}文字・最大${instance.maxFiles}枚（トークン認識OK。アカウント情報閲覧権限が無いためユーザー名表示のみ省略）`,
      };
    }

    return {
      instance,
      tokenStatus: "invalid",
      message: this.extractErrorMessage(
        data,
        response.status,
        `${instance.title} へ接続できましたが、アクセストークンが無効です`,
      ),
    };
  }

  /**
   * `POST /api/v2/media` へ添付ファイルをアップロードし、
   * `HTTP 202 Accepted`（非同期処理中）の場合は `GET /api/v1/media/{id}` を指数バックオフでポーリングして完了を待つ。
   * @param origin 正規化済みオリジンURL
   * @param token Mastodon アクセストークン
   * @param file アップロード対象ファイル
   * @param options ポーリング挙動の上書きオプション
   */
  async uploadMedia(
    origin: string,
    token: string,
    file: File,
    options?: MastodonServiceOptions,
  ): Promise<string> {
    const formData = new FormData();
    formData.append("file", file, file.name);

    const response = await fetch(`${origin}/api/v2/media`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      body: formData,
    });

    const data = await this.readJsonSafe<MastodonMediaApiResponse>(response);
    const mediaId = data?.id;

    if (!mediaId) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          `メディア「${file.name}」のアップロードに失敗しました`,
        ),
      );
    }

    if (response.status === 200) {
      return mediaId;
    }

    if (response.status === 202) {
      await this.waitForMediaReady(origin, token, mediaId, file.name, options);
      return mediaId;
    }

    throw new Error(
      this.extractErrorMessage(
        data,
        response.status,
        `メディア「${file.name}」のアップロードに失敗しました`,
      ),
    );
  }

  /**
   * `POST /api/v1/statuses` へ本文および添付メディアID群を送信してステータスを投稿する。
   * @param origin 正規化済みオリジンURL
   * @param token Mastodon アクセストークン
   * @param text 投稿本文
   * @param mediaIds アップロード済みメディアID配列
   * @param options 公開範囲設定
   */
  async createStatus(
    origin: string,
    token: string,
    text: string,
    mediaIds: string[],
    options?: {
      visibility?: MastodonVisibility;
    },
  ): Promise<{ id: string; url: string }> {
    const requestBody: {
      status?: string;
      media_ids?: string[];
      visibility?: MastodonVisibility;
    } = {};

    if (text.trim().length > 0) {
      requestBody.status = text;
    }
    if (mediaIds.length > 0) {
      requestBody.media_ids = mediaIds;
    }
    if (
      options?.visibility === "public" ||
      options?.visibility === "unlisted" ||
      options?.visibility === "private" ||
      options?.visibility === "direct"
    ) {
      requestBody.visibility = options.visibility;
    }

    const response = await fetch(`${origin}/api/v1/statuses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const data = await this.readJsonSafe<MastodonStatusApiResponse>(response);
    const statusId = data?.id;

    if (!response.ok || !statusId) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "Mastodon への投稿に失敗しました",
        ),
      );
    }

    return {
      id: statusId,
      url:
        typeof data.url === "string" && data.url.trim().length > 0
          ? data.url
          : `${origin}/statuses/${statusId}`,
    };
  }

  /**
   * 指定された Mastodon ターゲットへメディアを順次アップロード（202 ポーリング含む）した上で投稿する。
   * @param target 投稿先の Mastodon 設定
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

    try {
      const origin = this.normalizeOrigin(target.endpoint ?? "");
      const token = target.token?.trim() ?? "";

      if (!token) {
        return {
          ...baseResult,
          ok: false,
          uploadedFileCount: 0,
          error:
            "Mastodon アクセストークンが設定されていません。設定画面から OAuth 連携または手動入力してください。",
        };
      }

      if (payload.text.length > target.maxTextLength) {
        return {
          ...baseResult,
          ok: false,
          uploadedFileCount: 0,
          error: `文字数上限（${target.maxTextLength}文字）を超えています（現在 ${payload.text.length}文字）。`,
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

      const mediaIds: string[] = [];
      for (const file of payload.files) {
        const mediaId = await this.uploadMedia(origin, token, file);
        mediaIds.push(mediaId);
      }

      const created = await this.createStatus(
        origin,
        token,
        payload.text,
        mediaIds,
        {
          visibility: target.mastodonVisibility ?? "public",
        },
      );

      return {
        ...baseResult,
        ok: true,
        postId: created.id,
        postUrl: created.url,
        uploadedFileCount: mediaIds.length,
      };
    } catch (error: unknown) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error:
          error instanceof Error
            ? error.message
            : "Mastodon への投稿中に不明なエラーが発生しました。",
      };
    }
  }

  private async waitForMediaReady(
    origin: string,
    token: string,
    mediaId: string,
    fileName: string,
    options?: MastodonServiceOptions,
  ): Promise<void> {
    const baseDelay = options?.pollBaseDelayMs ?? this.pollBaseDelayMs;
    const maxAttempts = options?.maxPollAttempts ?? this.maxPollAttempts;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const delayMs = Math.min(baseDelay * 2 ** attempt, 8000);
      await sleep(delayMs);

      const pollResponse = await fetch(
        `${origin}/api/v1/media/${encodeURIComponent(mediaId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );

      if (pollResponse.status === 200) {
        return;
      }

      if (pollResponse.status === 206) {
        continue;
      }

      const errorData =
        await this.readJsonSafe<MastodonMediaApiResponse>(pollResponse);
      throw new Error(
        this.extractErrorMessage(
          errorData,
          pollResponse.status,
          `メディア「${fileName}」の処理確認に失敗しました`,
        ),
      );
    }

    throw new Error(
      `メディア「${fileName}」のサーバー側処理がタイムアウトしました。時間をおいて再送信してください。`,
    );
  }

  private parseInstanceResponse(
    origin: string,
    data: MastodonInstanceApiResponse,
  ): MastodonInstanceInfo {
    const hostFallback = new URL(origin).host;
    const rawMaxChars =
      data.configuration?.statuses?.max_characters ?? data.max_toot_chars;
    const maxTextLength =
      typeof rawMaxChars === "number" &&
      Number.isFinite(rawMaxChars) &&
      rawMaxChars > 0
        ? Math.floor(rawMaxChars)
        : MASTODON_DEFAULT_MAX_TEXT_LENGTH;

    const rawMaxFiles = data.configuration?.statuses?.max_media_attachments;
    const maxFiles =
      typeof rawMaxFiles === "number" &&
      Number.isFinite(rawMaxFiles) &&
      rawMaxFiles > 0
        ? Math.floor(rawMaxFiles)
        : MASTODON_DEFAULT_MAX_FILES;

    const rawMimeTypes =
      data.configuration?.media_attachments?.supported_mime_types;
    const supportedMimeTypes = Array.isArray(rawMimeTypes)
      ? rawMimeTypes.filter(
          (item): item is string =>
            typeof item === "string" && item.trim().length > 0,
        )
      : [];

    return {
      title:
        typeof data.title === "string" && data.title.trim().length > 0
          ? data.title.trim()
          : hostFallback,
      maxTextLength,
      maxFiles,
      supportedMimeTypes,
      version: typeof data.version === "string" ? data.version : undefined,
    };
  }

  private async readJsonSafe<T>(response: Response): Promise<T | null> {
    try {
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  private extractErrorMessage(
    body: MastodonErrorBody | null,
    status: number,
    fallback: string,
  ): string {
    const detail = body?.error_description ?? body?.error;
    if (detail) {
      return `${fallback} (HTTP ${status}: ${detail})`;
    }
    return `${fallback} (HTTP ${status})`;
  }
}

/** アプリ全体で共有する `MastodonTargetService` インスタンス */
export const mastodonTargetService = new MastodonTargetService();
