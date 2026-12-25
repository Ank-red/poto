import {
  computeWeightedSsim,
  DEFAULT_PROXY_MAX_EDGE,
  downscaleRgbaImage,
} from "./mediaQualityMetrics";
import type { RgbaImageBuffer } from "./mediaQualityMetrics";

/** 自動品質探索の既定目標 SSIM（0.95） */
const DEFAULT_TARGET_SSIM = 0.95;

/** 設定可能な目標 SSIM 下限・上限 */
const MIN_TARGET_SSIM = 0.75;
const MAX_TARGET_SSIM = 0.99;

/** AVIF 縮小プロキシ探索時に強制適用する高速プリセット */
export const AUTO_SEARCH_AVIF_SPEED = 8;

/** 二分探索の既定ステップ数（3〜4ステップ） */
const DEFAULT_SEARCH_STEPS = 4;

/** `maxFileSizeKb` 超過時の品質減衰再エンコード最大回数 */
const MAX_SIZE_FALLBACK_REENCODES = 2;

const MIN_SEARCH_QUALITY = 15;
const MAX_SEARCH_QUALITY = 95;
const MIN_FALLBACK_QUALITY = 10;

/** 自動品質探索からエンコーダへ渡されるパラメータ */
export interface AutoQualityEncodeParams {
  /** エンコード対象の RGBA バッファ */
  image: RgbaImageBuffer;
  /** 試行品質（1〜100） */
  quality: number;
  /** AVIF エンコード時の速度プリセット（縮小プロキシ探索時は `8`） */
  speed?: number;
}

/** 2 段階自動品質探索の実行引数 */
export interface AutoQualitySearchOptions {
  /** 出力フォーマット */
  format: "webp" | "avif";
  /** フル解像度の元画像バッファ */
  sourceImage: RgbaImageBuffer;
  /** 目標 SSIM（例: `0.95`） */
  targetSsim: number;
  /** 任意の最大ファイルサイズ上限（KB、`0` または未指定で無制限） */
  maxFileSizeKb?: number;
  /** 本番 AVIF エンコード時の速度プリセット（0〜10） */
  avifSpeed: number;
  /** Stage 1 縮小プロキシの長辺上限（既定: 1024px） */
  proxyMaxEdge?: number;
  /** 二分探索ステップ数（3〜4、既定: 4） */
  searchSteps?: number;
  /** エンコーダ関数（Worker 内の WASM エンコードまたはテスト用モック） */
  encode: (params: AutoQualityEncodeParams) => Promise<ArrayBuffer>;
  /** デコーダ関数（プロキシ圧縮結果の SSIM 計測用） */
  decode: (encoded: ArrayBuffer) => Promise<RgbaImageBuffer>;
}

/** 2 段階自動品質探索の実行結果 */
export interface AutoQualitySearchResult {
  /** 最終的に出力された本番フル解像度バイナリ */
  buffer: ArrayBuffer;
  /** 最終採用品質（1〜100） */
  selectedQuality: number;
  /** 縮小プロキシ探索時の測定 SSIM */
  proxySsim: number;
  /** Stage 1 で実行した二分探索ステップ数 */
  proxyStepCount: number;
  /** Stage 2 で実行した本番フル解像度エンコード回数（1〜3） */
  fullEncodeCount: number;
  /** 2 回のサイズ減衰再エンコード後も `maxFileSizeKb` を超えていたか */
  sizeLimitExceeded: boolean;
}

function clampTargetSsim(targetSsim: number): number {
  if (!Number.isFinite(targetSsim)) {
    return DEFAULT_TARGET_SSIM;
  }
  return Math.min(MAX_TARGET_SSIM, Math.max(MIN_TARGET_SSIM, targetSsim));
}

function computeNextFallbackQuality(
  currentQuality: number,
  currentBytes: number,
  maxBytes: number,
  attemptIndex: number,
): number {
  const ratio = Math.min(0.99, Math.max(0.1, maxBytes / currentBytes));
  const multiplier = attemptIndex === 0 ? 0.9 : 1.3;
  const minDrop = attemptIndex === 0 ? 8 : 12;
  const rawDrop = Math.round(currentQuality * (1 - ratio) * multiplier);
  const drop = Math.max(minDrop, rawDrop);
  return Math.max(MIN_FALLBACK_QUALITY, currentQuality - drop);
}

