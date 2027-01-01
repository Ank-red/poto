/** 1語あたりの最大許可文字数（正規化前後ともこの上限を超える長大パターンは無視） */
export const MAX_PATTERN_LENGTH = 128;

/** オートマトンおよび辞書に登録可能な最大語数 */
export const MAX_AUTOMATON_PATTERNS = 50_000;

/**
 * 照合用の正規化（Unicode NFKC 正規化＋小文字化）を適用する。 全角英数・半角カナ・合字・大小文字の揺れを吸収する。
 *
 * @param input 正規化対象の文字列
 */
export function normalizeNgWordText(input: string): string {
  return input.normalize("NFKC").toLowerCase();
}

/** 原文テキストと NFKC＋小文字化済みテキスト間の UTF-16 インデックス対応表 */
export interface NormalizedWithMap {
  /** 正規化・小文字化後の文字列 */
  normalized: string;
  /** 正規化後インデックス `i` が対応する原文の開始オフセット */
  origStart: number[];
  /** 正規化後インデックス `i` が対応する原文の終了オフセット（排他） */
  origEnd: number[];
}

const COMBINING_OR_HALFWIDTH_MARK = /^[\uFF9E\uFF9F\p{M}]$/u;

/**
 * 原文を NFKC + 小文字化しつつ、正規化後の各文字位置が原文のどの範囲に対応するか記録する。 半角カナ＋濁点/半濁点（例: `ｶﾞ` →
 * `ガ`）や結合文字は1チャンクに束ねて正規化することで、 全角英数・半角カナ濁音・合字でも原文上の正確な範囲をハイライトできる。
 *
 * @param original 原文テキスト
 */
export function buildNormalizedIndexMap(original: string): NormalizedWithMap {
  let normalized = "";
  const origStart: number[] = [];
  const origEnd: number[] = [];

  const chars = Array.from(original);
  let offset = 0;
  let idx = 0;

  while (idx < chars.length) {
    let chunk = chars[idx]!;
    let chunkByteLen = chunk.length;
    idx += 1;

    while (
      idx < chars.length &&
      COMBINING_OR_HALFWIDTH_MARK.test(chars[idx]!)
    ) {
      const nextChar = chars[idx]!;
      chunk += nextChar;
      chunkByteLen += nextChar.length;
      idx += 1;
    }

    const norm = chunk.normalize("NFKC").toLowerCase();
    for (let i = 0; i < norm.length; i += 1) {
      normalized += norm[i]!;
      origStart.push(offset);
      origEnd.push(offset + chunkByteLen);
    }
    offset += chunkByteLen;
  }

  return { normalized, origStart, origEnd };
}

/** Aho-Corasick 照合結果（正規化テキスト基準の位置） */
export interface AhoCorasickMatch<T> {
  /** ヒットした正規化済みパターン文字列 */
  pattern: string;
  /** 正規化後テキスト上の開始インデックス */
  start: number;
  /** 正規化後テキスト上の終了インデックス（排他） */
  end: number;
  /** パターンに紐づく付加データ */
  payload: T;
}

/** Aho-Corasick 照合結果（原文テキスト基準の位置） */
export interface AhoCorasickOriginalMatch<T> {
  /** ヒットした正規化済みパターン文字列 */
  pattern: string;
  /** 原文から切り出した該当部分文字列 */
  matchedText: string;
  /** 原文上の開始インデックス */
  start: number;
  /** 原文上の終了インデックス（排他） */
  end: number;
  /** パターンに紐づく付加データ */
  payload: T;
}

interface PatternEntry<T> {
  pattern: string;
  length: number;
  payload: T;
}

/**
 * 失敗遷移リンク（Failure Link）＋辞書出力リンク（Dictionary Suffix Link）を備えた Aho-Corasick
 * オートマトン。
 *
 * - 外部由来の文字列に対して `new RegExp(...)` を一切使用しないため ReDoS が構造上発生しない。
 * - 構築 $O(\sum |P_i|)$、検索 $O(N + Z)$ の線形時間で数万語と長文を高速照合できる。
 */
export class AhoCorasickAutomaton<T = undefined> {
  private readonly transitions: Array<Map<number, number>> = [new Map()];
  private readonly nodePatternIndex: number[] = [-1];
  private readonly patterns: Array<PatternEntry<T>> = [];
  private readonly patternIndexByKey = new Map<string, number>();

  private fail: Int32Array = new Int32Array(0);
  private dictLink: Int32Array = new Int32Array(0);
  private built = false;

  /** 登録済みユニークパターン数を返す */
  get size(): number {
    return this.patterns.length;
  }

