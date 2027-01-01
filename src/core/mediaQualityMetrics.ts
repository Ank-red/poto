/** SSIM 算出用の RGBA ピクセルバッファ表現（`ImageData` と互換） */
export interface RgbaImageBuffer {
  /** RGBA 8bit 配列（長さ `width * height * 4`） */
  data: Uint8ClampedArray;
  /** 画像の幅（px） */
  width: number;
  /** 画像の高さ（px） */
  height: number;
}

/** YCbCr 各チャンネルの重み設定 */
export interface SsimChannelWeights {
  y: number;
  cb: number;
  cr: number;
}

/** 重み付き YCbCr SSIM 算出結果 */
export interface WeightedSsimResult {
  /** 重み付き総合 SSIM（0.0〜1.0） */
  score: number;
  /** 輝度 (Y) チャンネルの SSIM */
  y: number;
  /** 色差 (Cb) チャンネルの SSIM */
  cb: number;
  /** 色差 (Cr) チャンネルの SSIM */
  cr: number;
}

/** 人間の視覚特性（輝度重視）に基づく既定 YCbCr 重み（0.8 / 0.1 / 0.1） */
const DEFAULT_SSIM_WEIGHTS: SsimChannelWeights = {
  y: 0.8,
  cb: 0.1,
  cr: 0.1,
};

/** 品質探索用縮小プロキシの長辺上限（px） */
export const DEFAULT_PROXY_MAX_EDGE = 1024;

// SSIM 安定化定数 (L = 255, k1 = 0.01, k2 = 0.03)
const SSIM_C1 = (0.01 * 255) ** 2; // 6.5025
const SSIM_C2 = (0.03 * 255) ** 2; // 58.5225
const BLOCK_SIZE = 8;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

interface SsimSums {
  count: number;
  sumA: number;
  sumB: number;
  sumA2: number;
  sumB2: number;
  sumAB: number;
}

function computeSsimFromSums(sums: SsimSums): number {
  const { count, sumA, sumB, sumA2, sumB2, sumAB } = sums;
  if (count <= 0) {
    return 1;
  }
  const invN = 1 / count;
  const meanA = sumA * invN;
  const meanB = sumB * invN;
  const varA = Math.max(0, sumA2 * invN - meanA * meanA);
  const varB = Math.max(0, sumB2 * invN - meanB * meanB);
  const covAB = sumAB * invN - meanA * meanB;

  const numerator = (2 * meanA * meanB + SSIM_C1) * (2 * covAB + SSIM_C2);
  const denominator =
    (meanA * meanA + meanB * meanB + SSIM_C1) * (varA + varB + SSIM_C2);

  if (denominator <= 0) {
    return 1;
  }
  return clamp01(numerator / denominator);
}

/**
 * 2枚の同解像度 RGBA 画像について、BT.601 YCbCr 空間上の 8×8 ブロック単位 MSSIM と 重み付き総合
 * SSIM（`score`）を算出する。
 *
 * @param reference 基準画像（無劣化・元画像）
 * @param distorted 比較画像（エンコード→デコード後）
 * @param weights Y / Cb / Cr の重み（省略時は `0.8 / 0.1 / 0.1`）
 */
