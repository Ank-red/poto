import { describe, expect, test } from "bun:test";
import {
  AUTO_SEARCH_AVIF_SPEED,
  searchAutoQualityEncode,
} from "../src/core/mediaAutoQualitySearch.ts";
import {
  buildTargetMediaFileName,
  detectImageSkipReason,
  formatDateStampForFileName,
  ImageConverterService,
  isAnimatedGifBytes,
  isImageConvertAbortError,
  isSvgFile,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  targetRequiresAvifFallback,
  validateImageDimensions,
} from "../src/core/mediaConverter.ts";
import {
  computeWeightedSsim,
  downscaleRgbaImage,
} from "../src/core/mediaQualityMetrics.ts";
import type { RgbaImageBuffer } from "../src/core/mediaQualityMetrics.ts";
import type { ImageConvertSettings } from "../src/core/mediaTypes.ts";
import { PostDispatcherService } from "../src/core/targetDispatcher.ts";
import type { PostTarget, TargetAdapter } from "../src/core/types.ts";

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

    expect(
      buildTargetMediaFileName("misskey", "avif", {
        timestamp: date,
        index: 0,
        totalCount: 1,
      }),
    ).toBe("misskey_20261207_090503.avif");
    expect(
      buildTargetMediaFileName("mastodon", "webp", {
        timestamp: date,
        index: 0,
        totalCount: 3,
      }),
    ).toBe("mastodon_20261207_090503_01.webp");
    expect(
      buildTargetMediaFileName("x", "webp", {
        timestamp: date,
        index: 2,
        totalCount: 3,
      }),
    ).toBe("x_20261207_090503_03.webp");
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

  test("SVG 入力の拒否および高解像度ピクセル数上限チェック (Decompression Bomb 対策) が機能する", async () => {
    expect(isSvgFile({ name: "vector.svg", type: "image/svg+xml" })).toBe(true);
    expect(isSvgFile({ name: "vector.svgz", type: "" })).toBe(true);
    expect(isSvgFile({ name: "photo.png", type: "image/png" })).toBe(false);

    // 解像度上限チェック
    expect(() => validateImageDimensions(4000, 3000)).not.toThrow();
    expect(() => validateImageDimensions(0, 100)).toThrow();
    expect(() => validateImageDimensions(-10, 100)).toThrow();
    expect(() => validateImageDimensions(Number.NaN, 100)).toThrow();
    expect(() => validateImageDimensions(MAX_IMAGE_DIMENSION + 1, 100)).toThrow(
      "最大辺上限",
    );
    // 単辺上限以内でも総ピクセル数上限 (40,000,000px) を超えれば拒否
    expect(() => validateImageDimensions(10_000, 5_000)).toThrow(
      "総ピクセル数",
    );
    expect(10_000 * 5_000).toBeGreaterThan(MAX_IMAGE_PIXELS);

    // prepareBatch は format に関わらず SVG ファイルを拒否する
    const converter = new ImageConverterService();
    const svgFile = new File(["<svg></svg>"], "xss.svg", {
      type: "image/svg+xml",
    });
    const baseSettings: ImageConvertSettings = {
      format: "webp",
      qualityMode: "manual",
      targetSsim: 0.95,
      maxFileSizeKb: 0,
      webpLossless: false,
      webpQuality: 80,
      avifQuality: 65,
      avifSpeed: 6,
    };

    await expect(
      converter.prepareBatch([svgFile], baseSettings),
    ).rejects.toThrow("SVG");
    await expect(
      converter.prepareBatch([svgFile], { ...baseSettings, format: "none" }),
    ).rejects.toThrow("SVG");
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
      qualityMode: "manual",
      targetSsim: 0.95,
      maxFileSizeKb: 0,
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
    const results = await dispatcher.dispatchPrepared(targets, {
      text: "マルチテスト",
      preparedItems: prepared,
      convertSettings: settings,
      timestamp: stamp,
    });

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
          qualityMode: "manual",
          targetSsim: 0.95,
          maxFileSizeKb: 0,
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

function createGradientRgba(width: number, height: number): RgbaImageBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      data[idx] = (x * 7 + y * 3) % 256;
      data[idx + 1] = (x * 3 + y * 11) % 256;
      data[idx + 2] = (x * 5 + y * 5) % 256;
      data[idx + 3] = 255;
    }
  }
  return { data, width, height };
}

