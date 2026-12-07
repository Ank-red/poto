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
    }
  | {
      requestId: string;
      ok: false;
      error: string;
    };

async function decodeToImageData(
  request: WorkerEncodeRequest,
): Promise<ImageData> {
  if (request.rgbaBuffer && request.width && request.height) {
    return new ImageData(
      new Uint8ClampedArray(request.rgbaBuffer),
      request.width,
      request.height,
    );
  }

  if (!request.blob) {
    throw new Error("変換対象の画像データが指定されていません。");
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

      if (req.format === "webp") {
        // 初期バンドル肥大化を防ぐため Worker 内で動的 import する
        const { default: encodeWebp } = await import("@jsquash/webp/encode");
        encodedBuffer = await encodeWebp(imageData, {
          lossless: req.webpLossless ? 1 : 0,
          quality: req.webpQuality,
        });
        mimeType = "image/webp";
        extension = "webp";
      } else {
        const { default: encodeAvif } = await import("@jsquash/avif/encode");
        encodedBuffer = await encodeAvif(imageData, {
          quality: req.avifQuality,
          speed: req.avifSpeed,
        });
        mimeType = "image/avif";
        extension = "avif";
      }

      const response: WorkerEncodeResponse = {
        requestId: req.requestId,
        ok: true,
        buffer: encodedBuffer,
        mimeType,
        extension,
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
