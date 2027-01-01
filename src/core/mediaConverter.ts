/**
 * WASM (`@jsquash/webp` / `@jsquash/avif`) + Web Worker を用いた送信前画像変換・ Exif
 * 日時連動ファイル名差し替え・AVIF 互換フォールバック制御モジュール
 */
import {
  dateToLocalDateTimeParts,
  DEFAULT_MEDIA_FILENAME_TEMPLATE,
  formatMediaFileName,
  resolveMediaDateTimeParts,
} from "./mediaExifDate.ts";
import { isSvgFile, validateImageDimensions } from "./mediaTypes.ts";
import type {
  ImageConvertProgress,
  ImageConvertSkipReason,
  PreparedMediaItem,
} from "./mediaTypes.ts";
import type {
  ImageConvertFormat,
  ImageConvertSettings,
  PostTarget,
  TargetType,
} from "./types.ts";

const VIDEO_EXT_PATTERN = /\.(mp4|webm|mov|mkv|m4v|avi)$/i;
const IMAGE_EXT_PATTERN = /\.(avif|webp|png|jpe?g|gif|bmp|heic|heif|tiff?)$/i;

function hasGifHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 14 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

/**
 * バイナリデータがアニメーション GIF（2フレーム以上）かどうかを GIF87a/89a 仕様に従って判定する。 静止画 GIF は
 * `false`、2フレーム以上あるアニメーション GIF は `true` を返す。
 *
 * @param bytes GIF ファイルのバイト配列
 */
export function isAnimatedGifBytes(bytes: Uint8Array): boolean {
  if (!hasGifHeader(bytes)) {
    return false;
  }

  const packed = bytes[10] ?? 0;
  let offset = 13;
  if ((packed & 0x80) !== 0) {
    const colorTableSize = 3 * 2 ** ((packed & 0x07) + 1);
    offset += colorTableSize;
  }

  let frameCount = 0;

  while (offset < bytes.length) {
    const sentinel = bytes[offset];
    offset += 1;

    if (sentinel === 0x3b) {
      break;
    }

    if (sentinel === 0x2c) {
      frameCount += 1;
      if (frameCount >= 2) {
        return true;
      }
      if (offset + 9 > bytes.length) {
        break;
      }
      const imgPacked = bytes[offset + 8] ?? 0;
      offset += 9;
      if ((imgPacked & 0x80) !== 0) {
        const localColorTableSize = 3 * 2 ** ((imgPacked & 0x07) + 1);
        offset += localColorTableSize;
      }
      if (offset >= bytes.length) {
        break;
      }
      offset += 1;
      offset = skipGifSubBlocks(bytes, offset);
      continue;
    }

    if (sentinel === 0x21) {
      if (offset >= bytes.length) {
        break;
      }
      offset += 1;
      offset = skipGifSubBlocks(bytes, offset);
      continue;
    }

    break;
  }

  return false;
}

function skipGifSubBlocks(bytes: Uint8Array, startOffset: number): number {
  let offset = startOffset;
  while (offset < bytes.length) {
    const blockSize = bytes[offset] ?? 0;
    offset += 1;
    if (blockSize === 0) {
      return offset;
    }
    offset += blockSize;
  }
  return bytes.length;
}

function resolveFileExtension(file: { name: string; type: string }): string {
  const match = /\.([a-z0-9]+)$/i.exec(file.name.trim());
  if (match?.[1]) {
    return match[1].toLowerCase();
  }

  const mime = file.type.toLowerCase();
  if (mime === "image/avif") return "avif";
  if (mime === "image/webp") return "webp";
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/gif") return "gif";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  return "bin";
}

function isVideoFile(file: { name: string; type: string }): boolean {
  return (
    file.type.toLowerCase().startsWith("video/") ||
    VIDEO_EXT_PATTERN.test(file.name)
  );
}

function isAvifFile(file: { name: string; type: string }): boolean {
  return (
    file.type.toLowerCase() === "image/avif" ||
    file.name.toLowerCase().endsWith(".avif")
  );
}

function isGifFile(file: { name: string; type: string }): boolean {
  return (
    file.type.toLowerCase() === "image/gif" ||
    file.name.toLowerCase().endsWith(".gif")
  );
}

/**
 * 対象ファイルを無変換保護すべきか判定する純粋関数。 動画・アニメーション GIF・AVIF 指定時の既
 * AVIF・非画像・無変換モードは変換をスキップする。
 */