function addLumaNoise(
  source: RgbaImageBuffer,
  amplitude: number,
): RgbaImageBuffer {
  const data = new Uint8ClampedArray(source.data);
  for (let i = 0; i < data.length; i += 4) {
    const sign = ((i / 4) % 2 === 0 ? 1 : -1) * amplitude;
    data[i] = Math.min(255, Math.max(0, data[i] + sign));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + sign));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + sign));
  }
  return { data, width: source.width, height: source.height };
}

describe("qualityMetrics & ab-av1 相当 2 段階自動品質探索", () => {
  test("computeWeightedSsim が完全一致=1.0・劣化による低下・極小画像安全性を満たす", () => {
    const img = createGradientRgba(32, 24);
    const identical = computeWeightedSsim(img, img);
    expect(identical.score).toBe(1);

    const mild = computeWeightedSsim(img, addLumaNoise(img, 10));
    const heavy = computeWeightedSsim(img, addLumaNoise(img, 55));
    expect(mild.score).toBeLessThan(1);
    expect(mild.score).toBeGreaterThan(heavy.score);
    expect(heavy.score).toBeGreaterThanOrEqual(0);

    // 1x1 や 3x5 の極小画像でも NaN にならない
    const tiny1x1 = createGradientRgba(1, 1);
    const tinyRes = computeWeightedSsim(tiny1x1, addLumaNoise(tiny1x1, 20));
    expect(Number.isFinite(tinyRes.score)).toBe(true);
    expect(tinyRes.score).toBeGreaterThanOrEqual(0);
    expect(tinyRes.score).toBeLessThanOrEqual(1);
  });

  test("downscaleRgbaImage が 1024px 以下を無縮小維持し、超過画像をアスペクト比維持で縮小する", () => {
    const small = createGradientRgba(800, 600);
    expect(downscaleRgbaImage(small, 1024)).toBe(small);

    const large = createGradientRgba(2048, 1024);
    const scaled = downscaleRgbaImage(large, 1024);
    expect(scaled.width).toBe(1024);
    expect(scaled.height).toBe(512);
    expect(scaled.data.length).toBe(1024 * 512 * 4);
  });

  test("searchAutoQualityEncode が Stage 1 (縮小プロキシ・speed:8・4ステップ) → Stage 2 (フル解像度1回) で最適品質を決定する", async () => {
    const fullImage = createGradientRgba(2000, 1000);
    const encodeCalls: Array<{
      width: number;
      height: number;
      quality: number;
      speed?: number;
    }> = [];

    // quality に応じてノイズ幅を減らし、模擬エンコードバッファへ (quality, width, height) を埋める
    const result = await searchAutoQualityEncode({
      format: "avif",
      sourceImage: fullImage,
      targetSsim: 0.95,
      avifSpeed: 4,
      searchSteps: 4,
      async encode({ image, quality, speed }) {
        encodeCalls.push({
          width: image.width,
          height: image.height,
          quality,
          speed,
        });
        const buf = new ArrayBuffer(12);
        const view = new DataView(buf);
        view.setUint32(0, image.width);
        view.setUint32(4, image.height);
        view.setUint32(8, quality);
        return buf;
      },
      async decode(encoded) {
        const view = new DataView(encoded);
        const w = view.getUint32(0);
        const h = view.getUint32(4);
        const q = view.getUint32(8);
        const base = downscaleRgbaImage(fullImage, 1024);
        expect(w).toBe(base.width);
        expect(h).toBe(base.height);
        // quality 60 以上ならノイズ極小 (SSIM >= 0.95)、60 未満はノイズ大 (SSIM < 0.95)
        const noiseAmp = Math.max(0, Math.round((80 - q) * 1.4));
        return addLumaNoise(base, noiseAmp);
      },
    });

    expect(result.proxyStepCount).toBe(4);
    expect(result.fullEncodeCount).toBe(1);
    expect(result.sizeLimitExceeded).toBe(false);
    expect(result.proxySsim).toBeGreaterThanOrEqual(0.95);

    // 最初の 4 回は縮小プロキシ (1024x512) かつ speed: 8 で走ること
    const proxyCalls = encodeCalls.slice(0, 4);
    expect(
      proxyCalls.every(
        (c) =>
          c.width === 1024 &&
          c.height === 512 &&
          c.speed === AUTO_SEARCH_AVIF_SPEED,
      ),
    ).toBe(true);

    // 最後の 1 回（Stage 2）はフル解像度 (2000x1000) かつ本番 speed: 4 で走ること
    const prodCall = encodeCalls[4];
    expect(prodCall).toEqual({
      width: 2000,
      height: 1000,
      quality: result.selectedQuality,
      speed: 4,
    });
  });

  test("maxFileSizeKb 超過時は品質を減衰させながら最大 2 回まで再エンコードする", async () => {
    // 1. Stage 1 で高品質(>=70)を選んだがサイズ超過し、Stage 2 の1回減衰再エンコードで上限内に収束するケース
    const bigImg = createGradientRgba(1200, 900);
    const smallSizes: number[] = [];
    const converged = await searchAutoQualityEncode({
      format: "webp",
      sourceImage: bigImg,
      targetSsim: 0.95,
      maxFileSizeKb: 10,
      avifSpeed: 6,
      searchSteps: 4,
      async encode({ image, quality }) {
        // q >= 60 は 25KB、q < 60 は 8KB
        const size = quality >= 60 ? 25 * 1024 : 8 * 1024;
        if (image.width === 1200) {
          smallSizes.push(quality);
        }
        return new ArrayBuffer(size);
      },
      async decode(encoded) {
        const proxy = downscaleRgbaImage(bigImg, 1024);
        // 25KB (q>=60) は無劣化、8KB (q<60) は大幅劣化として SSIM 判定
        return encoded.byteLength >= 25 * 1024
          ? proxy
          : addLumaNoise(proxy, 60);
      },
    });

    expect(converged.fullEncodeCount).toBe(2);
    expect(converged.sizeLimitExceeded).toBe(false);
    expect(converged.buffer.byteLength).toBe(8 * 1024);
    expect(smallSizes[0]).toBeGreaterThanOrEqual(60);
    expect(smallSizes[1]).toBeLessThan(60);

    // 2. 常に上限超過する極小サイズ上限 (1KB) を渡した場合、Stage 2 は 1 + 最大 2 = 計 3 回で打ち切る
    const stage2Qualities: number[] = [];
    let stepIndex = 0;
    const alwaysOver = await searchAutoQualityEncode({
      format: "webp",
      sourceImage: createGradientRgba(1600, 1200),
      targetSsim: 0.95,
      maxFileSizeKb: 1,
      avifSpeed: 6,
      searchSteps: 4,
      async encode({ image, quality }) {
        stepIndex += 1;
        if (image.width === 1600) {
          stage2Qualities.push(quality);
        }
        return new ArrayBuffer(20 * 1024); // 常に 20KB > 1KB
      },
      async decode() {
        // 常に最低 SSIM 未達（最高品質 95 を選ばせる）
        return createGradientRgba(1024, 768);
      },
    });

    expect(stepIndex).toBe(4 + 3);
    expect(alwaysOver.proxyStepCount).toBe(4);
    expect(alwaysOver.fullEncodeCount).toBe(3); // 初回 1 + 再エンコード最大 2
    expect(alwaysOver.sizeLimitExceeded).toBe(true);
    expect(stage2Qualities).toHaveLength(3);
    expect(stage2Qualities[0]).toBeGreaterThan(stage2Qualities[1]);
    expect(stage2Qualities[1]).toBeGreaterThan(stage2Qualities[2]);
  });
});
