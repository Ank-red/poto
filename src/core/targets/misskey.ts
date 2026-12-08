import type {
  MisskeyMeta,
  MisskeyMiAuthResult,
  MisskeyVerifyResult,
  MisskeyVisibility,
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
} from "../types";
import { normalizeSecureRemoteOrigin, sanitizeExternalHttpUrl } from "../url";

/** Misskey MiAuth で要求する権限一覧（ノート作成・ドライブ操作・アカウント確認） */
export const MISSKEY_MIAUTH_PERMISSIONS = [
  "write:notes",
  "write:drive",
  "read:account",
] as const;

/**
 * Misskey MiAuth コールバックの `session` クエリと `sessionStorage` に保存した `pending.sessionId` を照合する。
 * Session Fixation / Login CSRF を防ぐため、クエリの `session` が存在しかつ `pending.sessionId` と一致しない場合は拒否し、
 * 認証完了リクエストには常に `pending.sessionId` のみを返す。
 */
export function resolveValidatedMiAuthSessionId(
  params: URLSearchParams,
  pending: { sessionId?: unknown } | null | undefined,
): { ok: true; sessionId: string } | { ok: false; error: string } {
  const pendingSessionId =
    typeof pending?.sessionId === "string" ? pending.sessionId.trim() : "";
  if (!pendingSessionId) {
    return {
      ok: false,
      error:
        "Misskey MiAuth のセッション情報が無効です。もう一度連携をやり直してください。",
    };
  }

  const querySession = params.get("session")?.trim();
  if (querySession && querySession !== pendingSessionId) {
    return {
      ok: false,
      error:
        "Misskey MiAuth のセッションIDが一致しないため認証を拒否しました。もう一度連携をやり直してください。",
    };
  }

  return { ok: true, sessionId: pendingSessionId };
}

interface MisskeyErrorBody {
  error?: {
    message?: string;
    code?: string;
  };
}

interface MisskeyMiAuthCheckResponse extends MisskeyErrorBody {
  ok?: boolean;
  token?: string;
  user?: {
    username?: string;
    name?: string | null;
  };
}

interface MisskeySelfResponse extends MisskeyErrorBody {
  username?: string;
  name?: string | null;
}

interface MisskeyMetaApiResponse extends MisskeyErrorBody {
  name?: string | null;
  maxNoteTextLength?: number;
  version?: string;
}

interface MisskeyDriveFileResponse extends MisskeyErrorBody {
  id?: string;
  name?: string;
  type?: string;
  url?: string;
}

interface MisskeyNoteCreateResponse extends MisskeyErrorBody {
  createdNote?: {
    id?: string;
  };
}

/**
 * Misskey API（`/api/meta`, `/api/drive/files/create`, `/api/notes/create`）を扱うサービスクラス。
 * ドライブ容量節約のため、AVIF画像を再エンコードせず原本 `File` / `Blob` のまま送信する。
 */
export class MisskeyTargetService implements TargetAdapter {
  readonly type = "misskey" as const;

  /**
   * 入力されたインスタンスURLを検証し、`https://host` 形式のオリジン文字列へ正規化する。
   * 平文 `http:`・認証情報付き URL・ローカル/プライベート宛先は拒否する。
   * @param endpoint ユーザー入力のインスタンスURL
   */
  normalizeOrigin(endpoint: string): string {
    return normalizeSecureRemoteOrigin(endpoint, "MisskeyインスタンスURL");
  }

