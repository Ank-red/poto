/**
 * poto Cloudflare Worker エントリポイント。
 * 静的アセット配信は `[assets]` に委ね、`/api/x/*` リクエストのみを処理して
 * X（旧Twitter）の OAuth 2.0 PKCE 認証・トークン自動更新・投稿中継を担う。
 *
 * 必要な Cloudflare Workers Secrets:
 * - `X_CLIENT_ID`（必須: X Developer Portal の OAuth 2.0 Client ID）
 * - `X_CLIENT_SECRET`（Confidential Client の場合に設定）
 * - `X_SESSION_SECRET`（任意: Cookie 暗号化専用キー。未設定時は X_CLIENT_SECRET / X_CLIENT_ID から導出）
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
  username?: string;
  name?: string;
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

function getCookieSecretMaterial(env: WorkerEnv): string {
  return (
    env.X_SESSION_SECRET?.trim() ||
    env.X_CLIENT_SECRET?.trim() ||
    env.X_CLIENT_ID?.trim() ||
    ""
  );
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

function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("Cookie");
  if (!header) {
    return {};
  }

  const cookies: Record<string, string> = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const name = part.slice(0, index).trim();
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

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Headers,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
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
  const headers = new Headers(extraHeaders);
  headers.set("Location", target.toString());
  headers.set("Cache-Control", "no-store");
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
    throw new Error(`X OAuth トークン取得に失敗しました (${detail})`);
  }
  return data;
}

async function fetchXProfile(
  accessToken: string,
): Promise<{ username?: string; name?: string }> {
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
    throw new Error(
      `X へのメディア「${file.name}」アップロードに失敗しました (${detail})`,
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

/** 状態変更を行う POST リクエストが同一オリジン由来であることを検証する */
export function isSameOriginPost(request: Request, url: URL): boolean {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return false;
  }
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (
    fetchSite &&
    fetchSite !== "same-origin" &&
    fetchSite !== "same-site" &&
    fetchSite !== "none"
  ) {
    return false;
  }
  return true;
}

async function handleSession(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const configured = Boolean(env.X_CLIENT_ID?.trim());
  const secret = getCookieSecretMaterial(env);
  if (!configured || !secret) {
    return jsonResponse({ configured: false, connected: false });
  }

  const cookies = parseCookies(request);
  const session = await decryptJson<XSessionCookie>(
    cookies[COOKIE_X_SESSION] ?? "",
    secret,
  );

  if (!isSessionUsable(session)) {
    return jsonResponse({ configured: true, connected: false });
  }

  return jsonResponse({
    configured: true,
    connected: true,
    username: session.username,
    name: session.name,
  });
}

async function handleAuthStart(url: URL, env: WorkerEnv): Promise<Response> {
  const clientId = env.X_CLIENT_ID?.trim() ?? "";
  const secret = getCookieSecretMaterial(env);
  const targetId = url.searchParams.get("targetId") ?? "";
  const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"));

  if (!clientId || !secret) {
    return redirectToApp(url.origin, {
      x_oauth_error: "X_CLIENT_ID が Cloudflare Workers に未設定です。",
      returnTo,
    });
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

  const headers = new Headers();
  headers.set("Location", authorizeUrl.toString());
  headers.set("Cache-Control", "no-store");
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
      username: profile.username,
      name: profile.name,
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
          "Cloudflare Workers に X_CLIENT_ID が設定されていません。設定ガイドを確認してください。",
      },
      503,
    );
  }

  const cookies = parseCookies(request);
  let session = await decryptJson<XSessionCookie>(
    cookies[COOKIE_X_SESSION] ?? "",
    secret,
  );

  if (!isSessionUsable(session)) {
    return jsonResponse(
      {
        error:
          "X アカウントが未連携またはセッション期限切れです。設定画面または初回セットアップから「Xでログイン」を実行してください。",
      },
      401,
    );
  }

  const responseHeaders = new Headers();

  // 有効期限が1分以内に迫っている場合は refresh_token で自動更新する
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
          secure: url.protocol === "https:",
        }),
      );
    } catch (error: unknown) {
      return jsonResponse(
        {
          error:
            error instanceof Error
              ? `${error.message}（再度「Xでログイン」してください）`
              : "X トークンの更新に失敗しました。再度ログインしてください。",
        },
        401,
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
      responseHeaders,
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
      responseHeaders,
    );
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
      return jsonResponse(
        { error: `X へのポスト作成に失敗しました (${detail})` },
        tweetResponse.status || 502,
        responseHeaders,
      );
    }

    const tweetUrl = session.username
      ? `https://x.com/${session.username}/status/${tweetId}`
      : `https://x.com/i/web/status/${tweetId}`;

    return jsonResponse({ id: tweetId, url: tweetUrl }, 200, responseHeaders);
  } catch (error: unknown) {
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
      return handleSession(request, env);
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
