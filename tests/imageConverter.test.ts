import { describe, expect, test } from "bun:test";
import {
  buildTargetMediaFileName,
  detectImageSkipReason,
  formatDateStampForFileName,
  ImageConverterService,
  isAnimatedGifBytes,
  isImageConvertAbortError,
  targetRequiresAvifFallback,
} from "../src/core/media/imageConverter";
import type { ImageConvertSettings } from "../src/core/media/types";
import { PostDispatcherService } from "../src/core/targets/dispatcher";
import type { PostTarget, TargetAdapter } from "../src/core/types";

/** テスト用の最小 GIF89a バイナリ（指定フレーム数）を構築する */
function buildMinimalGifBytes(frameCount: number): Uint8Array {
  const bytes: number[] = [
    // "GIF89a"
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    // Logical Screen Descriptor (1x1, packed=0x00, no GCT)
    0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  ];
  for (let i = 0; i < frameCount; i += 1) {
    // Image Descriptor (0x2C) + 9 bytes + LZW min code size (2) + empty sub-block (0)
    bytes.push(
      0x2c,
      0x00,
      0x00,
      0x00,
      0x00,
      0x01,
      0x00,
      0x01,
      0x00,
      0x00,
      0x02,
      0x00,
    );
  }
  bytes.push(0x3b); // Trailer
  return new Uint8Array(bytes);
}

describe("画像変換: ファイル名生成・無変換保護・GIF判定", () => {
  test("buildTargetMediaFileName が SNS_日付.<ext> と複数枚連番を正しく生成する", () => {
    const date = new Date(2026, 11, 7, 9, 5, 3); // 2026-12-07 09:05:03 ローカル時刻
    expect(formatDateStampForFileName(date)).toBe("20261207_090503");

    expect(buildTargetMediaFileName("misskey", "avif", date, 0, 1)).toBe(
      "misskey_20261207_090503.avif",
    );
    expect(buildTargetMediaFileName("mastodon", "webp", date, 0, 3)).toBe(
      "mastodon_20261207_090503_01.webp",
    );
    expect(buildTargetMediaFileName("x", "webp", date, 2, 3)).toBe(
      "x_20261207_090503_03.webp",
    );
  });

  test("動画・アニメーションGIF・AVIF指定時の既AVIF・無変換モードを無変換保護と判定する", () => {
    const staticGif = buildMinimalGifBytes(1);
    const animatedGif = buildMinimalGifBytes(2);

    expect(isAnimatedGifBytes(staticGif)).toBe(false);
    expect(isAnimatedGifBytes(animatedGif)).toBe(true);

    expect(
      detectImageSkipReason({ name: "photo.png", type: "image/png" }, "none"),
    ).toBe("none-mode");
    expect(
      detectImageSkipReason({ name: "movie.mp4", type: "video/mp4" }, "webp"),
    ).toBe("video");
    expect(
      detectImageSkipReason(
        { name: "anim.gif", type: "image/gif" },
        "webp",
        animatedGif,
      ),
    ).toBe("animated-gif");
    expect(
      detectImageSkipReason(
        { name: "static.gif", type: "image/gif" },
        "webp",
        staticGif,
      ),
    ).toBeNull();
    expect(
      detectImageSkipReason(
        { name: "already.avif", type: "image/avif" },
        "avif",
      ),
    ).toBe("already-avif");
    // WebP 変換指定時の PNG は変換対象
    expect(
      detectImageSkipReason({ name: "photo.png", type: "image/png" }, "webp"),
    ).toBeNull();
  });

  test("X OAuth および AVIF 非対応 Mastodon を AVIF フォールバック対象として検出する", () => {
    const xOAuth: PostTarget = {
      id: "x-oauth",
      name: "X",
      type: "x",
      xMode: "oauth",
      maxTextLength: 280,
      maxFiles: 4,
      enabled: true,
    };
    const misskey: PostTarget = {
      id: "mk",
      name: "Misskey",
      type: "misskey",
      maxTextLength: 3000,
      maxFiles: 16,
      enabled: true,
    };
    const mastodonNoAvif: PostTarget = {
      id: "md-1",
      name: "Mastodon",
      type: "mastodon",
      mastodonSupportedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      maxTextLength: 500,
      maxFiles: 4,
      enabled: true,
    };
    const mastodonWithAvif: PostTarget = {
      id: "md-2",
      name: "MastodonAVIF",
      type: "mastodon",
      mastodonSupportedMimeTypes: ["image/jpeg", "image/avif"],
      maxTextLength: 500,
      maxFiles: 4,
      enabled: true,
    };

    expect(targetRequiresAvifFallback(xOAuth)).toBe(true);
    expect(targetRequiresAvifFallback(misskey)).toBe(false);
    expect(targetRequiresAvifFallback(mastodonNoAvif)).toBe(true);
    expect(targetRequiresAvifFallback(mastodonWithAvif)).toBe(false);
  });
});

