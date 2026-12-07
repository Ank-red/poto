import type {
  CachedNgWordList,
  NgWordCheckResult,
  NgWordHighlightSegment,
  NgWordMatch,
  NgWordSettings,
  NgWordSubscription,
} from "../types";
import {
  AhoCorasickAutomaton,
  buildNormalizedIndexMap,
  MAX_AUTOMATON_PATTERNS,
  MAX_PATTERN_LENGTH,
  normalizeNgWordText,
} from "./ahoCorasick";

export { normalizeNgWordText };

/** 購読辞書ファイルの最大取得バイト数（2MB） */
export const MAX_SUBSCRIPTION_BYTES = 2 * 1024 * 1024;

/** 購読・照合辞書あたりの最大登録語数（50,000語） */
export const MAX_SUBSCRIPTION_WORDS = MAX_AUTOMATON_PATTERNS;

/** 1語あたりの最大文字数（128文字） */
export const MAX_NG_WORD_LENGTH = MAX_PATTERN_LENGTH;

/** 購読辞書フェッチのタイムアウト時間（10秒） */
export const SUBSCRIPTION_FETCH_TIMEOUT_MS = 10_000;

/** 既定で購読プリセットとして提供する共有公開NGワードリスト一覧（すべてデフォルトON） */
export const DEFAULT_NG_WORD_PRESETS: readonly NgWordSubscription[] = [
  {
    id: "preset-mosasom-ja-offensive",
    name: "MosasoM/inappropriate-words-ja（攻撃・差別表現）",
    url: "https://raw.githubusercontent.com/MosasoM/inappropriate-words-ja/master/offensive.txt",
    license: "MIT",
    enabled: true,
    isPreset: true,
  },
  {
    id: "preset-mosasom-ja-sexual",
    name: "MosasoM/inappropriate-words-ja（性的不適切表現）",
    url: "https://raw.githubusercontent.com/MosasoM/inappropriate-words-ja/master/Sexual.txt",
    license: "MIT",
    enabled: true,
    isPreset: true,
  },
  {
    id: "preset-censor-text-en",
    name: "censor-text/profanity-list（英語不適切表現）",
    url: "https://raw.githubusercontent.com/censor-text/profanity-list/main/list/en.txt",
    license: "Unlicense",
    enabled: true,
    isPreset: true,
  },
];

/** 辞書同期（1購読分）の実行結果 */
export interface NgWordSyncItemResult {
  /** 対象購読ID */
  id: string;
  /** 対象表示名 */
  name: string;
  /** 取得または304維持に成功したか */
  ok: boolean;
  /** 304 Not Modified でキャッシュ再利用されたか */
  notModified?: boolean;
  /** キャッシュに格納された語数 */
  wordCount: number;
  /** 更新されたキャッシュレコード（成功時） */
  cached?: CachedNgWordList;
  /** 失敗時のエラーメッセージ */
  error?: string;
}

/** IndexedDB キャッシュ永続化のための最小インターフェース（テスト容易性確保） */
export interface NgWordCacheRepository {
  loadNgWordLists(): Promise<CachedNgWordList[]>;
  saveNgWordList(record: CachedNgWordList): Promise<void>;
}

const ASCII_WORD_PATTERN = /^[a-z0-9]+$/;
const ASCII_ALNUM_PATTERN = /[a-z0-9]/;
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const NUMERIC_LABEL_PATTERN = /^(?:\d+|0x[0-9a-f]+|0[0-7]+)$/i;

/**
 * 単語リストの項目をトリム・空要素除去・文字数上限(128文字)・語数上限(50,000語)・重複排除して整える。
 * @param words 元の単語配列
 */
export function sanitizeWordList(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > MAX_NG_WORD_LENGTH) {
      continue;
    }
    const key = normalizeNgWordText(trimmed);
    if (!key || key.length > MAX_NG_WORD_LENGTH || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
    if (result.length >= MAX_SUBSCRIPTION_WORDS) {
      break;
    }
  }
  return result;
}

/**
 * 公開辞書テキスト（1行1語・コメント `#` 付き・JSON 配列・`{ words: [] }`・カンマ区切り等）から
 * ワード一覧を抽出する。
 * @param rawContent ダウンロードまたは貼り付けされた文字列
 */
