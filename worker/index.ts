/**
 * poto Cloudflare Worker エントリポイント。
 * 静的アセット配信は `[assets]` に委ね、`/api/x/*` リクエストのみを処理して
 * X（旧Twitter）の OAuth 2.0 PKCE 認証・トークン自動更新・投稿中継を担う。
 *
 * 必要な Cloudflare Workers Secrets:
 * - `X_CLIENT_ID`（必須: X Developer Portal の OAuth 2.0 Client ID）
 * - `X_CLIENT_SECRET`（Confidential Client の場合に設定。16文字以上なら Cookie 暗号化にも利用可）
 * - `X_SESSION_SECRET`（Cookie 暗号化専用キー。最小 16 文字以上必須。`X_CLIENT_SECRET` 未設定時は必須）
 */

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

/** Worker バインディングおよびシークレット環境変数 */
export interface WorkerEnv {
  /** 静的アセットバインディング（`wrangler.toml` の `[assets]`） */
  ASSETS: AssetsBinding;
  /** X Developer Portal の OAuth 2.0 Client ID */
  X_CLIENT_ID?: string;
  /** X Developer Portal の OAuth 2.0 Client Secret（Confidential Client 用） */
  X_CLIENT_SECRET?: string;
  /** セッションCookie暗号化用の任意シークレット */
  X_SESSION_SECRET?: string;
}

interface PendingOAuthCookie {
  state: string;
  codeVerifier: string;
  targetId: string;
  returnTo: "onboarding" | "settings" | "compose";
}

interface XSessionCookie {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  userId?: string;
  username?: string;
  name?: string;
  targetId?: string;
}

class XTokenError extends Error {
  readonly status: number;
  readonly oauthError?: string;
  readonly isRevoked: boolean;

  constructor(
    message: string,
    status: number,
    oauthError?: string,
    isRevoked = false,
  ) {
    super(message);
    this.name = "XTokenError";
    this.status = status;
    this.oauthError = oauthError;
    this.isRevoked = isRevoked;
  }
}

class XApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "XApiError";
    this.status = status;
  }
}

interface XTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface XMeResponse {
  data?: {
    id?: string;
    username?: string;
    name?: string;
  };
}

interface XMediaUploadResponse {
  data?: {
    id?: string;
  };
  detail?: string;
  title?: string;
}

interface XTweetCreateResponse {
  data?: {
    id?: string;
  };
  detail?: string;
  title?: string;
}

const COOKIE_OAUTH_STATE = "poto_x_oauth";
const COOKIE_X_SESSION = "poto_x_session";
const X_OAUTH_SCOPES =
  "tweet.read tweet.write users.read media.write offline.access";

/** Cookie 暗号化シークレットの最小許可文字数 */
export const MIN_COOKIE_SECRET_LENGTH = 16;

/** フロントエンドからの CSRF 防御用カスタムヘッダ名・値 */
export const POTO_REQUEST_HEADER_NAME = "X-Poto-Request";
export const POTO_REQUEST_HEADER_VALUE = "1";

/** Worker 側で強制する X メディア添付の上限値 */
export const X_MAX_UPLOAD_FILES = 4;
export const X_MAX_SINGLE_FILE_BYTES = 5 * 1024 * 1024;
export const X_MAX_TOTAL_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_MULTIPART_BODY_BYTES = X_MAX_TOTAL_UPLOAD_BYTES + 1024 * 1024;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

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

function fromBase64Url(encoded: string): Uint8Array<ArrayBuffer> {
  const padded = encoded
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function createPkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(verifier),
  );
  return toBase64Url(new Uint8Array(digest));
}

/**
 * Cookie 暗号化用のシークレット材料を解決する。
 * 公開値である `X_CLIENT_ID` へのフォールバックは禁止し、
 * `X_SESSION_SECRET` または `X_CLIENT_SECRET`（最小 16 文字以上）のみ許可する。
 */
