import { validateImageDimensions } from "../media/types";
import type {
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
} from "../types";
import { sanitizeExternalHttpUrl } from "../url";

/** X（t.co）における URL 1件あたりの固定換算文字数 */
export const X_URL_WEIGHTED_LENGTH = 23;

/** X ターゲットの既定添付ファイル上限 */
export const X_DEFAULT_MAX_FILES = 4;

/** X の投稿画面を開く URL */
export const X_INTENT_POST_URL = "https://x.com/intent/post";

const X_URL_PATTERN = /https?:\/\/[^\s\u3000<>"{}|\\^`[\]]+/gi;
const TRAILING_PUNCTUATION_PATTERN = /[.,!?;:)'"\]}、。！？）」』】]+$/;

function isSingleWeightCodePoint(code: number): boolean {
  return (
    (code >= 0x0000 && code <= 0x10ff) ||
    (code >= 0x2000 && code <= 0x200d) ||
    (code >= 0x2010 && code <= 0x201f) ||
    (code >= 0x2032 && code <= 0x2037)
  );
}

function countNonUrlSegmentWeight(segment: string): number {
  let weight = 0;
  for (const char of segment) {
    const code = char.codePointAt(0) ?? 0;
    weight += isSingleWeightCodePoint(code) ? 1 : 2;
  }
  return weight;
}

/**
 * X（旧Twitter）の加重文字数仕様（CJK・全角・絵文字は 2 ウェイト、URL は長さに関わらず 23 文字換算）で
 * 投稿本文の換算文字数を計算する。
 * @param text 計測対象の投稿本文
 */
export function countXWeightedLength(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  let total = 0;
  let lastIndex = 0;
  X_URL_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null = X_URL_PATTERN.exec(text);
  while (match !== null) {
    const rawUrl = match[0];
    const start = match.index;
    const trimmedUrl = rawUrl.replace(TRAILING_PUNCTUATION_PATTERN, "");
    const trailing = rawUrl.slice(trimmedUrl.length);

    if (start > lastIndex) {
      total += countNonUrlSegmentWeight(text.slice(lastIndex, start));
    }

    // プロトコルのみ（例: "https://"）などホスト部が無い文字列は通常テキストとして数える
    if (/^https?:\/\/[^/.\s]+\.[^/\s]+/i.test(trimmedUrl)) {
      total += X_URL_WEIGHTED_LENGTH;
      if (trailing.length > 0) {
        total += countNonUrlSegmentWeight(trailing);
      }
    } else {
      total += countNonUrlSegmentWeight(rawUrl);
    }

    lastIndex = start + rawUrl.length;
    match = X_URL_PATTERN.exec(text);
  }

  if (lastIndex < text.length) {
    total += countNonUrlSegmentWeight(text.slice(lastIndex));
  }

  return total;
}

function isAvifFile(file: File): boolean {
  return (
    file.type.toLowerCase() === "image/avif" ||
    file.name.toLowerCase().endsWith(".avif")
  );
}

/**
 * X の投稿画面は AVIF 画像を受け付けないため、共有用に原本とは別のコピーを JPEG へ変換する。
 * 変換できない環境では原本をそのまま返す（Misskey 等へ送る原本には影響しない）。
 */
export async function convertAvifForX(file: File): Promise<File> {
  if (
    !isAvifFile(file) ||
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      validateImageDimensions(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) {
        return file;
      }
      context.drawImage(bitmap, 0, 0);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((result) => resolve(result), "image/jpeg", 0.92);
      });

      if (!blob) {
        return file;
      }

      const convertedName = file.name.replace(/\.avif$/i, "") + ".jpg";
      return new File([blob], convertedName, {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

/**
 * 本文を引き渡した X の投稿画面（公式 Web 画面、スマホでは公式アプリ）の URL を組み立てる。
 * @param text 投稿本文
 */
export function buildXIntentUrl(text: string): string {
  const url = new URL(X_INTENT_POST_URL);
  if (text.trim().length > 0) {
    url.searchParams.set("text", text);
  }
  return url.toString();
}

/** 共有シート呼び出しに必要な `navigator` の最小インターフェース */
export interface ShareCapableNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
}

/** X への共有を試みた結果 */
export type XShareOutcome =
  /** 端末の共有シートで共有した */
  | "shared"
  /** 共有シートを利用者が閉じた */
  | "cancelled"
  /** 共有シートが使えないため、投稿画面を開く方式へ切り替える必要がある */
  | "unsupported";

/**
 * 端末の共有シート（Web Share API）で本文と画像を X へ渡す。
 * 画像付きの共有に対応しない環境（多くの PC ブラウザ等）では `unsupported` を返し、
 * 呼び出し側で投稿画面を開く方式と画像の保存・コピー補助へ切り替える。
 * 利用者の操作（クリック等）の中から呼び出すこと。
 * @param payload 共有する本文と画像
 * @param nav 共有に使う `navigator`（テスト時の差し替え用）
 */
export async function shareToX(
  payload: { text: string; files: readonly File[] },
  nav: ShareCapableNavigator | undefined = typeof navigator === "undefined"
    ? undefined
    : (navigator as ShareCapableNavigator),
): Promise<XShareOutcome> {
  if (!nav || typeof nav.share !== "function") {
    return "unsupported";
  }

  const files = [...payload.files];
  const data: ShareData = {};
  if (payload.text.trim().length > 0) {
    data.text = payload.text;
  }
  if (files.length > 0) {
    data.files = files;
    // 画像を共有できない環境では、本文だけ共有して画像が抜け落ちるのを避ける
    if (typeof nav.canShare !== "function" || !nav.canShare(data)) {
      return "unsupported";
    }
  }

  try {
    await nav.share(data);
    return "shared";
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return "cancelled";
    }
    if (error instanceof Error && error.name === "AbortError") {
      return "cancelled";
    }
    return "unsupported";
  }
}

/**
 * X（旧Twitter）向け投稿アダプタ。
 * X の API 連携は行わず、送信時には本文と画像を共有用に準備するだけとする。
 * 実際の共有は結果画面のボタン（利用者の操作）から `shareToX` で端末の共有シートを開くか、
 * 非対応環境では投稿画面を開いて画像を保存・コピーしてもらう。
 */
export class XTargetService implements TargetAdapter {
  readonly type = "x" as const;

  /**
   * 文字数を確認し、共有用の本文・画像（AVIF は JPEG へ変換したコピー）と投稿画面 URL を返す。
   * @param target 投稿先の X 設定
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

    const weightedLength = countXWeightedLength(payload.text);
    if (weightedLength > target.maxTextLength) {
      return {
        ...baseResult,
        ok: false,
        uploadedFileCount: 0,
        error: `文字数上限（${target.maxTextLength}文字・日本語は約${Math.floor(target.maxTextLength / 2)}文字）を超えています（現在 X換算 ${weightedLength}文字）。`,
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

    const shareFiles: File[] = [];
    for (const file of payload.files) {
      shareFiles.push(await convertAvifForX(file));
    }

    const intentUrl = buildXIntentUrl(payload.text);
    return {
      ...baseResult,
      ok: true,
      postUrl: sanitizeExternalHttpUrl(intentUrl) ?? intentUrl,
      uploadedFileCount: 0,
      share: { text: payload.text, files: shareFiles },
      note:
        shareFiles.length > 0
          ? `「X で共有」から共有してください。画像を一緒に共有できない端末では X の投稿画面が開くので、下の画像を保存またはコピーして添付してください（${shareFiles.length}件）。`
          : "「X で共有」から X の投稿画面を開いて投稿してください。",
    };
  }
}

/** アプリ全体で共有する `XTargetService` インスタンス */
export const xTargetService = new XTargetService();