export function detectImageSkipReason(
  file: { name: string; type: string },
  format: ImageConvertFormat,
  gifBytes?: Uint8Array,
): ImageConvertSkipReason | null {
  if (format === "none") {
    return "none-mode";
  }
  if (isVideoFile(file)) {
    return "video";
  }
  if (isSvgFile(file)) {
    return "non-image";
  }

  const isImage =
    file.type.toLowerCase().startsWith("image/") ||
    IMAGE_EXT_PATTERN.test(file.name);
  if (!isImage) {
    return "non-image";
  }

  if (isGifFile(file)) {
    if (!gifBytes || isAnimatedGifBytes(gifBytes)) {
      return "animated-gif";
    }
  }

  if (format === "avif" && isAvifFile(file)) {
    return "already-avif";
  }

  return null;
}

/** 日時を `YYYYMMDD_HHmmss` 形式（ローカル時刻）へ整形する */
export function formatDateStampForFileName(date: Date): string {
  const parts = dateToLocalDateTimeParts(date, "now");
  return `${parts.year}${parts.month}${parts.day}_${parts.hours}${parts.minutes}${parts.seconds}`;
}

/** SNS ターゲット種別・日時・連番・拡張子から標準日時ファイル名を生成する。 */
export function buildTargetMediaFileName(
  targetType: TargetType,
  extension: string,
  options: {
    timestamp: Date;
    index: number;
    totalCount: number;
    includeMilliseconds?: boolean;
  },
): string {
  const dt = dateToLocalDateTimeParts(options.timestamp, "now");
  if (options.includeMilliseconds) {
    return formatMediaFileName({
      mode: "template",
      template: DEFAULT_MEDIA_FILENAME_TEMPLATE,
      targetType,
      extension,
      originalName: "image",
      dateTime: dt,
      index: options.index,
      totalCount: options.totalCount,
    });
  }
  const template =
    options.totalCount <= 1
      ? "{sns}_{YYYYMMDD}_{HHMMSS}"
      : "{sns}_{YYYYMMDD}_{HHMMSS}_{seq}";
  return formatMediaFileName({
    mode: "template",
    template,
    targetType,
    extension,
    originalName: "image",
    dateTime: dt,
    index: options.index,
    totalCount: options.totalCount,
  });
}

/**
 * 指定ターゲットが AVIF アップロード非対応かどうかを判定する。 X（投稿画面が AVIF を受け付けない）および
 * `mastodonSupportedMimeTypes` に `image/avif` が含まれない Mastodon が該当する。
 */
export function targetRequiresAvifFallback(target: PostTarget): boolean {
  if (target.type === "x") {
    return true;
  }
  if (
    target.type === "mastodon" &&
    Array.isArray(target.mastodonSupportedMimeTypes) &&
    target.mastodonSupportedMimeTypes.length > 0
  ) {
    return !target.mastodonSupportedMimeTypes.some(
      (mime) => mime.toLowerCase() === "image/avif",
    );
  }
  return false;
}

/** 画像変換のユーザーキャンセル（AbortError）かどうかを判定する */
export function isImageConvertAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

type WorkerEncodeResponse =
  | {
      requestId: string;
      ok: true;
      buffer: ArrayBuffer;
      mimeType: string;
      extension: string;
      selectedQuality?: number;
      estimatedSsim?: number;
    }
  | {
      requestId: string;
      ok: false;
      error: string;
    };

/** エンコード済み画像出力 */
export interface EncodedImageOutput {
  blob: Blob;
  mimeType: string;
  extension: string;
  selectedQuality?: number;
  estimatedSsim?: number;
}

/** カスタムエンコーダ注入インターフェース（テスト用） */
export type SingleImageEncoder = (
  sourceBlob: Blob,
  format: "webp" | "avif",
  settings: ImageConvertSettings,
  signal?: AbortSignal,
) => Promise<EncodedImageOutput>;

