import type {
  CachedNgWordList,
  NgWordCheckResult,
  NgWordHighlightSegment,
  NgWordMatch,
  NgWordSettings,
  NgWordSubscription,
} from "../types";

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

/**
 * NGワード照合用の正規化（Unicode NFKC 正規化＋小文字化）を適用する。
 * 全角英数・半角カナ・合字・大小文字の揺れを吸収する。
 * @param input 正規化対象の文字列
 */
export function normalizeNgWordText(input: string): string {
  return input.normalize("NFKC").toLowerCase();
}

/**
 * 単語リストの項目をトリム・空要素除去・重複排除して整える。
 * @param words 元の単語配列
 */
export function sanitizeWordList(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = normalizeNgWordText(trimmed);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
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

interface NormalizedWithMap {
  normalized: string;
  origStart: number[];
  origEnd: number[];
}

const COMBINING_OR_HALFWIDTH_MARK = /^[\uFF9E\uFF9F\p{M}]$/u;

/**
 * 原文を NFKC + 小文字化しつつ、正規化後の各文字位置が原文のどの範囲に対応するか記録する。
 * 半角カナ＋濁点/半濁点（例: `ｶﾞ` → `ガ`）や結合文字は1チャンクに束ねて正規化することで、
 * 全角英数・半角カナ濁音・合字でも原文上の正確な範囲をハイライトできる。
 */
function buildNormalizedIndexMap(original: string): NormalizedWithMap {
  let normalized = "";
  const origStart: number[] = [];
  const origEnd: number[] = [];

  const chars = Array.from(original);
  let offset = 0;
  let idx = 0;

  while (idx < chars.length) {
    let chunk = chars[idx];
    let chunkByteLen = chars[idx].length;
    idx += 1;

    while (idx < chars.length && COMBINING_OR_HALFWIDTH_MARK.test(chars[idx])) {
      chunk += chars[idx];
      chunkByteLen += chars[idx].length;
      idx += 1;
    }

    const norm = chunk.normalize("NFKC").toLowerCase();
    for (let i = 0; i < norm.length; i += 1) {
      normalized += norm[i];
      origStart.push(offset);
      origEnd.push(offset + chunkByteLen);
    }
    offset += chunkByteLen;
  }

  return { normalized, origStart, origEnd };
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
   * 入力 URL が有効な http(s) URL か検証して正規化済み URL 文字列を返す。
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

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(
        "購読 URL は https:// または http:// で指定してください。",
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

      const response = await fetch(url, {
        method: "GET",
        headers,
      });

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
        return {
          id: subscription.id,
          name: subscription.name,
          ok: false,
          wordCount: existingCache?.words.length ?? 0,
          error: `取得に失敗しました (HTTP ${response.status})`,
        };
      }

      const rawText = await response.text();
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

    // 正規化ワード -> 由来ソース名集合 を構築
    const dictionary = new Map<string, Set<string>>();
    const registerWord = (rawWord: string, sourceName: string): void => {
      const normalized = normalizeNgWordText(rawWord).trim();
      if (!normalized || excludedSet.has(normalized)) {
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
        sources = new Set<string>();
        dictionary.set(normalized, sources);
      }
      sources.add(sourceName);
    };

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

    for (const custom of settings.customWords) {
      registerWord(custom, "カスタムワード");
    }

    if (dictionary.size === 0) {
      return {
        hit: false,
        matches: [],
        matchedWords: [],
        segments: [{ text, matched: false }],
      };
    }

    const { normalized, origStart, origEnd } = buildNormalizedIndexMap(text);
    const rawMatches: NgWordMatch[] = [];

    for (const [word, sources] of dictionary) {
      const requireAsciiBoundary = ASCII_WORD_PATTERN.test(word);
      let searchFrom = 0;

      while (searchFrom <= normalized.length - word.length) {
        const idx = normalized.indexOf(word, searchFrom);
        if (idx === -1) {
          break;
        }
        const endIdx = idx + word.length;
        if (
          !requireAsciiBoundary ||
          isAsciiBoundaryValid(normalized, idx, endIdx)
        ) {
          const startPos = origStart[idx];
          const endPos = origEnd[endIdx - 1];
          rawMatches.push({
            word,
            matchedText: text.slice(startPos, endPos),
            start: startPos,
            end: endPos,
            sources: Array.from(sources),
          });
        }
        searchFrom = idx + 1;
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