describe("ImageConverterService & PostDispatcherService 連携", () => {
  test("マルチ SNS 投稿で WASM エンコードを1回だけ実行し、送信直前にファイル名差し替え＆X AVIFフォールバックを行う", async () => {
    const encodeCalls: Array<{ format: string }> = [];
    const converter = new ImageConverterService(async (_blob, format) => {
      encodeCalls.push({ format });
      if (format === "avif") {
        return {
          blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/avif" }),
          mimeType: "image/avif",
          extension: "avif",
        };
      }
      return {
        blob: new Blob([new Uint8Array([4, 5, 6])], { type: "image/webp" }),
        mimeType: "image/webp",
        extension: "webp",
      };
    });

    const settings: ImageConvertSettings = {
      format: "avif",
      webpLossless: false,
      webpQuality: 82,
      avifQuality: 65,
      avifSpeed: 6,
    };

    const pngFile = new File([new Uint8Array([9, 9, 9])], "camera.png", {
      type: "image/png",
    });
    const videoFile = new File([new Uint8Array([7, 7])], "clip.mp4", {
      type: "video/mp4",
    });

    const progressSteps: number[] = [];
    const prepared = await converter.prepareBatch(
      [pngFile, videoFile],
      settings,
      {
        onProgress: (p) => progressSteps.push(p.percent),
      },
    );

    // 画像は1回だけ AVIF エンコードされ、動画は無変換保護される
    expect(encodeCalls).toEqual([{ format: "avif" }]);
    expect(prepared[0].converted).toBe(true);
    expect(prepared[1].converted).toBe(false);
    expect(prepared[1].skippedReason).toBe("video");
    expect(progressSteps[progressSteps.length - 1]).toBe(100);

    const receivedFiles = new Map<string, File[]>();
    const makeAdapter = (
      type: "misskey" | "mastodon" | "x",
    ): TargetAdapter => ({
      type,
      async post(target, payload) {
        receivedFiles.set(target.id, payload.files);
        return {
          targetId: target.id,
          targetName: target.name,
          targetType: type,
          ok: true,
          uploadedFileCount: payload.files.length,
        };
      },
    });

    const dispatcher = new PostDispatcherService(
      {
        misskey: makeAdapter("misskey"),
        mastodon: makeAdapter("mastodon"),
        x: makeAdapter("x"),
      },
      converter,
    );

    const targets: PostTarget[] = [
      {
        id: "mk-1",
        name: "Misskey",
        type: "misskey",
        maxTextLength: 3000,
        maxFiles: 16,
        enabled: true,
      },
      {
        id: "md-1",
        name: "Mastodon",
        type: "mastodon",
        mastodonSupportedMimeTypes: ["image/avif", "image/webp"],
        maxTextLength: 500,
        maxFiles: 4,
        enabled: true,
      },
      {
        id: "x-1",
        name: "X",
        type: "x",
        xMode: "oauth",
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
    ];

    const stamp = new Date(2026, 11, 7, 14, 30, 0);
    const results = await dispatcher.dispatchPrepared(
      targets,
      "マルチテスト",
      prepared,
      settings,
      stamp,
    );

    expect(results.every((r) => r.ok)).toBe(true);
    // Misskey と Mastodon は1回の AVIF エンコードを再利用し、X OAuth 分だけ WebP 互換フォールバックが1回走る
    expect(encodeCalls).toEqual([{ format: "avif" }, { format: "webp" }]);

    const mkFiles = receivedFiles.get("mk-1")!;
    expect(mkFiles[0].name).toBe("misskey_20261207_143000_01.avif");
    expect(mkFiles[0].type).toBe("image/avif");
    expect(mkFiles[1].name).toBe("clip.mp4");

    const mdFiles = receivedFiles.get("md-1")!;
    expect(mdFiles[0].name).toBe("mastodon_20261207_143000_01.avif");

    const xFiles = receivedFiles.get("x-1")!;
    expect(xFiles[0].name).toBe("x_20261207_143000_01.webp");
    expect(xFiles[0].type).toBe("image/webp");
  });

  test("AbortSignal で変換を中断できる", async () => {
    const converter = new ImageConverterService(async () => ({
      blob: new Blob([]),
      mimeType: "image/webp",
      extension: "webp",
    }));
    const controller = new AbortController();
    controller.abort();

    const file = new File([new Uint8Array([1])], "a.png", {
      type: "image/png",
    });

    let caught: unknown;
    try {
      await converter.prepareBatch(
        [file],
        {
          format: "webp",
          webpLossless: false,
          webpQuality: 80,
          avifQuality: 65,
          avifSpeed: 6,
        },
        { signal: controller.signal },
      );
    } catch (error) {
      caught = error;
    }

    expect(isImageConvertAbortError(caught)).toBe(true);
  });
});
