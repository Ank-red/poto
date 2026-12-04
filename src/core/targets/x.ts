import type {
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
} from "../types";

/**
 * X 中継プロキシ（例: Cloudflare Workers）から返却される想定JSONレスポンス形式。
 *
 * 想定リクエスト仕様:
 * - Method: `POST` (`target.endpoint`)
 * - Header: 任意で `Authorization: Bearer <target.token>`
 * - Body: `multipart/form-data`
 *   - `text`: 投稿本文 (`string`)
 *   - `files`: 添付ファイル (`File`、複数回 append・無変換のまま送信)
 */
interface XRelayResponse {
  id?: string;
  url?: string;
  error?: string;
  message?: string;
}

/**
 * X 向け投稿アダプタサービスクラス。
 * ブラウザ直叩き時の CORS・OAuth 制約を回避するため、設定画面から指定した
 * 中継エンドポイントURL（Cloudflare Workers 等）経由で送信する。
 */
export class XTargetService implements TargetAdapter {
  readonly type = "x" as const;

  /**
   * 設定された中継エンドポイントURLへ本文と無変換ファイルを `multipart/form-data` で送信する。
   * @param target 投稿先の X 設定（中継エンドポイントURL・任意トークン）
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
      const endpointUrl = this.normalizeRelayEndpoint(target.endpoint ?? "");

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

      // 原本 File / Blob を再エンコードせず中継エンドポイントへ転送する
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
        postUrl: typeof data?.url === "string" ? data.url : undefined,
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
        "X 投稿用の中継エンドポイントURLが未設定です。設定画面から中継プロキシ（Cloudflare Workers等）のURLを指定してください。",
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(
        `X 中継エンドポイントURLの形式が正しくありません: ${endpoint}`,
      );
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(
        "X 中継エンドポイントURLは http:// または https:// で指定してください。",
      );
    }

    return parsed.toString();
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
