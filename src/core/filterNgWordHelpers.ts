/** NG ワード辞書サービスのハッシュ計算・タイムアウト付きストリーム読込・ASCII 境界判定ヘルパー */
import type { CachedNgWordList, NgWordSettings } from "./types";

/** ASCII 英数字のみで構成されたパターンか */
export const ASCII_WORD_PATTERN = /^[a-z0-9]+$/;

const ASCII_ALNUM_PATTERN = /[a-z0-9]/;

function hashWordListFingerprint(words: readonly string[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let totalChars = 0;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    totalChars += word.length;
    h1 ^= word.length;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= word.length + i;
    h2 = Math.imul(h2, 0x85ebca6b);

    for (let j = 0; j < word.length; j += 1) {
      const code = word.charCodeAt(j);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 = Math.imul(h2 ^ (code + j), 0xc2b2ae35);
    }
    h1 ^= 0xff;
    h1 = Math.imul(h1, 0x01000193);
  }

  return `${words.length}:${totalChars}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

/**
 * 現在の NG ワード設定とキャッシュ状態から、オートマトン再利用判定用のフィンガープリントを生成する。
 */
export function computeDictionaryFingerprint(
  settings: NgWordSettings,
  cachedLists: Readonly<Record<string, CachedNgWordList>>,
): string {
  const parts: string[] = [
    `c=${hashWordListFingerprint(settings.customWords)}`,
    `e=${hashWordListFingerprint(settings.excludedWords)}`,
  ];

  for (const sub of settings.subscriptions) {
    if (!sub.enabled) {
      continue;
    }
    const cached = cachedLists[sub.id];
    if (!cached) {
      continue;
    }
    parts.push(
      `s=${sub.id}\u001f${sub.name}\u001f${cached.fetchedAt}\u001f${cached.etag ?? ""}\u001f${hashWordListFingerprint(cached.words)}`,
    );
  }

  return parts.join("\u001e");
}

/**
 * 辞書フェッチ用のタイムアウト付き `AbortSignal` を生成する。
 */
export function createFetchTimeoutSignal(timeoutMs: number): {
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

/**
 * レスポンスボディをバイト数上限付きで UTF-8 テキストとして安全に読み込む。
 */
export async function readResponseTextWithLimit(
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

/**
 * ASCII 英数字の NG ワードが前後の英数字と連結していない（単語境界を満たす）かを判定する。
 */
export function isAsciiBoundaryValid(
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