export function getCookieSecretMaterial(env: WorkerEnv): string | null {
  const sessionSecret = env.X_SESSION_SECRET?.trim() ?? "";
  if (sessionSecret.length > 0) {
    return sessionSecret.length >= MIN_COOKIE_SECRET_LENGTH
      ? sessionSecret
      : null;
  }

  const clientSecret = env.X_CLIENT_SECRET?.trim() ?? "";
  if (clientSecret.length >= MIN_COOKIE_SECRET_LENGTH) {
    return clientSecret;
  }

  return null;
}

async function deriveAesKey(secretMaterial: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`poto-x-cookie-v1:${secretMaterial}`),
  );
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptJson(
  payload: unknown,
  secretMaterial: string,
): Promise<string> {
  const key = await deriveAesKey(secretMaterial);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext),
  );

  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv, 0);
  combined.set(encrypted, iv.length);
  return toBase64Url(combined);
}

export async function decryptJson<T>(
  encoded: string,
  secretMaterial: string,
): Promise<T | null> {
  if (!encoded || !secretMaterial) {
    return null;
  }

  try {
    const combined = fromBase64Url(encoded);
    if (combined.length <= 12) {
      return null;
    }

    const iv = new Uint8Array(combined.subarray(0, 12));
    const ciphertext = new Uint8Array(combined.subarray(12));
    const key = await deriveAesKey(secretMaterial);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext,
    );
    return JSON.parse(textDecoder.decode(decrypted)) as T;
  } catch {
    return null;
  }
}

/**
 * `Cookie` ヘッダを先勝ち（first-match-wins）でパースする。
 * RFC 6265 §5.4 により最も具体的なホスト・パスの Cookie が先頭に配置されるため、
 * 同名 Cookie の後勝ち上書きによる兄弟サブドメイン Cookie Shadowing を防止する。
 */
export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("Cookie");
  if (!header) {
    return Object.create(null) as Record<string, string>;
  }

  const cookies = Object.create(null) as Record<string, string>;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const name = part.slice(0, index).trim();
    if (!name || Object.prototype.hasOwnProperty.call(cookies, name)) {
      continue;
    }
    const value = part.slice(index + 1).trim();
    cookies[name] = value;
  }
  return cookies;
}

function buildCookieHeader(
  name: string,
  value: string,
  options: { maxAge: number; secure: boolean },
): string {
  const parts = [
    `${name}=${value}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/api/x",
    `Max-Age=${options.maxAge}`,
  ];
  if (options.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function buildClearSessionCookieHeader(secure: boolean): string {
  return buildCookieHeader(COOKIE_X_SESSION, "", { maxAge: 0, secure });
}

function applyApiSecurityHeaders(headers: Headers): Headers {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "no-store");
  headers.set("Pragma", "no-cache");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'",
  );
  return headers;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Headers,
): Response {
  const headers = applyApiSecurityHeaders(new Headers(extraHeaders));
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function redirectToApp(
  origin: string,
  params: Record<string, string>,
  extraHeaders?: Headers,
): Response {
  const target = new URL("/", origin);
  for (const [key, value] of Object.entries(params)) {
    if (value) {
      target.searchParams.set(key, value);
    }
  }
  const headers = applyApiSecurityHeaders(new Headers(extraHeaders));
  headers.set("Location", target.toString());
  return new Response(null, { status: 302, headers });
}

function sanitizeReturnTo(
  raw: string | null,
): "onboarding" | "settings" | "compose" {
  if (raw === "onboarding" || raw === "settings") {
    return raw;
  }
  return "compose";
}

function buildTokenHeaders(env: WorkerEnv): Headers {
  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
  });
  const clientId = env.X_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.X_CLIENT_SECRET?.trim() ?? "";
  if (clientId && clientSecret) {
    headers.set(
      "Authorization",
      `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
    );
  }
  return headers;
}