/**
 * `ab-av1` に着想を得た 2 段階方式の自動品質／最大サイズ探索を実行する。
 *
 * 1. **Stage 1（縮小プロキシ二分探索）**:
 *    長辺最大 1024px の縮小プロキシ（AVIF 時は高速プリセット `speed: 8`）に対して
 *    3〜4 ステップの二分探索を行い、YCbCr 重み付き SSIM が `targetSsim` 以上となる最小品質を探索する。
 * 2. **Stage 2（本番フル解像度エンコード＋サイズ上限調整）**:
 *    決定品質・本番プリセットでフル解像度を 1 回エンコードする。
 *    `maxFileSizeKb` を超えた場合のみ品質を減衰させて再エンコード（最大 2 回）する。
 */
export async function searchAutoQualityEncode(
  options: AutoQualitySearchOptions,
): Promise<AutoQualitySearchResult> {
  const targetSsim = clampTargetSsim(options.targetSsim);
  const proxyMaxEdge = options.proxyMaxEdge ?? DEFAULT_PROXY_MAX_EDGE;
  const steps = Math.min(
    4,
    Math.max(3, Math.round(options.searchSteps ?? DEFAULT_SEARCH_STEPS)),
  );
  const searchSpeed =
    options.format === "avif" ? AUTO_SEARCH_AVIF_SPEED : undefined;
  const prodSpeed = options.format === "avif" ? options.avifSpeed : undefined;

  // Stage 1: 縮小プロキシ生成と 3〜4 ステップ二分探索
  const proxy = downscaleRgbaImage(options.sourceImage, proxyMaxEdge);
  let low = MIN_SEARCH_QUALITY;
  let high = MAX_SEARCH_QUALITY;
  let bestQualifyingQuality: number | null = null;
  let bestQualifyingSsim = 0;
  let highestSsim = -1;
  let proxyStepCount = 0;

  for (let step = 0; step < steps && low <= high; step += 1) {
    const mid = Math.floor((low + high) / 2);
    const encodedProxy = await options.encode({
      image: proxy,
      quality: mid,
      speed: searchSpeed,
    });
    const decodedProxy = await options.decode(encodedProxy);
    const ssimResult = computeWeightedSsim(proxy, decodedProxy);
    proxyStepCount += 1;

    if (ssimResult.score > highestSsim) {
      highestSsim = ssimResult.score;
    }

    if (ssimResult.score >= targetSsim) {
      bestQualifyingQuality = mid;
      bestQualifyingSsim = ssimResult.score;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  const chosenQuality = bestQualifyingQuality ?? MAX_SEARCH_QUALITY;
  const proxySsim =
    bestQualifyingQuality !== null
      ? bestQualifyingSsim
      : Math.max(0, highestSsim);

  // Stage 2: 本番フル解像度エンコード（1 回）＋サイズ上限超過時の段階減衰（最大 2 回）
  let currentQuality = chosenQuality;
  let currentBuffer = await options.encode({
    image: options.sourceImage,
    quality: currentQuality,
    speed: prodSpeed,
  });
  let fullEncodeCount = 1;

  const maxBytes =
    typeof options.maxFileSizeKb === "number" &&
    Number.isFinite(options.maxFileSizeKb) &&
    options.maxFileSizeKb > 0
      ? Math.round(options.maxFileSizeKb * 1024)
      : 0;

  if (maxBytes > 0) {
    for (
      let attempt = 0;
      attempt < MAX_SIZE_FALLBACK_REENCODES &&
      currentBuffer.byteLength > maxBytes &&
      currentQuality > MIN_FALLBACK_QUALITY;
      attempt += 1
    ) {
      const nextQuality = computeNextFallbackQuality(
        currentQuality,
        currentBuffer.byteLength,
        maxBytes,
        attempt,
      );
      if (nextQuality >= currentQuality) {
        break;
      }

      currentQuality = nextQuality;
      currentBuffer = await options.encode({
        image: options.sourceImage,
        quality: currentQuality,
        speed: prodSpeed,
      });
      fullEncodeCount += 1;
    }
  }

  return {
    buffer: currentBuffer,
    selectedQuality: currentQuality,
    proxySsim,
    proxyStepCount,
    fullEncodeCount,
    sizeLimitExceeded: maxBytes > 0 && currentBuffer.byteLength > maxBytes,
  };
}
