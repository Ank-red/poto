import { searchAutoQualityEncode } from "./mediaAutoQualitySearch.ts";
import type { RgbaImageBuffer } from "./mediaQualityMetrics.ts";
import { isSvgFile, validateImageDimensions } from "./mediaTypes.ts";
import type { ImageConvertQualityMode } from "./mediaTypes.ts";

type EncodeTargetFormat = "webp" | "avif";

interface WorkerEncodeRequest {
  requestId: string;
  format: EncodeTargetFormat;
  /** 既にデコード済み RGBA バッファがある場合は直接渡す（OffscreenCanvas 非対応時のフォールバック用） */
  rgbaBuffer?: ArrayBuffer;
  width?: number;
  height?: number;
  /** Worker 内で `createImageBitmap` + `OffscreenCanvas` によりデコードする元 Blob */
  blob?: Blob;
  qualityMode: ImageConvertQualityMode;
  targetSsim: number;
  maxFileSizeKb: number;
  webpLossless: boolean;
  webpQuality: number;
  avifQuality: number;
  avifSpeed: number;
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

function toImageData(buffer: RgbaImageBuffer): ImageData {
  if (buffer instanceof ImageData) {
    return buffer;
  }
  return new ImageData(
    new Uint8ClampedArray(buffer.data),
    buffer.width,
    buffer.height,
  );
}

async function decodeToImageData(
  request: WorkerEncodeRequest,
): Promise<ImageData> {
  if (request.rgbaBuffer && request.width && request.height) {
    validateImageDimensions(request.width, request.height);
    return new ImageData(
      new Uint8ClampedArray(request.rgbaBuffer),
      request.width,
      request.height,
    );
  }

  if (!request.blob) {
    throw new Error("変換対象の画像データが指定されていません。");
  }

  if (isSvgFile({ type: request.blob.type })) {
    throw new Error(
      "SVG 画像はセキュリティおよび画像変換非対応のため変換できません。",
    );
  }

  if (
    typeof createImageBitmap !== "function" ||
    typeof OffscreenCanvas === "undefined"
  ) {
    throw new Error(
      "このブラウザの Web Worker は OffscreenCanvas に対応していません。",
    );
  }

  const bitmap = await createImageBitmap(request.blob);
  try {
    validateImageDimensions(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error(
        "画像デコード用の 2D コンテキストを取得できませんでした。",
      );
    }
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

self.addEventListener("message", (event: MessageEvent<WorkerEncodeRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      const imageData = await decodeToImageData(req);

      let encodedBuffer: ArrayBuffer;
      let mimeType: string;
      let extension: string;
      let selectedQuality: number | undefined;
      let estimatedSsim: number | undefined;

      if (req.format === "webp") {
        // 初期バンドル肥大化を防ぐため Worker 内で動的 import する
        const { default: encodeWebp } = await import("@jsquash/webp/encode");
        if (req.qualityMode === "auto" && !req.webpLossless) {
          const { default: decodeWebp } = await import("@jsquash/webp/decode");
          const searched = await searchAutoQualityEncode({
            format: "webp",
            sourceImage: imageData,
            targetSsim: req.targetSsim,
            maxFileSizeKb: req.maxFileSizeKb,
            avifSpeed: req.avifSpeed,
            encode: ({ image, quality }) =>
              encodeWebp(toImageData(image), {
                lossless: 0,
                quality,
              }),
            decode: (encoded) => decodeWebp(encoded),
          });
          encodedBuffer = searched.buffer;
          selectedQuality = searched.selectedQuality;
          estimatedSsim = searched.proxySsim;
        } else {
          encodedBuffer = await encodeWebp(imageData, {
            lossless: req.webpLossless ? 1 : 0,
            quality: req.webpQuality,
          });
        }
        mimeType = "image/webp";
        extension = "webp";
      } else {
        const { default: encodeAvif } = await import("@jsquash/avif/encode");
        if (req.qualityMode === "auto") {
          const { default: decodeAvif } = await import("@jsquash/avif/decode");
          const searched = await searchAutoQualityEncode({
            format: "avif",
            sourceImage: imageData,
            targetSsim: req.targetSsim,
            maxFileSizeKb: req.maxFileSizeKb,
            avifSpeed: req.avifSpeed,
            encode: ({ image, quality, speed }) =>
              encodeAvif(toImageData(image), {
                quality,
                speed: speed ?? req.avifSpeed,
              }),
            decode: async (encoded) => {
              const decoded = await decodeAvif(encoded);
              if (!decoded) {
                throw new Error("AVIF デコード検証に失敗しました。");
              }
              return decoded;
            },
          });
          encodedBuffer = searched.buffer;
          selectedQuality = searched.selectedQuality;
          estimatedSsim = searched.proxySsim;
        } else {
          encodedBuffer = await encodeAvif(imageData, {
            quality: req.avifQuality,
            speed: req.avifSpeed,
          });
        }
        mimeType = "image/avif";
        extension = "avif";
      }

      const response: WorkerEncodeResponse = {
        requestId: req.requestId,
        ok: true,
        buffer: encodedBuffer,
        mimeType,
        extension,
        selectedQuality,
        estimatedSsim,
      };
      self.postMessage(response, { transfer: [encodedBuffer] });
    } catch (error: unknown) {
      const response: WorkerEncodeResponse = {
        requestId: req.requestId,
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "画像の WASM エンコードに失敗しました。",
      };
      self.postMessage(response);
    }
  })();
});