async function requestXToken(
  env: WorkerEnv,
  formParams: Record<string, string>,
): Promise<XTokenResponse> {
  const body = new URLSearchParams(formParams);
  const clientId = env.X_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.X_CLIENT_SECRET?.trim() ?? "";
  // Public Client の場合は client_id をフォームボディへ含める
  if (clientId && !clientSecret) {
    body.set("client_id", clientId);
  }

  const response = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: buildTokenHeaders(env),
    body,
  });

  const data = (await response.json().catch(() => ({}))) as XTokenResponse;
  if (!response.ok || !data.access_token) {
    const detail =
      data.error_description || data.error || `HTTP ${response.status}`;
    const lowerError = (data.error ?? "").toLowerCase();
    const isRevoked =
      response.status === 401 ||
      (response.status === 400 &&
        (lowerError === "invalid_grant" ||
          lowerError === "invalid_token" ||
          lowerError === "unauthorized_client"));
    throw new XTokenError(
      `X OAuth トークン取得に失敗しました (${detail})`,
      response.status,
      data.error,
      isRevoked,
    );
  }
  return data;
}

async function fetchXProfile(
  accessToken: string,
): Promise<{ id?: string; username?: string; name?: string }> {
  const response = await fetch("https://api.x.com/2/users/me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    return {};
  }

  const data = (await response.json().catch(() => ({}))) as XMeResponse;
  return {
    id: data.data?.id,
    username: data.data?.username,
    name: data.data?.name,
  };
}

function resolveMediaCategory(file: File): string {
  const lowerType = file.type.toLowerCase();
  if (lowerType === "image/gif") {
    return "tweet_gif";
  }
  if (lowerType.startsWith("video/")) {
    return "tweet_video";
  }
  return "tweet_image";
}

async function uploadMediaToX(
  accessToken: string,
  file: File,
): Promise<string> {
  const formData = new FormData();
  formData.append("media", file, file.name);
  formData.append("media_category", resolveMediaCategory(file));

  const response = await fetch("https://api.x.com/2/media/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: formData,
  });

  const data = (await response
    .json()
    .catch(() => ({}))) as XMediaUploadResponse;
  const mediaId = data.data?.id;
  if (!response.ok || !mediaId) {
    const detail = data.detail || data.title || `HTTP ${response.status}`;
    throw new XApiError(
      `X へのメディア「${file.name}」アップロードに失敗しました (${detail})`,
      response.status || 502,
    );
  }
  return mediaId;
}

/** セッションが有効（未期限切れ、またはリフレッシュトークン保持）かを判定する */
export function isSessionUsable(
  session: XSessionCookie | null,
  now = Date.now(),
): session is XSessionCookie {
  if (!session?.accessToken) {
    return false;
  }
  if (now >= session.expiresAt && !session.refreshToken) {
    return false;
  }
  return true;
}

function extractOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === "null" ? null : parsed.origin;
  } catch {
    return null;
  }
}

/**
 * 状態変更を行う POST リクエストが同一オリジン由来かつカスタムヘッダ付きであることを検証する。
 * - `Origin` が存在する場合は `url.origin` と厳密一致必須。
 * - `Origin` 欠落時は `Referer` のオリジン一致を必須とし、両方欠落は拒否する。
 * - `Sec-Fetch-Site` が付与されている場合は `"same-origin"` のみ許可する。
 * - カスタムヘッダ `X-Poto-Request: 1` を必須検証する。
 */
export function isSameOriginPost(request: Request, url: URL): boolean {
  const origin = request.headers.get("Origin");
  if (origin !== null) {
    if (origin === "null" || origin !== url.origin) {
      return false;
    }
  } else {
    const referer = request.headers.get("Referer");
    if (!referer) {
      return false;
    }
    const refererOrigin = extractOrigin(referer);
    if (!refererOrigin || refererOrigin !== url.origin) {
      return false;
    }
  }

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }

  if (
    request.headers.get(POTO_REQUEST_HEADER_NAME) !== POTO_REQUEST_HEADER_VALUE
  ) {
    return false;
  }

  return true;
}