export function parseNgWordListContent(rawContent: string): string[] {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return [];
  }

  // JSON 配列または { words / list / items } 形式への対応
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const extracted = parsed.filter(
          (item): item is string => typeof item === "string",
        );
        if (extracted.length > 0) {
          return sanitizeWordList(extracted);
        }
      } else if (typeof parsed === "object" && parsed !== null) {
        const record = parsed as Record<string, unknown>;
        for (const key of ["words", "list", "items", "ngWords"]) {
          const candidate = record[key];
          if (Array.isArray(candidate)) {
            const extracted = candidate.filter(
              (item): item is string => typeof item === "string",
            );
            if (extracted.length > 0) {
              return sanitizeWordList(extracted);
            }
          }
        }
      }
    } catch {
      // JSON でなければ通常のテキストリストとして解析を続行
    }
  }

  const words: string[] = [];
  const lines = rawContent.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) {
      continue;
    }

    // カンマ・読点・タブ区切りにも対応（1行1語の場合はそのまま1要素）
    const parts = line.split(/[,、\t]/);
    for (const part of parts) {
      const cleaned = part.trim().replace(/^["']|["']$/g, "");
      if (cleaned) {
        words.push(cleaned);
      }
    }
  }

  return sanitizeWordList(words);
}

/**
 * テキスト貼り付け入力（改行・カンマ・スペース区切り）を単語配列へ変換する。
 * @param pastedText ユーザーが貼り付けたテキスト
 */
export function parsePastedNgWords(pastedText: string): string[] {
  return parseNgWordListContent(pastedText);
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

function isDisallowedIpv4Octets(
  octets: [number, number, number, number],
): boolean {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (ループバック)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (リンクローカル/メタデータ)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // マルチキャスト・予約領域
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

function isDisallowedIpv6(address: string): boolean {
  const groups = parseIpv6Groups(address);
  if (!groups) {
    return true;
  }

  // 未指定アドレス (::)
  if (groups.every((g) => g === 0)) {
    return true;
  }
  // ループバック (::1)
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) {
    return true;
  }
  // IPv4-mapped (::ffff:0:0/96) および IPv4-compatible
  const isIpv4Mapped =
    groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  const isIpv4Compat =
    groups.slice(0, 6).every((g) => g === 0) &&
    (groups[6] !== 0 || groups[7] > 1);
  if (isIpv4Mapped || isIpv4Compat) {
    const octets: [number, number, number, number] = [
      (groups[6] >> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >> 8) & 0xff,
      groups[7] & 0xff,
    ];
    return isDisallowedIpv4Octets(octets);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true; // ユニークローカル (fc00::/7)
  if ((first & 0xffc0) === 0xfe80) return true; // リンクローカル (fe80::/10)
  if ((first & 0xff00) === 0xff00) return true; // マルチキャスト (ff00::/8)
  return false;
}

/**
 * 購読先ホスト名がローカル・プライベートネットワーク等の禁止宛先かどうかを判定する。
 * @param hostname URL のホスト名
 */
export function isDisallowedSubscriptionHost(hostname: string): boolean {
  const trimmed = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!trimmed) {
    return true;
  }

  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  const host = unbracketed.split("%")[0];

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "local" ||
    host.endsWith(".local") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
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

  // 単一ラベル（例: intranet / metadata）および数値バイパス表記（10進整数/16進等）を拒否
  const labels = host.split(".");
  if (labels.length < 2 || labels.every((l) => NUMERIC_LABEL_PATTERN.test(l))) {
    return true;
  }

  return false;
}

function createFetchTimeoutSignal(timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return {
      signal: AbortSignal.timeout(timeoutMs),
      cleanup: () => undefined,
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(
        "購読辞書の取得がタイムアウトしました。",
        "TimeoutError",
      ),
    );
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}

async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declaredBytes = Number(contentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(
        `辞書ファイルサイズが上限（${Math.round(maxBytes / (1024 * 1024))}MB）を超えています。`,
      );
    }
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(
        `辞書ファイルサイズが上限（${Math.round(maxBytes / (1024 * 1024))}MB）を超えています。`,
      );
    }
    return new TextDecoder("utf-8").decode(buffer);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const chunks: string[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(
            `辞書ファイルサイズが上限（${Math.round(maxBytes / (1024 * 1024))}MB）を超えています。`,
          );
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
    }
    chunks.push(decoder.decode());
    return chunks.join("");
  } finally {
    reader.releaseLock();
  }
}

