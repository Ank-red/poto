import {
  normalizeSecureRemoteOrigin,
  sanitizeExternalHttpUrl,
} from "@ankred/toolkit-dev/security";
/** Misskey API 通信・MiAuth 認可・AVIF 無変換アップロードを提供する投稿アダプタ */
import {
  createTargetFailureResult,
  extractTargetErrorMessage,
  readJsonSafe,
  validateTargetPostPayload,
} from "./targetHttp.ts";
import type {
  MisskeyDriveFolder,
  MisskeyMeta,
  MisskeyMiAuthResult,
  MisskeyVerifyResult,
  MisskeyVisibility,
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
} from "./types.ts";

/** Misskey MiAuth で要求する権限一覧（ノート作成・ドライブ操作・フォルダ一覧取得・アカウント確認） */
const MISSKEY_MIAUTH_PERMISSIONS = [
  "write:notes",
  "write:drive",
  "read:drive",
  "read:account",
] as const;

const MAX_MISSKEY_FOLDER_ID_LENGTH = 128;

/**
 * 入力文字列（ドライブフォルダID または `https://.../drive/folder/<id>` 形式のURL）から 安全な Misskey
 * ドライブフォルダIDを抽出する。空欄やフォルダURL以外のURLは空文字（ルート保存）として扱う。
 */