/**
 * Worker 側で添付ファイルの枚数・単一サイズ・合計サイズの上限を検証する。
 * @param files アップロードされた添付ファイル一覧
 */
export function validateXUploadFiles(
  files: readonly File[],
): { ok: true } | { ok: false; status: 400 | 413; error: string } {
  if (files.length > X_MAX_UPLOAD_FILES) {
    return {
      ok: false,
      status: 400,
      error: `X へ一度に添付できるメディアは最大 ${X_MAX_UPLOAD_FILES} 枚までです（現在 ${files.length} 枚）。`,
    };
  }

  let totalBytes = 0;
  for (const file of files) {
    if (file.size > X_MAX_SINGLE_FILE_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `添付ファイル「${file.name}」のサイズが単一ファイル上限（5MB）を超えています。`,
      };
    }
    totalBytes += file.size;
  }

  if (totalBytes > X_MAX_TOTAL_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "添付ファイルの合計サイズが上限（20MB）を超えています。",
    };
  }

  return { ok: true };
}

async function handleSession(
  request: Request,
  url: URL,
  env: WorkerEnv,
): Promise<Response> {
  const configured = Boolean(env.X_CLIENT_ID?.trim());
  const secret = getCookieSecretMaterial(env);
  if (!configured && !secret) {
    return jsonResponse({ configured: false, connected: false });
  }
  if (!secret) {
    return jsonResponse(
      {
        configured: false,
        connected: false,
        error:
          "Cloudflare Workers に有効な Cookie 暗号化シークレット（X_SESSION_SECRET または X_CLIENT_SECRET、最小 16 文字以上）が設定されていません。",
      },
      500,
    );
  }
  if (!configured) {
    return jsonResponse({ configured: false, connected: false });
  }

  const cookies = parseCookies(request);
  const rawSessionCookie = cookies[COOKIE_X_SESSION] ?? "";
  const session = await decryptJson<XSessionCookie>(rawSessionCookie, secret);

  if (!isSessionUsable(session)) {
    const headers = new Headers();
    if (rawSessionCookie) {
      headers.append(
        "Set-Cookie",
        buildClearSessionCookieHeader(url.protocol === "https:"),
      );
    }
    return jsonResponse({ configured: true, connected: false }, 200, headers);
  }

  return jsonResponse({
    configured: true,
    connected: true,
    username: session.username,
    name: session.name,
    targetId: session.targetId,
  });
}

async function handleAuthStart(url: URL, env: WorkerEnv): Promise<Response> {
  const clientId = env.X_CLIENT_ID?.trim() ?? "";
  const secret = getCookieSecretMaterial(env);
  const targetId = url.searchParams.get("targetId") ?? "";
  const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"));

  if (!secret || !clientId) {
    return jsonResponse(
      {
        error:
          "X OAuth のサーバー構成が不完全です（X_CLIENT_ID および 16 文字以上の X_SESSION_SECRET / X_CLIENT_SECRET が必要です）。",
      },
      500,
    );
  }

  const state = randomBase64Url(24);
  const codeVerifier = randomBase64Url(48);
  const codeChallenge = await createPkceChallenge(codeVerifier);
  const redirectUri = `${url.origin}/api/x/callback`;

  const pending: PendingOAuthCookie = {
    state,
    codeVerifier,
    targetId,
    returnTo,
  };
  const encryptedPending = await encryptJson(pending, secret);

  const authorizeUrl = new URL("https://x.com/i/oauth2/authorize");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", X_OAUTH_SCOPES);
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const headers = applyApiSecurityHeaders(new Headers());
  headers.set("Location", authorizeUrl.toString());
  headers.append(
    "Set-Cookie",
    buildCookieHeader(COOKIE_OAUTH_STATE, encryptedPending, {
      maxAge: 600,
      secure: url.protocol === "https:",
    }),
  );

  return new Response(null, { status: 302, headers });
}

