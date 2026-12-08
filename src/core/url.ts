const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/;
const SCHEME_PREFIX_PATTERN = /^[a-z][a-z0-9+.-]*:/i;
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const NUMERIC_LABEL_PATTERN = /^(?:\d+|0x[0-9a-f]+|0[0-7]+)$/i;

/**
 * 外部由来 URL（SNS 投稿リンク等）が安全な `http:` / `https:` URL か検証し、
 * 正規化済み URL 文字列を返す。
 * `javascript:` / `vbscript:` / `data:` / プロトコル相対 (`//`) / 認証情報付き / 制御文字を含む URL は `undefined` で拒否する。
 * @param rawUrl 検証対象の外部 URL
 */
export function sanitizeExternalHttpUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== "string") {
    return undefined;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }

  if (
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return undefined;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return undefined;
  }

  if (!parsed.hostname) {
    return undefined;
  }

  return parsed.toString();
}

function parseIpv4Octets(
  host: string,
): [number, number, number, number] | null {
  const match = IPV4_PATTERN.exec(host);
  if (!match) {
    return null;
  }
  const octets = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  ];
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

/**
 * IPv4 アドレスの 4 オクテットがプライベート・ループバック・予約帯域など
 * SSRF リスクのある禁止帯域かどうかを判定する。
 */
export function isDisallowedIpv4Octets(
  octets: [number, number, number, number],
): boolean {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("This network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (ループバック)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (リンクローカル / クラウドメタデータ)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF Protocol Assignments)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 (6to4 Relay Anycast)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 マルチキャスト・予約・ブロードキャスト
  return false;
}

function parseIpv6Groups(rawAddress: string): number[] | null {
  let addr = rawAddress;
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const ipv4 = parseIpv4Octets(addr.slice(lastColon + 1));
    if (!ipv4) {
      return null;
    }
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) {
      return [];
    }
    const items = segment.split(":");
    const parsed: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/i.test(item)) {
        return null;
      }
      parsed.push(Number.parseInt(item, 16));
    }
    return parsed;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseSegment(doubleColonParts[0]);
  const tail = parseSegment(doubleColonParts[1]);
  if (!head || !tail || head.length + tail.length > 7) {
    return null;
  }

  const zeros = new Array<number>(8 - head.length - tail.length).fill(0);
  return [...head, ...zeros, ...tail];
}

/**
 * IPv6 アドレスがループバック・ULA・リンクローカル・IPv4 射影/変換/トンネリング帯域など
 * SSRF リスクのある禁止帯域かどうかを判定する。
 */
export function isDisallowedIpv6(address: string): boolean {
  if (address.includes("%")) {
    return true;
  }

  const groups = parseIpv6Groups(address);
  if (!groups) {
    return true;
  }

  // 未指定 (::/128)・ループバック (::1/128)・IPv4-compatible (::/96)
  if (groups.slice(0, 6).every((g) => g === 0)) {
    return true;
  }

  // IPv4-mapped (::ffff:0:0/96)
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return true;
  }

  // IPv4-translated / SIIT (::ffff:0:0:0/96)
  if (
    groups.slice(0, 4).every((g) => g === 0) &&
    groups[4] === 0xffff &&
    groups[5] === 0
  ) {
    return true;
  }

  // NAT64 Well-Known Prefix (64:ff9b::/96)
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    return true;
  }

  // NAT64 Local-Use Prefix (64:ff9b:1::/48)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) {
    return true;
  }

  // Discard-Only (100::/64)
  if (
    groups[0] === 0x0100 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0
  ) {
    return true;
  }

  const first = groups[0];
  const second = groups[1];

  // Teredo (2001::/32)
  if (first === 0x2001 && second === 0x0000) return true;
  // Benchmarking (2001:2::/48)
  if (first === 0x2001 && second === 0x0002 && groups[2] === 0) return true;
  // ORCHID / IETF Protocol Assignments (2001:10::/28, 2001:20::/28)
  if (
    first === 0x2001 &&
    ((second & 0xfff0) === 0x0010 || (second & 0xfff0) === 0x0020)
  ) {
    return true;
  }
  // Documentation (2001:db8::/32)
  if (first === 0x2001 && second === 0x0db8) return true;
  // 6to4 (2002::/16)
  if (first === 0x2002) return true;

  if ((first & 0xfe00) === 0xfc00) return true; // ユニークローカル (fc00::/7)
  if ((first & 0xffc0) === 0xfe80) return true; // リンクローカル (fe80::/10)
  if ((first & 0xffc0) === 0xfec0) return true; // 旧サイトローカル (fec0::/10)
  if ((first & 0xff00) === 0xff00) return true; // マルチキャスト (ff00::/8)

  return false;
}