  /**
   * `/api/meta` からインスタンス名および `maxNoteTextLength` を取得する。
   * @param endpoint MisskeyインスタンスURL
   */
  async fetchMeta(endpoint: string): Promise<MisskeyMeta> {
    const origin = this.normalizeOrigin(endpoint);

    const response = await fetch(`${origin}/api/meta`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ detail: false }),
    });

    const data = await this.readJsonSafe<MisskeyMetaApiResponse>(response);
    if (!response.ok || !data) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "/api/meta の取得に失敗しました",
        ),
      );
    }

    const hostFallback = new URL(origin).host;
    const maxNoteTextLength =
      typeof data.maxNoteTextLength === "number" && data.maxNoteTextLength > 0
        ? Math.floor(data.maxNoteTextLength)
        : 3000;

    return {
      name:
        typeof data.name === "string" && data.name.trim().length > 0
          ? data.name.trim()
          : hostFallback,
      maxNoteTextLength,
      version: typeof data.version === "string" ? data.version : undefined,
    };
  }

  /**
   * MiAuth（ワンクリック認可）の遷移先URLを生成する。
   * @param endpoint MisskeyインスタンスURL
   * @param sessionId 一意なセッションUUID
   * @param callbackUrl 認可後に戻ってくるコールバックURL
   */
  buildMiAuthUrl(
    endpoint: string,
    sessionId: string,
    callbackUrl: string,
  ): string {
    const origin = this.normalizeOrigin(endpoint);
    const url = new URL(`/miauth/${encodeURIComponent(sessionId)}`, origin);
    url.searchParams.set("name", "poto");
    url.searchParams.set("callback", callbackUrl);
    url.searchParams.set("permission", MISSKEY_MIAUTH_PERMISSIONS.join(","));
    return url.toString();
  }

  /**
   * MiAuth 認可完了後に `/api/miauth/{session}/check` を呼び出してアクセストークンを取得する。
   * @param endpoint MisskeyインスタンスURL
   * @param sessionId MiAuth開始時に発行したセッションUUID
   */
  async checkMiAuth(
    endpoint: string,
    sessionId: string,
  ): Promise<MisskeyMiAuthResult> {
    const origin = this.normalizeOrigin(endpoint);
    const response = await fetch(
      `${origin}/api/miauth/${encodeURIComponent(sessionId)}/check`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );

    const data = await this.readJsonSafe<MisskeyMiAuthCheckResponse>(response);
    if (!response.ok || !data) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "MiAuth セッションの確認に失敗しました",
        ),
      );
    }

    if (!data.ok || !data.token) {
      return { ok: false };
    }

    return {
      ok: true,
      token: data.token,
      username:
        typeof data.user?.username === "string"
          ? data.user.username
          : undefined,
      name: typeof data.user?.name === "string" ? data.user.name : undefined,
    };
  }

  /**
   * `/api/meta` の取得に加えて、トークン入力済み時は `/api/i` で認証状態も簡易確認する。
   * `write:drive` / `write:notes` のみ付与されたトークンでは `/api/i` が権限不足になるため、
   * 無効トークン（401）と権限未付与（403）を区別して案内する。
   * @param endpoint MisskeyインスタンスURL
   * @param token 任意のMisskey APIトークン
   */
  async verifyConnection(
    endpoint: string,
    token?: string,
  ): Promise<MisskeyVerifyResult> {
    const meta = await this.fetchMeta(endpoint);
    const versionLabel = meta.version ? ` (v${meta.version})` : "";
    const trimmedToken = token?.trim() ?? "";

    if (!trimmedToken) {
      return {
        meta,
        tokenStatus: "none",
        message: `接続OK: ${meta.name}${versionLabel} / 上限 ${meta.maxNoteTextLength} 文字（トークン未入力）`,
      };
    }

    const origin = this.normalizeOrigin(endpoint);
    const response = await fetch(`${origin}/api/i`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ i: trimmedToken }),
    });

    const data = await this.readJsonSafe<MisskeySelfResponse>(response);
    if (response.ok && data?.username) {
      return {
        meta,
        tokenStatus: "valid",
        username: data.username,
        message: `認証OK: @${data.username} @ ${meta.name}${versionLabel} / 上限 ${meta.maxNoteTextLength} 文字`,
      };
    }

    const errorCode = data?.error?.code ?? "";
    if (
      response.status === 403 ||
      /PERMISSION_DENIED|ACCESS_DENIED/i.test(errorCode)
    ) {
      return {
        meta,
        tokenStatus: "valid_no_read_account",
        message: `接続OK: ${meta.name}${versionLabel} / 上限 ${meta.maxNoteTextLength} 文字（トークン認識OK。アカウント情報閲覧権限が無いためユーザー名表示のみ省略）`,
      };
    }

    return {
      meta,
      tokenStatus: "invalid",
      message: this.extractErrorMessage(
        data,
        response.status,
        `${meta.name} へ接続できましたが、APIトークンが無効です`,
      ),
    };
  }

  /**
   * 添付ファイルを再エンコードせず原本 `File` / `Blob` のまま `/api/drive/files/create` へアップロードする。
   * @param origin 正規化済みオリジンURL
   * @param token Misskey APIトークン
   * @param file アップロード対象ファイル
   * @returns 作成されたドライブファイルID
   */
  async uploadFile(origin: string, token: string, file: File): Promise<string> {
    // AVIF再エンコード禁止: Canvas等での変換を行わず元の File をそのまま FormData へ詰める
    const formData = new FormData();
    formData.append("i", token);
    formData.append("file", file, file.name);

    const response = await fetch(`${origin}/api/drive/files/create`, {
      method: "POST",
      body: formData,
    });

    const data = await this.readJsonSafe<MisskeyDriveFileResponse>(response);
    if (!response.ok || !data?.id) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          `ファイル「${file.name}」のアップロードに失敗しました`,
        ),
      );
    }

    return data.id;
  }

  /**
   * `/api/notes/create` へ本文および添付ファイルID群を送信してノートを作成する。
   * @param origin 正規化済みオリジンURL
   * @param token Misskey APIトークン
   * @param text ノート本文
   * @param fileIds アップロード済みドライブファイルID配列
   * @param options 公開範囲（`visibility`）と連合なし（`localOnly`）設定
   */
  async createNote(
    origin: string,
    token: string,
    text: string,
    fileIds: string[],
    options?: {
      visibility?: MisskeyVisibility;
      localOnly?: boolean;
    },
  ): Promise<{ id: string; url: string }> {
    // Misskeyは本文が空の場合に text を省略しないと画像のみ投稿でバリデーションエラーになる
    const requestBody: {
      i: string;
      text?: string;
      fileIds?: string[];
      visibility?: MisskeyVisibility;
      localOnly?: boolean;
    } = { i: token };

    if (text.trim().length > 0) {
      requestBody.text = text;
    }

    if (fileIds.length > 0) {
      requestBody.fileIds = fileIds;
    }

    if (
      options?.visibility === "public" ||
      options?.visibility === "home" ||
      options?.visibility === "followers"
    ) {
      requestBody.visibility = options.visibility;
    }

    if (options?.localOnly) {
      requestBody.localOnly = true;
    }

    const response = await fetch(`${origin}/api/notes/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const data = await this.readJsonSafe<MisskeyNoteCreateResponse>(response);
    const noteId = data?.createdNote?.id;

    if (!response.ok || !noteId) {
      throw new Error(
        this.extractErrorMessage(
          data,
          response.status,
          "ノートの投稿に失敗しました",
        ),
      );
    }

    const noteUrl = `${origin}/notes/${encodeURIComponent(noteId)}`;
    return {
      id: noteId,
      url: sanitizeExternalHttpUrl(noteUrl) ?? noteUrl,
    };
  }

  /**
   * 指定された Misskey ターゲットへファイルを順次アップロードした上でノートを投稿する。
   * @param target 投稿先の Misskey 設定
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
            "Misskey APIトークンが設定されていません。設定画面から入力してください。",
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

      // 添付順序を維持し、小規模インスタンスへの同時負荷も避けるため順次アップロードする
      const fileIds: string[] = [];
      for (const file of payload.files) {
        const fileId = await this.uploadFile(origin, token, file);
        fileIds.push(fileId);
      }

      const created = await this.createNote(
        origin,
        token,
        payload.text,
        fileIds,
        {
          visibility: target.misskeyVisibility ?? "public",
          localOnly: Boolean(target.misskeyLocalOnly),
        },
      );

      return {
        ...baseResult,
        ok: true,
        postId: created.id,
        postUrl: sanitizeExternalHttpUrl(created.url),
        uploadedFileCount: fileIds.length,
      };
    } catch (error: unknown) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error:
          error instanceof Error
            ? error.message
            : "Misskey への投稿中に不明なエラーが発生しました。",
      };
    }
  }

  private async readJsonSafe<T>(response: Response): Promise<T | null> {
    try {
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  private extractErrorMessage(
    body: MisskeyErrorBody | null,
    status: number,
    fallback: string,
  ): string {
    const detail = body?.error?.message ?? body?.error?.code;
    if (detail) {
      return `${fallback} (HTTP ${status}: ${detail})`;
    }
    return `${fallback} (HTTP ${status})`;
  }
}

/** アプリ全体で共有する `MisskeyTargetService` インスタンス */
export const misskeyTargetService = new MisskeyTargetService();