async function handleAuthCallback(
  request: Request,
  url: URL,
  env: WorkerEnv,
): Promise<Response> {
  const secret = getCookieSecretMaterial(env);
  if (!secret || !env.X_CLIENT_ID?.trim()) {
    return jsonResponse(
      {
        error:
          "X OAuth のサーバー構成が不完全です（X_CLIENT_ID および 16 文字以上の X_SESSION_SECRET / X_CLIENT_SECRET が必要です）。",
      },
      500,
    );
  }
  const isSecure = url.protocol === "https:";
  const clearOAuthCookie = buildCookieHeader(COOKIE_OAUTH_STATE, "", {
    maxAge: 0,
    secure: isSecure,
  });

  const cookies = parseCookies(request);
  const pending = await decryptJson<PendingOAuthCookie>(
    cookies[COOKIE_OAUTH_STATE] ?? "",
    secret,
  );
  const returnTo = pending?.returnTo ?? "compose";

  const headers = new Headers();
  headers.append("Set-Cookie", clearOAuthCookie);

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const description = url.searchParams.get("error_description") || oauthError;
    return redirectToApp(
      url.origin,
      {
        x_oauth_error: `X 認証がキャンセルまたは拒否されました (${description})`,
        returnTo,
      },
      headers,
    );
  }

  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";

  if (!pending || !code || !state || state !== pending.state) {
    return redirectToApp(
      url.origin,
      {
        x_oauth_error:
          "X OAuth セッション検証に失敗しました。もう一度ログインをお試しください。",
        returnTo,
      },
      headers,
    );
  }

  try {
    const tokenData = await requestXToken(env, {
      grant_type: "authorization_code",
      code,
      redirect_uri: `${url.origin}/api/x/callback`,
      code_verifier: pending.codeVerifier,
    });

    const accessToken = tokenData.access_token ?? "";
    const expiresInSec =
      typeof tokenData.expires_in === "number" ? tokenData.expires_in : 7200;
    const profile = await fetchXProfile(accessToken);

    const session: XSessionCookie = {
      accessToken,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      userId: profile.id,
      username: profile.username,
      name: profile.name,
      targetId: pending.targetId.trim() || undefined,
    };

    const encryptedSession = await encryptJson(session, secret);
    headers.append(
      "Set-Cookie",
      buildCookieHeader(COOKIE_X_SESSION, encryptedSession, {
        maxAge: 60 * 60 * 24 * 30,
        secure: isSecure,
      }),
    );

    return redirectToApp(
      url.origin,
      {
        x_oauth: "ok",
        targetId: pending.targetId,
        username: profile.username ?? "",
        returnTo,
      },
      headers,
    );
  } catch (error: unknown) {
    return redirectToApp(
      url.origin,
      {
        x_oauth_error:
          error instanceof Error
            ? error.message
            : "X OAuth 認証に失敗しました。",
        returnTo,
      },
      headers,
    );
  }
}

function handleLogout(request: Request, url: URL): Response {
  if (!isSameOriginPost(request, url)) {
    return jsonResponse({ error: "不正なオリジンからのリクエストです。" }, 403);
  }
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    buildCookieHeader(COOKIE_X_SESSION, "", {
      maxAge: 0,
      secure: url.protocol === "https:",
    }),
  );
  return jsonResponse({ ok: true }, 200, headers);
}

function normalizeHandleForCompare(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^@+/, "").toLowerCase();
}