/**
 * 外部通信先のホスト名がローカル・プライベートネットワーク・予約 IP 等の禁止宛先かどうかを判定する。
 * @param hostname URL のホスト名
 */
export function isDisallowedRemoteHost(hostname: string): boolean {
  const trimmed = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!trimmed) {
    return true;
  }

  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;

  if (unbracketed.includes("%")) {
    return true;
  }

  const host = unbracketed;

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "local" ||
    host.endsWith(".local") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".corp") ||
    host.endsWith(".intranet") ||
    host === "ip6-localhost" ||
    host === "ip6-loopback"
  ) {
    return true;
  }

  if (host.includes(":")) {
    return isDisallowedIpv6(host);
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) {
    return isDisallowedIpv4Octets(ipv4);
  }

  // 単一ラベル（例: intranet / metadata）および数値バイパス表記（10進整数/16進/8進等）を拒否
  const labels = host.split(".");
  if (labels.length < 2 || labels.every((l) => NUMERIC_LABEL_PATTERN.test(l))) {
    return true;
  }

  return false;
}

/**
 * リモート SNS インスタンス URL（Misskey / Mastodon）を検証し、`https://host` 形式のオリジン文字列へ正規化する。
 * - `https:` のみ許可（平文 `http:` やその他スキームは拒否。スキーム省略時は `https://` を補完）
 * - 認証情報付き URL およびローカル・プライベートネットワーク宛て（SSRF リスク）を拒否
 * @param endpoint ユーザー入力のインスタンス URL
 * @param serviceLabel エラーメッセージ用のラベル（例: `"MastodonインスタンスURL"`）
 */
export function normalizeSecureRemoteOrigin(
  endpoint: string,
  serviceLabel: string,
): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new Error(`${serviceLabel}を入力してください。`);
  }

  if (
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    throw new Error(`${serviceLabel}の形式が正しくありません: ${endpoint}`);
  }

  const withProtocol = SCHEME_PREFIX_PATTERN.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error(`${serviceLabel}の形式が正しくありません: ${endpoint}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`${serviceLabel}は https:// で指定してください。`);
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(
      `認証情報（ユーザー名・パスワード）を含む${serviceLabel}は指定できません。`,
    );
  }

  if (isDisallowedRemoteHost(parsed.hostname)) {
    throw new Error(
      `ローカルまたはプライベートネットワーク宛ての${serviceLabel}はセキュリティ上指定できません。`,
    );
  }

  return parsed.origin;
}

/**
 * パス付きのリモート HTTPS エンドポイント URL（X 外部中継 URL・NG ワード購読 URL）を検証し、
 * 正規化済み URL 文字列を返す。
 * @param rawUrl 入力 URL
 * @param label エラーメッセージ用のラベル
 */
export function normalizeSecureRemoteEndpoint(
  rawUrl: string,
  label: string,
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error(`${label}を入力してください。`);
  }

  if (
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    throw new Error(`${label}の形式が正しくありません: ${rawUrl}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label}の形式が正しくありません: ${rawUrl}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`${label}は https:// で指定してください。`);
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(
      `認証情報（ユーザー名・パスワード）を含む${label}は指定できません。`,
    );
  }

  if (isDisallowedRemoteHost(parsed.hostname)) {
    throw new Error(
      `ローカルまたはプライベートネットワーク宛ての${label}はセキュリティ上指定できません。`,
    );
  }

  return parsed.toString();
}