function isAsciiBoundaryValid(
  normalizedText: string,
  start: number,
  end: number,
): boolean {
  if (start > 0 && ASCII_ALNUM_PATTERN.test(normalizedText[start - 1])) {
    return false;
  }
  if (
    end < normalizedText.length &&
    ASCII_ALNUM_PATTERN.test(normalizedText[end])
  ) {
    return false;
  }
  return true;
}

/**
 * デフォルトの NG ワード設定（既定プリセット全 ON）を生成する。
 */
export function createDefaultNgWordSettings(): NgWordSettings {
  return {
    enabled: true,
    subscriptions: DEFAULT_NG_WORD_PRESETS.map((preset) => ({ ...preset })),
    customWords: [],
    excludedWords: [],
  };
}

/**
 * 前段ローカル NG ワード辞書フィルタの照合・公開リスト同期・カスタム購読管理を担うサービスクラス。
 * AI 判定の前段で同期・オフライン動作する。
 */
export class NgWordService {
  /**
   * 入力 URL が安全な公開 HTTPS URL か検証して正規化済み URL 文字列を返す。
   * - `https:` のみ許可
   * - ユーザー情報（`username` / `password`）付き URL を拒否
   * - `localhost` / プライベート IP / リンクローカル / `.local` 等の SSRF 対象宛先を拒否
   * @param rawUrl 入力された辞書 URL
   */
  normalizeSubscriptionUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      throw new Error("購読リストの URL を入力してください。");
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`購読 URL の形式が正しくありません: ${rawUrl}`);
    }

    if (parsed.protocol !== "https:") {
      throw new Error("購読 URL は https:// で指定してください。");
    }

    if (parsed.username !== "" || parsed.password !== "") {
      throw new Error(
        "認証情報（ユーザー名・パスワード）を含む購読 URL は指定できません。",
      );
    }

    if (isDisallowedSubscriptionHost(parsed.hostname)) {
      throw new Error(
        "ローカルまたはプライベートネットワーク宛ての購読 URL はセキュリティ上指定できません。",
      );
    }

    return parsed.toString();
  }

  /**
   * カスタム購読エントリを新規作成する。
   * @param name 表示名（空欄時は URL のホスト＋ファイル名から自動生成）
   * @param rawUrl 購読先 URL
   * @param license 任意のライセンス表記
   */
  createCustomSubscription(
    name: string,
    rawUrl: string,
    license?: string,
  ): NgWordSubscription {
    const url = this.normalizeSubscriptionUrl(rawUrl);
    const parsed = new URL(url);
    const fallbackName =
      parsed.pathname.split("/").filter(Boolean).slice(-2).join("/") ||
      parsed.host;

    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `custom-${crypto.randomUUID().slice(0, 8)}`
        : `custom-${Date.now().toString(36)}`;

    return {
      id,
      name: name.trim() || fallbackName,
      url,
      license: license?.trim() || undefined,
      enabled: true,
      isPreset: false,
    };
  }

  /**
   * 指定された購読リストをリモートから取得し、`ETag` による条件付きリクエストでキャッシュを更新する。
   * @param subscription 購読設定
   * @param existingCache IndexedDB 上の既存キャッシュ（あれば `If-None-Match` に利用）
   */
  async fetchSubscription(
    subscription: NgWordSubscription,
    existingCache?: CachedNgWordList | null,
  ): Promise<NgWordSyncItemResult> {
    try {
      const url = this.normalizeSubscriptionUrl(subscription.url);
      const headers = new Headers();
      if (existingCache?.etag && existingCache.url === url) {
        headers.set("If-None-Match", existingCache.etag);
      }

      const timeout = createFetchTimeoutSignal(SUBSCRIPTION_FETCH_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch(url, {
          method: "GET",
          headers,
          signal: timeout.signal,
          redirect: "follow",
        });
      } finally {
        timeout.cleanup();
      }

      // リダイレクト先がプライベートネットワーク等へ差し替えられていないか最終 URL を再検証する
      if (response.url) {
        this.normalizeSubscriptionUrl(response.url);
      }

      const nowIso = new Date().toISOString();

      if (response.status === 304 && existingCache) {
        const refreshed: CachedNgWordList = {
          ...existingCache,
          fetchedAt: nowIso,
        };
        return {
          id: subscription.id,
          name: subscription.name,
          ok: true,
          notModified: true,
          wordCount: refreshed.words.length,
          cached: refreshed,
        };
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return {
          id: subscription.id,
          name: subscription.name,
          ok: false,
          wordCount: existingCache?.words.length ?? 0,
          error: `取得に失敗しました (HTTP ${response.status})`,
        };
      }

      const rawText = await readResponseTextWithLimit(
        response,
        MAX_SUBSCRIPTION_BYTES,
      );
      const words = parseNgWordListContent(rawText);
      const etag = response.headers.get("etag") ?? undefined;

      const cached: CachedNgWordList = {
        id: subscription.id,
        url,
        words,
        fetchedAt: nowIso,
        etag,
      };

      return {
        id: subscription.id,
        name: subscription.name,
        ok: true,
        notModified: false,
        wordCount: words.length,
        cached,
      };
    } catch (error: unknown) {
      return {
        id: subscription.id,
        name: subscription.name,
        ok: false,
        wordCount: existingCache?.words.length ?? 0,
        error:
          error instanceof Error
            ? error.message
            : "購読リストの取得中にエラーが発生しました。",
      };
    }
  }

  /**
   * 有効な全購読リストを最新化し、IndexedDB キャッシュを更新する。
   * @param settings NGワード設定
   * @param repository IndexedDB キャッシュリポジトリ
   * @param forceIds 特定IDのみ同期する場合のフィルタ（省略時は有効リスト全件）
   */
  async syncSubscriptions(
    settings: NgWordSettings,
    repository: NgWordCacheRepository,
    forceIds?: readonly string[],
  ): Promise<{
    results: NgWordSyncItemResult[];
    caches: Record<string, CachedNgWordList>;
  }> {
    const existingList = await repository.loadNgWordLists().catch(() => []);
    const cacheMap: Record<string, CachedNgWordList> = {};
    for (const item of existingList) {
      cacheMap[item.id] = item;
    }

    const targets = settings.subscriptions.filter((sub) => {
      if (forceIds && forceIds.length > 0) {
        return forceIds.includes(sub.id);
      }
      return sub.enabled;
    });

    const settled = await Promise.all(
      targets.map(async (sub) => {
        const result = await this.fetchSubscription(sub, cacheMap[sub.id]);
        if (result.ok && result.cached) {
          cacheMap[sub.id] = result.cached;
          await repository.saveNgWordList(result.cached).catch(() => {
            // IndexedDB 書き込み失敗時もメモリ上のキャッシュは継続利用する
          });
        }
        return result;
      }),
    );

    return { results: settled, caches: cacheMap };
  }

  /**
   * 投稿テキストに対してローカル NG ワード辞書（有効な公開キャッシュ＋カスタムワード−除外ワード）を
   * NFKC 正規化＋大小文字正規化で同期照合し、ヒット位置とハイライトセグメントを返す。
   * @param text 判定対象の投稿本文
   * @param settings NGワード設定
   * @param cachedLists IndexedDB から読み込んだキャッシュ一覧（`id -> CachedNgWordList`）
   */
  checkText(
    text: string,
    settings: NgWordSettings,
    cachedLists: Readonly<Record<string, CachedNgWordList>>,
  ): NgWordCheckResult {
    if (!settings.enabled || text.trim().length === 0) {
      return {
        hit: false,
        matches: [],
        matchedWords: [],
        segments: text ? [{ text, matched: false }] : [],
      };
    }

    // 除外ワード集合（正規化済み）
    const excludedSet = new Set<string>();
    for (const word of settings.excludedWords) {
      const normalized = normalizeNgWordText(word).trim();
      if (normalized) {
        excludedSet.add(normalized);
      }
    }

    // 正規化ワード -> 由来ソース名集合 を構築（カスタムワードを優先し、最大語数・最大文字数上限を適用）
    const dictionary = new Map<string, Set<string>>();
    const registerWord = (rawWord: string, sourceName: string): void => {
      const normalized = normalizeNgWordText(rawWord).trim();
      if (
        !normalized ||
        normalized.length > MAX_NG_WORD_LENGTH ||
        excludedSet.has(normalized)
      ) {
        return;
      }
      // 英字1文字だけは誤爆率が極端に高いため辞書購読時はスキップ（カスタムは許可）
      if (
        sourceName !== "カスタムワード" &&
        normalized.length === 1 &&
        ASCII_WORD_PATTERN.test(normalized)
      ) {
        return;
      }
      let sources = dictionary.get(normalized);
      if (!sources) {
        if (dictionary.size >= MAX_SUBSCRIPTION_WORDS) {
          return;
        }
        sources = new Set<string>();
        dictionary.set(normalized, sources);
      }
      sources.add(sourceName);
    };

    for (const custom of settings.customWords) {
      registerWord(custom, "カスタムワード");
    }

    for (const sub of settings.subscriptions) {
      if (!sub.enabled) {
        continue;
      }
      const cached = cachedLists[sub.id];
      if (!cached) {
        continue;
      }
      for (const word of cached.words) {
        registerWord(word, sub.name);
      }
    }

    if (dictionary.size === 0) {
      return {
        hit: false,
        matches: [],
        matchedWords: [],
        segments: [{ text, matched: false }],
      };
    }

    // 外部由来ワードでの動的 RegExp コンパイルを禁止し、Aho-Corasick オートマトンで線形時間照合する
    const automaton = new AhoCorasickAutomaton<string[]>();
    for (const [word, sources] of dictionary) {
      automaton.addPattern(word, Array.from(sources));
    }
    automaton.build();

    const { normalized, origStart, origEnd } = buildNormalizedIndexMap(text);
    const hits = automaton.searchNormalized(normalized);
    const rawMatches: NgWordMatch[] = [];

    for (const hit of hits) {
      const requireAsciiBoundary = ASCII_WORD_PATTERN.test(hit.pattern);
      if (
        !requireAsciiBoundary ||
        isAsciiBoundaryValid(normalized, hit.start, hit.end)
      ) {
        const startPos = origStart[hit.start];
        const endPos = origEnd[hit.end - 1];
        rawMatches.push({
          word: hit.pattern,
          matchedText: text.slice(startPos, endPos),
          start: startPos,
          end: endPos,
          sources: hit.payload,
        });
      }
    }

    if (rawMatches.length === 0) {
      return {
        hit: false,
        matches: [],
        matchedWords: [],
        segments: [{ text, matched: false }],
      };
    }

    // 開始位置昇順・長いマッチ優先で並べ替え
    rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);

    const matchedWords: string[] = [];
    const seenWords = new Set<string>();
    for (const match of rawMatches) {
      if (!seenWords.has(match.word)) {
        seenWords.add(match.word);
        matchedWords.push(match.word);
      }
    }

    // 重なり合う区間をマージしてハイライト表示セグメントを構築
    const mergedRanges: Array<{ start: number; end: number; word: string }> =
      [];
    for (const match of rawMatches) {
      const prev = mergedRanges[mergedRanges.length - 1];
      if (!prev || match.start > prev.end) {
        mergedRanges.push({
          start: match.start,
          end: match.end,
          word: match.word,
        });
      } else if (match.end > prev.end) {
        prev.end = match.end;
      }
    }

    const segments: NgWordHighlightSegment[] = [];
    let cursor = 0;
    for (const range of mergedRanges) {
      if (range.start > cursor) {
        segments.push({
          text: text.slice(cursor, range.start),
          matched: false,
        });
      }
      segments.push({
        text: text.slice(range.start, range.end),
        matched: true,
        word: range.word,
      });
      cursor = range.end;
    }
    if (cursor < text.length) {
      segments.push({
        text: text.slice(cursor),
        matched: false,
      });
    }

    return {
      hit: true,
      matches: rawMatches,
      matchedWords,
      segments,
    };
  }
}

/** アプリ全体で共有する `NgWordService` インスタンス */
export const ngWordService = new NgWordService();