async function handlePost(
  request: Request,
  url: URL,
  env: WorkerEnv,
): Promise<Response> {
  if (!isSameOriginPost(request, url)) {
    return jsonResponse({ error: "不正なオリジンからのリクエストです。" }, 403);
  }

  const secret = getCookieSecretMaterial(env);
  if (!env.X_CLIENT_ID?.trim() || !secret) {
    return jsonResponse(
      {
        error:
          "Cloudflare Workers に X_CLIENT_ID または有効な Cookie 暗号化シークレット（X_SESSION_SECRET / X_CLIENT_SECRET、最小 16 文字以上）が設定されていません。",
      },
      500,
    );
  }

  const isSecure = url.protocol === "https:";
  const cookies = parseCookies(request);
  const rawSessionCookie = cookies[COOKIE_X_SESSION] ?? "";
  let session = await decryptJson<XSessionCookie>(rawSessionCookie, secret);

  if (!isSessionUsable(session)) {
    const clearHeaders = new Headers();
    if (rawSessionCookie) {
      clearHeaders.append(
        "Set-Cookie",
        buildClearSessionCookieHeader(isSecure),
      );
    }
    return jsonResponse(
      {
        error:
          "X アカウントが未連携またはセッション期限切れです。設定画面または初回セットアップから「Xでログイン」を実行してください。",
      },
      401,
      clearHeaders,
    );
  }

  // 回転式 Refresh Token を消費する前に、サイズ上限・FormData ペイロード・アカウント紐づけを厳格検証する
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_MULTIPART_BODY_BYTES
    ) {
      return jsonResponse(
        { error: "送信データの合計サイズが上限（20MB）を超えています。" },
        413,
      );
    }
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse(
      { error: "multipart/form-data の読み取りに失敗しました。" },
      400,
    );
  }

  const rawText = formData.get("text");
  const text = typeof rawText === "string" ? rawText : "";
  const files = formData
    .getAll("files")
    .filter((entry): entry is File => entry instanceof File);

  if (text.trim().length === 0 && files.length === 0) {
    return jsonResponse(
      { error: "投稿する本文または添付ファイルがありません。" },
      400,
    );
  }

  const fileValidation = validateXUploadFiles(files);
  if (!fileValidation.ok) {
    return jsonResponse({ error: fileValidation.error }, fileValidation.status);
  }

  // 複数 X ターゲット登録時の誤アカウント投稿を防ぐため、ターゲットID・ハンドルを照合する
  const rawRequestedTargetId = formData.get("targetId");
  const requestedTargetId =
    typeof rawRequestedTargetId === "string" ? rawRequestedTargetId.trim() : "";
  if (
    requestedTargetId &&
    session.targetId &&
    requestedTargetId !== session.targetId
  ) {
    return jsonResponse(
      {
        error:
          "現在ログイン中の X セッションは別の投稿先ターゲットに紐づいています。対象アカウントで再ログインしてから投稿してください。",
      },
      409,
    );
  }

  const rawExpectedUsername = formData.get("expectedUsername");
  const expectedUsername =
    typeof rawExpectedUsername === "string"
      ? normalizeHandleForCompare(rawExpectedUsername)
      : "";
  const sessionUsername = normalizeHandleForCompare(session.username);
  if (
    expectedUsername &&
    sessionUsername &&
    expectedUsername !== sessionUsername
  ) {
    return jsonResponse(
      {
        error: `ログイン中の X アカウント（@${session.username}）が送信先設定（@${rawExpectedUsername?.toString().trim().replace(/^@+/, "")}）と一致しないため投稿を中止しました。`,
      },
      409,
    );
  }

  const responseHeaders = new Headers();

  // ペイロード・アカウント検証通過後に、有効期限が1分以内に迫っている場合のみ refresh_token を更新する
  if (session.refreshToken && Date.now() >= session.expiresAt - 60_000) {
    try {
      const refreshed = await requestXToken(env, {
        grant_type: "refresh_token",
        refresh_token: session.refreshToken,
      });

      const expiresInSec =
        typeof refreshed.expires_in === "number" ? refreshed.expires_in : 7200;
      session = {
        ...session,
        accessToken: refreshed.access_token ?? session.accessToken,
        refreshToken: refreshed.refresh_token ?? session.refreshToken,
        expiresAt: Date.now() + expiresInSec * 1000,
      };

      const encrypted = await encryptJson(session, secret);
      responseHeaders.append(
        "Set-Cookie",
        buildCookieHeader(COOKIE_X_SESSION, encrypted, {
          maxAge: 60 * 60 * 24 * 30,
          secure: isSecure,
        }),
      );
    } catch (error: unknown) {
      const isRevoked = error instanceof XTokenError ? error.isRevoked : false;
      if (isRevoked) {
        const clearHeaders = new Headers();
        clearHeaders.append(
          "Set-Cookie",
          buildClearSessionCookieHeader(isSecure),
        );
        return jsonResponse(
          {
            error:
              error instanceof Error
                ? `${error.message}（再度「Xでログイン」してください）`
                : "X セッションが失効しました。再度ログインしてください。",
          },
          401,
          clearHeaders,
        );
      }

      return jsonResponse(
        {
          error:
            error instanceof Error
              ? `${error.message}（時間をおいて再試行するか、再度「Xでログイン」してください）`
              : "X トークンの更新中に一時的なエラーが発生しました。",
        },
        502,
      );
    }
  }

  try {
    const mediaIds: string[] = [];
    for (const file of files) {
      const mediaId = await uploadMediaToX(session.accessToken, file);
      mediaIds.push(mediaId);
    }

    const tweetPayload: {
      text?: string;
      media?: { media_ids: string[] };
    } = {};

    if (text.trim().length > 0) {
      tweetPayload.text = text;
    }
    if (mediaIds.length > 0) {
      tweetPayload.media = { media_ids: mediaIds };
    }

    const tweetResponse = await fetch("https://api.x.com/2/tweets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(tweetPayload),
    });

    const tweetData = (await tweetResponse
      .json()
      .catch(() => ({}))) as XTweetCreateResponse;
    const tweetId = tweetData.data?.id;

    if (!tweetResponse.ok || !tweetId) {
      const detail =
        tweetData.detail || tweetData.title || `HTTP ${tweetResponse.status}`;
      if (tweetResponse.status === 401) {
        // 回復不能な 401（失効）時は失効済み Cookie を確実にクリアする
        responseHeaders.set(
          "Set-Cookie",
          buildClearSessionCookieHeader(isSecure),
        );
        return jsonResponse(
          {
            error: `X セッションが失効しました (${detail})。再度「Xでログイン」してください。`,
          },
          401,
          responseHeaders,
        );
      }
      return jsonResponse(
        { error: `X へのポスト作成に失敗しました (${detail})` },
        tweetResponse.status || 502,
        responseHeaders,
      );
    }

    const tweetUrl = session.username
      ? `https://x.com/${encodeURIComponent(session.username)}/status/${encodeURIComponent(tweetId)}`
      : `https://x.com/i/web/status/${encodeURIComponent(tweetId)}`;

    return jsonResponse({ id: tweetId, url: tweetUrl }, 200, responseHeaders);
  } catch (error: unknown) {
    if (error instanceof XApiError && error.status === 401) {
      responseHeaders.set(
        "Set-Cookie",
        buildClearSessionCookieHeader(isSecure),
      );
      return jsonResponse(
        {
          error: `${error.message}（再度「Xでログイン」してください）`,
        },
        401,
        responseHeaders,
      );
    }
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : "X への投稿中にエラーが発生しました。",
      },
      502,
      responseHeaders,
    );
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/x/session" && request.method === "GET") {
      return handleSession(request, url, env);
    }

    if (url.pathname === "/api/x/auth" && request.method === "GET") {
      return handleAuthStart(url, env);
    }

    if (url.pathname === "/api/x/callback" && request.method === "GET") {
      return handleAuthCallback(request, url, env);
    }

    if (url.pathname === "/api/x/logout" && request.method === "POST") {
      return handleLogout(request, url);
    }

    if (url.pathname === "/api/x/post" && request.method === "POST") {
      return handlePost(request, url, env);
    }

    return env.ASSETS.fetch(request);
  },
};