async function encodeViaCanvasJpeg(
  file: File,
): Promise<{ blob: Blob; mimeType: string; extension: string } | null> {
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(file);
    try {
      validateImageDimensions(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((res) => resolve(res), "image/jpeg", 0.92);
      });
      if (!blob) return null;
      return { blob, mimeType: "image/jpeg", extension: "jpg" };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

async function decodeOnMainThread(
  blob: Blob,
): Promise<{ rgbaBuffer: ArrayBuffer; width: number; height: number }> {
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    throw new Error("画像デコードに必要なブラウザ API が利用できません。");
  }
  const bitmap = await createImageBitmap(blob);
  try {
    validateImageDimensions(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D キャンバスの初期化に失敗しました。");
    }
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const copy = new Uint8ClampedArray(imageData.data);
    return {
      rgbaBuffer: copy.buffer,
      width: imageData.width,
      height: imageData.height,
    };
  } finally {
    bitmap.close();
  }
}

function assertNoSvgInFiles(files: readonly File[]): void {
  for (const file of files) {
    if (isSvgFile(file)) {
      throw new Error(
        `SVG 画像「${file.name}」はセキュリティおよび画像変換非対応のため添付・処理できません。`,
      );
    }
  }
}

async function prepareNoneModeBatch(
  files: readonly File[],
  options: {
    signal?: AbortSignal;
    needsDateTime: boolean;
    fallbackNow: Date;
  },
): Promise<PreparedMediaItem[]> {
  const items: PreparedMediaItem[] = [];
  for (const file of files) {
    if (options.signal?.aborted) {
      throw new DOMException("画像変換をキャンセルしました。", "AbortError");
    }
    const dateTimeParts = options.needsDateTime
      ? await resolveMediaDateTimeParts(file, options.fallbackNow)
      : undefined;
    items.push({
      originalFile: file,
      blob: file,
      mimeType: file.type || "application/octet-stream",
      extension: resolveFileExtension(file),
      converted: false,
      skippedReason: "none-mode",
      dateTimeParts,
    });
  }
  return items;
}

async function readOptionalGifBytes(
  file: File,
): Promise<Uint8Array | undefined> {
  if (!isGifFile(file)) {
    return undefined;
  }
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return undefined;
  }
}

/**
 * WASM (`@jsquash/webp` / `@jsquash/avif`) + ES Module Web Worker を用いた
 * 送信前画像変換・Exif 日時抽出・マルチ SNS バイナリ共有・出力ファイル名差し替えを担うサービスクラス。
 */
export class ImageConverterService {
  private worker: Worker | null = null;
  private readonly pendingRejectors = new Set<(error: Error) => void>();
  private readonly customEncoder?: SingleImageEncoder;

  constructor(customEncoder?: SingleImageEncoder) {
    this.customEncoder = customEncoder;
  }

  /**
   * 添付ファイル配列を現在の画像変換設定に従って 1 回だけ準備（Exif 日時抽出および必要な場合のみ WASM エンコード）し、 複数 SNS 間で
   * `Blob` を共有できる `PreparedMediaItem[]` を返す。
   */
  async prepareBatch(
    files: readonly File[],
    settings: ImageConvertSettings,
    options?: {
      onProgress?: (progress: ImageConvertProgress) => void;
      signal?: AbortSignal;
      fallbackNow?: Date;
    },
  ): Promise<PreparedMediaItem[]> {
    const totalCount = files.length;
    if (totalCount === 0) {
      return [];
    }

    assertNoSvgInFiles(files);

    const fallbackNow = options?.fallbackNow ?? new Date();
    const needsDateTime = settings.fileNameMode === "template";

    if (settings.format === "none") {
      return prepareNoneModeBatch(files, {
        signal: options?.signal,
        needsDateTime,
        fallbackNow,
      });
    }

    const prepared: PreparedMediaItem[] = [];

    for (let i = 0; i < totalCount; i += 1) {
      if (options?.signal?.aborted) {
        throw new DOMException("画像変換をキャンセルしました。", "AbortError");
      }

      const file = files[i];
      if (!file) continue;
      options?.onProgress?.({
        currentIndex: i + 1,
        totalCount,
        fileName: file.name,
        percent: Math.round((i / totalCount) * 100),
      });

      const item = await this.prepareConvertItem(
        file,
        settings.format,
        settings,
        {
          signal: options?.signal,
          needsDateTime,
          fallbackNow,
        },
      );
      prepared.push(item);

      options?.onProgress?.({
        currentIndex: i + 1,
        totalCount,
        fileName: file.name,
        percent: Math.round(((i + 1) / totalCount) * 100),
      });
    }

    return prepared;
  }