  /**
   * 検索パターンをトライ木へ登録する（内部で NFKC 正規化＋小文字化を適用）。 上限超過や空文字・長大パターンは安全にスキップし、追加可否を返す。
   *
   * @param rawPattern 登録対象の単語
   * @param payload パターンに紐づけるメタデータ
   */
  addPattern(rawPattern: string, payload: T): boolean {
    const normalized = normalizeNgWordText(rawPattern).trim();
    if (!normalized || normalized.length > MAX_PATTERN_LENGTH) {
      return false;
    }

    const existingIdx = this.patternIndexByKey.get(normalized);
    if (existingIdx !== undefined) {
      this.patterns[existingIdx]!.payload = payload;
      return true;
    }

    if (this.patterns.length >= MAX_AUTOMATON_PATTERNS) {
      return false;
    }

    let node = 0;
    for (let i = 0; i < normalized.length; i += 1) {
      const code = normalized.charCodeAt(i);
      let nextNode = this.transitions[node]!.get(code);
      if (nextNode === undefined) {
        nextNode = this.transitions.length;
        this.transitions[node]!.set(code, nextNode);
        this.transitions.push(new Map());
        this.nodePatternIndex.push(-1);
      }
      node = nextNode;
    }

    const entryIdx = this.patterns.length;
    this.patterns.push({
      pattern: normalized,
      length: normalized.length,
      payload,
    });
    this.patternIndexByKey.set(normalized, entryIdx);
    this.nodePatternIndex[node] = entryIdx;
    this.built = false;
    return true;
  }

  /** トライ木に対して BFS（ポインタ走査）で失敗遷移リンクと辞書出力リンクを構築する。 */
  build(): this {
    const nodeCount = this.transitions.length;
    const fail = new Int32Array(nodeCount);
    const dictLink = new Int32Array(nodeCount);
    dictLink.fill(-1);

    // Array.shift() の O(N) 退化を避けるため先頭ポインタでキューを走査する
    const queue: number[] = [];
    for (const childNode of this.transitions[0]!.values()) {
      fail[childNode] = 0;
      dictLink[childNode] = -1;
      queue.push(childNode);
    }

    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;

      for (const [code, child] of this.transitions[current]!) {
        let fallback = fail[current]!;
        while (fallback !== 0 && !this.transitions[fallback]!.has(code)) {
          fallback = fail[fallback]!;
        }
        const targetFail = this.transitions[fallback]!.get(code) ?? 0;
        fail[child] = targetFail;
        dictLink[child] =
          this.nodePatternIndex[targetFail] !== -1
            ? targetFail
            : dictLink[targetFail]!;
        queue.push(child);
      }
    }

    this.fail = fail;
    this.dictLink = dictLink;
    this.built = true;
    return this;
  }

  /**
   * 既に正規化・小文字化済みの文字列に対し、全一致箇所を線形時間 $O(N + Z)$ で列挙する。
   *
   * @param normalizedText 正規化済み文字列
   */
  searchNormalized(normalizedText: string): Array<AhoCorasickMatch<T>> {
    if (!this.built) {
      this.build();
    }
    if (this.patterns.length === 0 || normalizedText.length === 0) {
      return [];
    }

    const matches: Array<AhoCorasickMatch<T>> = [];
    let state = 0;

    for (let i = 0; i < normalizedText.length; i += 1) {
      const code = normalizedText.charCodeAt(i);
      while (state !== 0 && !this.transitions[state]!.has(code)) {
        state = this.fail[state]!;
      }
      state = this.transitions[state]!.get(code) ?? 0;

      const end = i + 1;
      const directIdx = this.nodePatternIndex[state]!;
      if (directIdx !== -1) {
        const entry = this.patterns[directIdx]!;
        matches.push({
          pattern: entry.pattern,
          start: end - entry.length,
          end,
          payload: entry.payload,
        });
      }

      let dictNode = this.dictLink[state]!;
      while (dictNode !== -1) {
        const idx = this.nodePatternIndex[dictNode]!;
        if (idx !== -1) {
          const entry = this.patterns[idx]!;
          matches.push({
            pattern: entry.pattern,
            start: end - entry.length,
            end,
            payload: entry.payload,
          });
        }
        dictNode = this.dictLink[dictNode]!;
      }
    }

    return matches;
  }

  /**
   * 生の投稿テキストに NFKC 正規化＋小文字化を適用して照合し、 原文オフセットに逆写像した一致一覧を返す。
   *
   * @param originalText 原文テキスト
   */
  search(originalText: string): Array<AhoCorasickOriginalMatch<T>> {
    if (this.patterns.length === 0 || originalText.length === 0) {
      return [];
    }

    const { normalized, origStart, origEnd } =
      buildNormalizedIndexMap(originalText);
    const rawMatches = this.searchNormalized(normalized);

    return rawMatches.map((match) => {
      const start = origStart[match.start] ?? 0;
      const end = origEnd[match.end - 1] ?? start;
      return {
        pattern: match.pattern,
        matchedText: originalText.slice(start, end),
        start,
        end,
        payload: match.payload,
      };
    });
  }
}