export function extractMisskeyFolderId(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  const cleaned = raw.replace(/\p{Cc}+/gu, "").trim();
  if (!cleaned) {
    return "";
  }

  const folderPathMatch = /\/drive\/folder\/([^/?#\s]+)/i.exec(cleaned);
  if (folderPathMatch?.[1]) {
    try {
      return decodeURIComponent(folderPathMatch[1])
        .trim()
        .slice(0, MAX_MISSKEY_FOLDER_ID_LENGTH);
    } catch {
      return folderPathMatch[1].trim().slice(0, MAX_MISSKEY_FOLDER_ID_LENGTH);
    }
  }

  if (/^https?:\/\//i.test(cleaned) || cleaned.includes("/")) {
    return "";
  }

  return cleaned.slice(0, MAX_MISSKEY_FOLDER_ID_LENGTH);
}

/**
 * Misskey MiAuth コールバックの `session` クエリと `sessionStorage` に保存した
 * `pending.sessionId` を照合する。 Session Fixation / Login CSRF を防ぐため、クエリの `session`
 * が存在しかつ `pending.sessionId` と一致しない場合は拒否し、 認証完了リクエストには常に `pending.sessionId`
 * のみを返す。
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

interface MisskeyDriveFolderApiItem extends MisskeyErrorBody {
  id?: string;
  name?: string;
  parentId?: string | null;
}

interface MisskeyNoteCreateResponse extends MisskeyErrorBody {
  createdNote?: {
    id?: string;
  };
}

function extractMisskeyErrorMessage(
  body: MisskeyErrorBody | null,
  status: number,
  fallback: string,
): string {
  return extractTargetErrorMessage(
    body?.error?.message ?? body?.error?.code,
    status,
    fallback,
  );
}

function parseDriveFolderItem(
  item: MisskeyDriveFolderApiItem | null | undefined,
): MisskeyDriveFolder | null {
  const id = typeof item?.id === "string" ? item.id.trim() : "";
  if (!id) {
    return null;
  }
  const rawName = typeof item?.name === "string" ? item.name.trim() : "";
  const rawParent =
    typeof item?.parentId === "string" ? item.parentId.trim() : "";
  return {
    id,
    name: rawName || id,
    parentId: rawParent || null,
  };
}

function buildDriveFoldersFetchError(
  errBody: MisskeyErrorBody | null,
  status: number,
): Error {
  const errCode = errBody?.error?.code ?? "";
  if (status === 403 || /PERMISSION_DENIED|ACCESS_DENIED/i.test(errCode)) {
    return new Error(
      "フォルダ一覧の取得には「ドライブを見る (read:drive)」権限が必要です。MiAuth で再連携するか、新規フォルダ作成またはフォルダURL／IDの直接入力をご利用ください。",
    );
  }
  return new Error(
    extractMisskeyErrorMessage(
      errBody,
      status,
      "ドライブフォルダ一覧の取得に失敗しました",
    ),
  );
}

/**
 * Misskey API（`/api/meta`, `/api/drive/files/create`,
 * `/api/notes/create`）を扱うサービスクラス。 ドライブ容量節約のため、AVIF画像を再エンコードせず原本 `File` / `Blob`
 * のまま送信する。
 */
export class MisskeyTargetService implements TargetAdapter {
  readonly type = "misskey" as const;

  /**
   * 入力されたインスタンスURLを検証し、`https://host` 形式のオリジン文字列へ正規化する。 平文 `http:`・認証情報付き
   * URL・ローカル/プライベート宛先は拒否する。
   *
   * @param endpoint ユーザー入力のインスタンスURL
   */
  normalizeOrigin(endpoint: string): string {
    return normalizeSecureRemoteOrigin(endpoint, "MisskeyインスタンスURL");
  }

  /**
   * `/api/meta` からインスタンス名および `maxNoteTextLength` を取得する。
   *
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

    const data = await readJsonSafe<MisskeyMetaApiResponse>(response);
    if (!response.ok || !data) {
      throw new Error(
        extractMisskeyErrorMessage(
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
   *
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
   *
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

    const data = await readJsonSafe<MisskeyMiAuthCheckResponse>(response);
    if (!response.ok || !data) {
      throw new Error(
        extractMisskeyErrorMessage(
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
   * `/api/meta` の取得に加えて、トークン入力済み時は `/api/i` で認証状態も簡易確認する。 `write:drive` /
   * `write:notes` のみ付与されたトークンでは `/api/i` が権限不足になるため、
   * 無効トークン（401）と権限未付与（403）を区別して案内する。
   *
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
        info: meta,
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

    const data = await readJsonSafe<MisskeySelfResponse>(response);
    if (response.ok && data?.username) {
      return {
        info: meta,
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
        info: meta,
        tokenStatus: "valid_no_read_account",
        message: `接続OK: ${meta.name}${versionLabel} / 上限 ${meta.maxNoteTextLength} 文字（トークン認識OK。アカウント情報閲覧権限が無いためユーザー名表示のみ省略）`,
      };
    }

    return {
      info: meta,
      tokenStatus: "invalid",
      message: extractMisskeyErrorMessage(
        data,
        response.status,
        `${meta.name} へ接続できましたが、APIトークンが無効です`,
      ),
    };
  }

  /**
   * `/api/drive/folders` から指定親フォルダ直下（省略時はルート直下）のドライブフォルダ一覧を取得する。
   *
   * @param endpoint MisskeyインスタンスURL
   * @param token Misskey APIトークン（`read:drive` 権限が必要）
   * @param parentId 親フォルダID（ルート直下の場合は `null`）
   */
  async listDriveFolders(
    endpoint: string,
    token: string,
    parentId: string | null = null,
  ): Promise<MisskeyDriveFolder[]> {
    const origin = this.normalizeOrigin(endpoint);
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      throw new Error("先に Misskey APIトークンを設定してください。");
    }

    const requestBody: { i: string; limit: number; folderId?: string | null } =
      {
        i: trimmedToken,
        limit: 100,
      };
    const normalizedParent = parentId ? extractMisskeyFolderId(parentId) : "";
    if (normalizedParent) {
      requestBody.folderId = normalizedParent;
    }

    const response = await fetch(`${origin}/api/drive/folders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const raw = await readJsonSafe<
      MisskeyDriveFolderApiItem[] | MisskeyErrorBody
    >(response);

    if (!response.ok || !Array.isArray(raw)) {
      throw buildDriveFoldersFetchError(
        Array.isArray(raw) ? null : raw,
        response.status,
      );
    }

    const folders: MisskeyDriveFolder[] = [];
    for (const item of raw) {
      const parsed = parseDriveFolderItem(item);
      if (parsed) {
        folders.push(parsed);
      }
    }
    return folders;
  }

  /**
   * `/api/drive/folders/create` でドライブ内に新しいフォルダを作成する（`write:drive` 権限のみで実行可能）。
   *
   * @param endpoint MisskeyインスタンスURL
   * @param token Misskey APIトークン
   * @param options 作成するフォルダ名と任意の親フォルダID
   */
  async createDriveFolder(
    endpoint: string,
    token: string,
    options: { name: string; parentId?: string | null },
  ): Promise<MisskeyDriveFolder> {
    const origin = this.normalizeOrigin(endpoint);
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      throw new Error("先に Misskey APIトークンを設定してください。");
    }
    const folderName = options.name.trim();
    if (!folderName) {
      throw new Error("作成するフォルダ名を入力してください。");
    }

    const requestBody: { i: string; name: string; parentId?: string | null } = {
      i: trimmedToken,
      name: folderName,
    };
    const normalizedParent = options.parentId
      ? extractMisskeyFolderId(options.parentId)
      : "";
    if (normalizedParent) {
      requestBody.parentId = normalizedParent;
    }

    const response = await fetch(`${origin}/api/drive/folders/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const data = await readJsonSafe<MisskeyDriveFolderApiItem>(response);
    if (!response.ok || typeof data?.id !== "string" || !data.id.trim()) {
      throw new Error(
        extractMisskeyErrorMessage(
          data,
          response.status,
          `フォルダ「${folderName}」の作成に失敗しました`,
        ),
      );
    }

    return {
      id: data.id.trim(),
      name:
        typeof data.name === "string" && data.name.trim().length > 0
          ? data.name.trim()
          : folderName,
      parentId:
        typeof data.parentId === "string" && data.parentId.trim().length > 0
          ? data.parentId.trim()
          : null,
    };
  }

  /**
   * 添付ファイルを再エンコードせず原本 `File` / `Blob` のまま `/api/drive/files/create` へアップロードする。
   *
   * @param origin 正規化済みオリジンURL
   * @param token Misskey APIトークン
   * @param file アップロード対象ファイル
   * @param folderId 保存先ドライブフォルダID（省略・空欄時はルート直下）
   * @returns 作成されたドライブファイルID
   */
  async uploadFile(
    origin: string,
    token: string,
    file: File,
    folderId?: string,
  ): Promise<string> {
    // AVIF再エンコード禁止: Canvas等での変換を行わず元の File をそのまま FormData へ詰める
    // Fastify multipart の直列ストリーム処理で確実に反映されるよう、i / folderId / name を file より先に追加する
    const safeName = file.name.trim() || "attachment";
    const cleanFolderId = extractMisskeyFolderId(folderId);
    const formData = new FormData();
    formData.append("i", token);
    if (cleanFolderId) {
      formData.append("folderId", cleanFolderId);
    }
    formData.append("name", safeName);
    formData.append("file", file, safeName);

    const response = await fetch(`${origin}/api/drive/files/create`, {
      method: "POST",
      body: formData,
    });

    const data = await readJsonSafe<MisskeyDriveFileResponse>(response);
    if (!response.ok || !data?.id) {
      throw new Error(
        extractMisskeyErrorMessage(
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
   *
   * @param origin 正規化済みオリジンURL
   * @param token Misskey APIトークン
   * @param text ノート本文
   * @param fileIds アップロード済みドライブファイルID配列
   * @param options 公開範囲（`visibility`）と連合なし（`localOnly`）設定
   */
  async createNote(
    origin: string,
    token: string,
    payload: { text: string; fileIds: string[] },
    options?: {
      visibility?: MisskeyVisibility;
      localOnly?: boolean;
    },
  ): Promise<{ id: string; url: string }> {
    const { text, fileIds } = payload;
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

    const data = await readJsonSafe<MisskeyNoteCreateResponse>(response);
    const noteId = data?.createdNote?.id;

    if (!response.ok || !noteId) {
      throw new Error(
        extractMisskeyErrorMessage(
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
   *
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
        return createTargetFailureResult(
          baseResult,
          "Misskey APIトークンが設定されていません。設定画面から入力してください。",
        );
      }

      const validationError = validateTargetPostPayload(target, payload);
      if (validationError) {
        return createTargetFailureResult(baseResult, validationError);
      }

      // 添付順序を維持し、小規模インスタンスへの同時負荷も避けるため順次アップロードする
      const fileIds: string[] = [];
      for (const file of payload.files) {
        const fileId = await this.uploadFile(
          origin,
          token,
          file,
          target.misskeyFolderId,
        );
        fileIds.push(fileId);
      }

      const created = await this.createNote(
        origin,
        token,
        { text: payload.text, fileIds },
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
      return createTargetFailureResult(
        baseResult,
        error instanceof Error
          ? error.message
          : "Misskey への投稿中に不明なエラーが発生しました。",
      );
    }
  }
}

/** アプリ全体で共有する `MisskeyTargetService` インスタンス */
export const misskeyTargetService = new MisskeyTargetService();