  private async prepareConvertItem(
    file: File,
    format: "webp" | "avif",
    settings: ImageConvertSettings,
    options: {
      signal?: AbortSignal;
      needsDateTime: boolean;
      fallbackNow: Date;
    },
  ): Promise<PreparedMediaItem> {
    const dateTimeParts = options.needsDateTime
      ? await resolveMediaDateTimeParts(file, options.fallbackNow)
      : undefined;
    const gifBytes = await readOptionalGifBytes(file);
    const skipReason = detectImageSkipReason(file, format, gifBytes);
    if (skipReason) {
      return {
        originalFile: file,
        blob: file,
        mimeType: file.type || "application/octet-stream",
        extension: resolveFileExtension(file),
        converted: false,
        skippedReason: skipReason,
        dateTimeParts,
      };
    }

    const encoded = await this.encodeSingle(
      file,
      format,
      settings,
      options.signal,
    );
    return {
      originalFile: file,
      blob: encoded.blob,
      mimeType: encoded.mimeType,
      extension: encoded.extension,
      converted: true,
      selectedQuality: encoded.selectedQuality,
      estimatedSsim: encoded.estimatedSsim,
      dateTimeParts,
    };
  }

  /**
   * 事前準備済み `PreparedMediaItem[]` から、特定 SNS ターゲット用の `File[]` を組み立てる。
   *
   * - WASM エンコード済みの `Blob`（または無変換原本
   *   `File`）を再エンコードせずそのまま再利用し、送信直前に設定に従ってファイル名を解決する。
   * - AVIF 非対応ターゲット宛てに AVIF が含まれる場合は、互換形式（WebP / JPEG）へ自動フォールバックする。
   */
  async materializeFilesForTarget(
    preparedItems: readonly PreparedMediaItem[],
    target: PostTarget,
    settings: ImageConvertSettings,
    options?: {
      timestamp?: Date;
      fallbackCache?: Map<
        PreparedMediaItem,
        { blob: Blob; mimeType: string; extension: string }
      >;
    },
  ): Promise<File[]> {
    const timestamp = options?.timestamp ?? new Date();
    const fallbackCache = options?.fallbackCache;
    const sliced = preparedItems.slice(0, target.maxFiles);
    const totalCount = sliced.length;
    const needsAvifFallback = targetRequiresAvifFallback(target);
    const usedNames = new Set<string>();
    const result: File[] = [];

    for (let i = 0; i < sliced.length; i += 1) {
      const item = sliced[i];
      if (!item) continue;

      const resolvedDateTime =
        item.dateTimeParts ??
        (item.originalFile.lastModified > 0
          ? dateToLocalDateTimeParts(
              new Date(item.originalFile.lastModified),
              "lastModified",
            )
          : dateToLocalDateTimeParts(timestamp, "now"));

      if (
        needsAvifFallback &&
        (item.mimeType.toLowerCase() === "image/avif" ||
          item.extension === "avif")
      ) {
        let compat = fallbackCache?.get(item);
        if (!compat) {
          compat = await this.encodeAvifFallback(item.originalFile, settings);
          fallbackCache?.set(item, compat);
        }

        const fileName = formatMediaFileName({
          mode: settings.fileNameMode,
          template: settings.fileNameTemplate,
          targetType: target.type,
          extension: compat.extension,
          originalName: item.originalFile.name,
          dateTime: resolvedDateTime,
          index: i,
          totalCount,
          usedNames,
        });

        result.push(
          new File([compat.blob], fileName, {
            type: compat.mimeType,
            lastModified: item.originalFile.lastModified,
          }),
        );
        continue;
      }

      if (
        settings.format === "none" &&
        settings.fileNameMode === "original" &&
        item.originalFile.name.trim().length > 0
      ) {
        const lowerName = item.originalFile.name.trim().toLowerCase();
        if (!usedNames.has(lowerName)) {
          usedNames.add(lowerName);
          result.push(item.originalFile);
          continue;
        }
      }

      const fileName = formatMediaFileName({
        mode: settings.fileNameMode,
        template: settings.fileNameTemplate,
        targetType: target.type,
        extension: item.extension,
        originalName: item.originalFile.name,
        dateTime: resolvedDateTime,
        index: i,
        totalCount,
        usedNames,
      });

      result.push(
        new File([item.blob], fileName, {
          type: item.mimeType,
          lastModified: item.originalFile.lastModified,
        }),
      );
    }

    return result;
  }