export function computeWeightedSsim(
  reference: RgbaImageBuffer,
  distorted: RgbaImageBuffer,
  weights: SsimChannelWeights = DEFAULT_SSIM_WEIGHTS,
): WeightedSsimResult {
  const { width, height } = reference;
  if (width <= 0 || height <= 0) {
    throw new Error("SSIM 計算対象の画像サイズが不正です。");
  }
  if (distorted.width !== width || distorted.height !== height) {
    throw new Error(
      `SSIM 計算対象の解像度が一致しません (${width}x${height} vs ${distorted.width}x${distorted.height})。`,
    );
  }

  const expectedLength = width * height * 4;
  if (
    reference.data.length < expectedLength ||
    distorted.data.length < expectedLength
  ) {
    throw new Error("RGBA バッファ長が画像サイズに対して不足しています。");
  }

  const ref = reference.data;
  const dist = distorted.data;
  const blockW = Math.min(BLOCK_SIZE, width);
  const blockH = Math.min(BLOCK_SIZE, height);

  let totalY = 0;
  let totalCb = 0;
  let totalCr = 0;
  let blockCount = 0;

  for (let by = 0; by < height; by += blockH) {
    const endY = Math.min(height, by + blockH);
    for (let bx = 0; bx < width; bx += blockW) {
      const endX = Math.min(width, bx + blockW);

      let count = 0;
      let sumYA = 0;
      let sumYB = 0;
      let sumYA2 = 0;
      let sumYB2 = 0;
      let sumYAB = 0;

      let sumCbA = 0;
      let sumCbB = 0;
      let sumCbA2 = 0;
      let sumCbB2 = 0;
      let sumCbAB = 0;

      let sumCrA = 0;
      let sumCrB = 0;
      let sumCrA2 = 0;
      let sumCrB2 = 0;
      let sumCrAB = 0;

      for (let py = by; py < endY; py += 1) {
        const rowOffset = py * width;
        for (let px = bx; px < endX; px += 1) {
          const idx = (rowOffset + px) * 4;

          const rA = ref[idx] ?? 0;
          const gA = ref[idx + 1] ?? 0;
          const bA = ref[idx + 2] ?? 0;

          const rB = dist[idx] ?? 0;
          const gB = dist[idx + 1] ?? 0;
          const bB = dist[idx + 2] ?? 0;

          // BT.601 フルレンジ変換
          const yA = 0.299 * rA + 0.587 * gA + 0.114 * bA;
          const cbA = -0.168736 * rA - 0.331264 * gA + 0.5 * bA + 128;
          const crA = 0.5 * rA - 0.418688 * gA - 0.081312 * bA + 128;

          const yB = 0.299 * rB + 0.587 * gB + 0.114 * bB;
          const cbB = -0.168736 * rB - 0.331264 * gB + 0.5 * bB + 128;
          const crB = 0.5 * rB - 0.418688 * gB - 0.081312 * bB + 128;

          sumYA += yA;
          sumYB += yB;
          sumYA2 += yA * yA;
          sumYB2 += yB * yB;
          sumYAB += yA * yB;

          sumCbA += cbA;
          sumCbB += cbB;
          sumCbA2 += cbA * cbA;
          sumCbB2 += cbB * cbB;
          sumCbAB += cbA * cbB;

          sumCrA += crA;
          sumCrB += crB;
          sumCrA2 += crA * crA;
          sumCrB2 += crB * crB;
          sumCrAB += crA * crB;

          count += 1;
        }
      }

      totalY += computeSsimFromSums({
        count,
        sumA: sumYA,
        sumB: sumYB,
        sumA2: sumYA2,
        sumB2: sumYB2,
        sumAB: sumYAB,
      });
      totalCb += computeSsimFromSums({
        count,
        sumA: sumCbA,
        sumB: sumCbB,
        sumA2: sumCbA2,
        sumB2: sumCbB2,
        sumAB: sumCbAB,
      });
      totalCr += computeSsimFromSums({
        count,
        sumA: sumCrA,
        sumB: sumCrB,
        sumA2: sumCrA2,
        sumB2: sumCrB2,
        sumAB: sumCrAB,
      });
      blockCount += 1;
    }
  }

  const ssimY = totalY / blockCount;
  const ssimCb = totalCb / blockCount;
  const ssimCr = totalCr / blockCount;

  const weightSum = weights.y + weights.cb + weights.cr;
  const score =
    weightSum > 0
      ? clamp01(
          (ssimY * weights.y + ssimCb * weights.cb + ssimCr * weights.cr) /
            weightSum,
        )
      : ssimY;

  return {
    score,
    y: ssimY,
    cb: ssimCb,
    cr: ssimCr,
  };
}

/**
 * 品質探索用に、長辺が `maxEdge`（既定 1024px）を超える RGBA 画像をアスペクト比維持で縮小する。 長辺が `maxEdge`
 * 以下の場合はリサイズせず元画像をそのまま返す。
 *
 * @param source 元 RGBA 画像
 * @param maxEdge 縮小後の長辺上限（px）
 */
export function downscaleRgbaImage(
  source: RgbaImageBuffer,
  maxEdge: number = DEFAULT_PROXY_MAX_EDGE,
): RgbaImageBuffer {
  const { width, height, data } = source;
  if (width <= 0 || height <= 0) {
    throw new Error("縮小対象の画像サイズが不正です。");
  }

  const longEdge = Math.max(width, height);
  if (longEdge <= maxEdge || maxEdge <= 0) {
    return source;
  }

  const scale = maxEdge / longEdge;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const output = new Uint8ClampedArray(targetWidth * targetHeight * 4);

  const ratioX = width / targetWidth;
  const ratioY = height / targetHeight;

  for (let ty = 0; ty < targetHeight; ty += 1) {
    const srcY = Math.min(height - 1, Math.max(0, (ty + 0.5) * ratioY - 0.5));
    const y0 = Math.floor(srcY);
    const y1 = Math.min(height - 1, y0 + 1);
    const wy = srcY - y0;
    const invWy = 1 - wy;

    for (let tx = 0; tx < targetWidth; tx += 1) {
      const srcX = Math.min(width - 1, Math.max(0, (tx + 0.5) * ratioX - 0.5));
      const x0 = Math.floor(srcX);
      const x1 = Math.min(width - 1, x0 + 1);
      const wx = srcX - x0;
      const invWx = 1 - wx;

      const idx00 = (y0 * width + x0) * 4;
      const idx10 = (y0 * width + x1) * 4;
      const idx01 = (y1 * width + x0) * 4;
      const idx11 = (y1 * width + x1) * 4;

      const w00 = invWx * invWy;
      const w10 = wx * invWy;
      const w01 = invWx * wy;
      const w11 = wx * wy;

      const outIdx = (ty * targetWidth + tx) * 4;
      output[outIdx] = Math.round(
        data[idx00]! * w00 +
          data[idx10]! * w10 +
          data[idx01]! * w01 +
          data[idx11]! * w11,
      );
      output[outIdx + 1] = Math.round(
        data[idx00 + 1]! * w00 +
          data[idx10 + 1]! * w10 +
          data[idx01 + 1]! * w01 +
          data[idx11 + 1]! * w11,
      );
      output[outIdx + 2] = Math.round(
        data[idx00 + 2]! * w00 +
          data[idx10 + 2]! * w10 +
          data[idx01 + 2]! * w01 +
          data[idx11 + 2]! * w11,
      );
      output[outIdx + 3] = Math.round(
        data[idx00 + 3]! * w00 +
          data[idx10 + 3]! * w10 +
          data[idx01 + 3]! * w01 +
          data[idx11 + 3]! * w11,
      );
    }
  }

  return {
    data: output,
    width: targetWidth,
    height: targetHeight,
  };
}