  /** Worker を破棄してリソースを解放する */
  dispose(): void {
    const abortError = new DOMException(
      "画像変換 Worker が破棄されました。",
      "AbortError",
    );
    for (const rejectPending of Array.from(this.pendingRejectors)) {
      rejectPending(abortError);
    }
    this.pendingRejectors.clear();

    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private async encodeAvifFallback(
    sourceFile: File,
    settings: ImageConvertSettings,
  ): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    try {
      return await this.encodeSingle(sourceFile, "webp", {
        ...settings,
        format: "webp",
        webpLossless: false,
        webpQuality: Math.max(80, settings.webpQuality),
      });
    } catch {
      const jpeg = await encodeViaCanvasJpeg(sourceFile);
      if (jpeg) {
        return jpeg;
      }
      return {
        blob: sourceFile,
        mimeType: sourceFile.type || "image/avif",
        extension: resolveFileExtension(sourceFile),
      };
    }
  }

  private async encodeSingle(
    sourceBlob: Blob,
    format: "webp" | "avif",
    settings: ImageConvertSettings,
    signal?: AbortSignal,
  ): Promise<EncodedImageOutput> {
    const sourceMeta =
      sourceBlob instanceof File
        ? { name: sourceBlob.name, type: sourceBlob.type }
        : { name: "", type: sourceBlob.type };
    if (isSvgFile(sourceMeta)) {
      throw new Error(
        "SVG 画像はセキュリティおよび画像変換非対応のため変換できません。",
      );
    }

    if (this.customEncoder) {
      return this.customEncoder(sourceBlob, format, settings, signal);
    }

    if (typeof Worker === "undefined") {
      throw new Error(
        "この環境では Web Worker が利用できないため画像変換を実行できません。",
      );
    }

    if (signal?.aborted) {
      throw new DOMException("画像変換をキャンセルしました。", "AbortError");
    }

    let decodedPayload:
      { rgbaBuffer: ArrayBuffer; width: number; height: number } | undefined;
    if (typeof OffscreenCanvas === "undefined") {
      decodedPayload = await decodeOnMainThread(sourceBlob);
    }

    const worker = this.ensureWorker();
    const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    return new Promise<EncodedImageOutput>((resolve, reject) => {
      const rejectPending = (err: Error): void => {
        cleanup();
        reject(err);
      };

      const cleanup = (): void => {
        this.pendingRejectors.delete(rejectPending);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };

      const onAbort = (): void => {
        cleanup();
        this.dispose();
        reject(
          new DOMException("画像変換をキャンセルしました。", "AbortError"),
        );
      };

      const onError = (event: ErrorEvent): void => {
        cleanup();
        this.dispose();
        reject(
          new Error(
            event.message || "画像変換 Worker でエラーが発生しました。",
          ),
        );
      };

      const onMessage = (event: MessageEvent<WorkerEncodeResponse>): void => {
        const data = event.data;
        if (!data || data.requestId !== requestId) {
          return;
        }
        cleanup();
        if (data.ok) {
          resolve({
            blob: new Blob([data.buffer], { type: data.mimeType }),
            mimeType: data.mimeType,
            extension: data.extension,
            selectedQuality: data.selectedQuality,
            estimatedSsim: data.estimatedSsim,
          });
        } else {
          reject(new Error(data.error));
        }
      };

      this.pendingRejectors.add(rejectPending);
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      signal?.addEventListener("abort", onAbort, { once: true });

      const sharedSettings = {
        qualityMode: settings.qualityMode,
        targetSsim: settings.targetSsim,
        maxFileSizeKb: settings.maxFileSizeKb,
        webpLossless: settings.webpLossless,
        webpQuality: settings.webpQuality,
        avifQuality: settings.avifQuality,
        avifSpeed: settings.avifSpeed,
      };

      if (decodedPayload) {
        worker.postMessage(
          {
            requestId,
            format,
            rgbaBuffer: decodedPayload.rgbaBuffer,
            width: decodedPayload.width,
            height: decodedPayload.height,
            ...sharedSettings,
          },
          [decodedPayload.rgbaBuffer],
        );
      } else {
        worker.postMessage({
          requestId,
          format,
          blob: sourceBlob,
          ...sharedSettings,
        });
      }
    });
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL("./mediaConverter.worker.ts", import.meta.url),
        { type: "module" },
      );
    }
    return this.worker;
  }
}

/** アプリ全体で共有する `ImageConverterService` インスタンス */
export const imageConverterService = new ImageConverterService();
