/** 画像変換・解像度上限検証・中間メディア表現の型および定数定義 */
import type { LocalDateTimeParts } from "./mediaExifDate.ts";
import type { ImageConvertFormat } from "./types.ts";

/** 画像デコード時の単辺最大許容ピクセル数（Decompression Bomb / OOM 対策） */
export const MAX_IMAGE_DIMENSION = 16_384;

/** 画像デコード時の総ピクセル数上限（4,000万ピクセル ≒ RGBA 約160MB） */
export const MAX_IMAGE_PIXELS = 40_000_000;

const SVG_EXT_PATTERN = /\.svgz?$/i;

/** ファイルが SVG 画像かどうかを判定する */
export function isSvgFile(file: { name?: string; type?: string }): boolean {
  const mime = (file.type ?? "").toLowerCase();
  const name = (file.name ?? "").trim();
  return mime.includes("svg") || SVG_EXT_PATTERN.test(name);
}

/**
 * デコード後の画像解像度が安全な上限範囲内かを検証する（Decompression Bomb / OOM 対策）。
 * 上限超過または非有限値の場合はエラーを送出する。
 */
export function validateImageDimensions(width: number, height: number): void {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error("画像の解像度が不正なため処理できません。");
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    throw new Error(
      `画像サイズ（${width}×${height}）が最大辺上限（${MAX_IMAGE_DIMENSION}px）を超えています。`,
    );
  }
  const totalPixels = width * height;
  if (!Number.isFinite(totalPixels) || totalPixels > MAX_IMAGE_PIXELS) {
    throw new Error(
      `画像の総ピクセル数（${totalPixels.toLocaleString()}px）が上限（${MAX_IMAGE_PIXELS.toLocaleString()}px）を超えているため処理を中止しました。`,
    );
  }
}

/** 画像変換のスキップ（無変換保護）理由 */
export type ImageConvertSkipReason =
  "none-mode" | "video" | "animated-gif" | "already-avif" | "non-image";

/** 画像形式ごとの UI 表示ラベル・説明文言・傾向メタデータ */
export interface ImageFormatOptionMeta {
  /** 形式識別子 */
  format: ImageConvertFormat;
  /** 表示タイトル */
  label: string;
  /** ユーザー向けの分かりやすい説明文言 */
  description: string;
  /** サイズ・画質・互換性・変換時間の傾向サマリー */
  traits: string;
}

/** ウィザード・設定画面で共有する画像変換形式の説明定義 */
export const IMAGE_FORMAT_OPTIONS: readonly ImageFormatOptionMeta[] = [
  {
    format: "none",
    label: "無変換（原本のまま）",
    description:
      "元の画像を再エンコードせずそのまま送信します。最速で画質劣化がありません（既に軽量な画像やAVIF原本向け）。",
    traits: "変換時間: 0秒 / 画質: 劣化なし / 互換性: 元ファイルに依存",
  },
  {
    format: "webp",
    label: "WebP",
    description:
      "高画質と軽さのバランスが良く、ほとんどの SNS でそのまま表示できます。ロスレスを選ぶと画質劣化ゼロで圧縮できます。",
    traits: "サイズ: 小 / 変換時間: 高速 / 互換性: 非常に高い（ほぼ全SNS対応）",
  },
  {
    format: "avif",
    label: "AVIF",
    description:
      "圧倒的にファイルサイズを小さくできる次世代形式です。変換に少し時間がかかります（非対応の SNS 宛ては自動で互換形式に変換されます）。",
    traits:
      "サイズ: 最小 / 変換時間: やや長め / 互換性: Misskey等対応・X宛ては自動フォールバック",
  },
];

/** 変換進捗コールバックへ渡す進捗情報 */
export interface ImageConvertProgress {
  /** 現在処理中のファイル番号（1始まり） */
  currentIndex: number;
  /** 処理対象の総ファイル件数 */
  totalCount: number;
  /** 現在処理中の元ファイル名 */
  fileName: string;
  /** 全体の進捗率（0〜100） */
  percent: number;
}

/**
 * 1回の WASM エンコードおよび Exif 日時解析結果を複数 SNS ターゲット間で再利用するための中間表現。
 * 送信直前にターゲット別の出力ファイル名のみ差し替えて `File` 化する。
 */
export interface PreparedMediaItem {
  /** 元の File オブジェクト（再送信・フォールバック・メタ情報維持用） */
  originalFile: File;
  /** 共有するエンコード済みバイナリ（無変換時は原本 File） */
  blob: Blob;
  /** エンコード後の MIME タイプ */
  mimeType: string;
  /** エンコード後の拡張子（ドットなし小文字、例: `"webp"`, `"avif"`, `"mp4"`） */
  extension: string;
  /** WASM 変換が実際に適用されたか */
  converted: boolean;
  /** 無変換保護等でスキップされた理由 */
  skippedReason?: ImageConvertSkipReason;
  /** 自動品質探索で選択された品質（取得できた場合） */
  selectedQuality?: number;
  /** 自動品質探索プロキシで計測された SSIM（取得できた場合） */
  estimatedSsim?: number;
  /** Exif 撮影日時またはファイル更新日時から抽出したローカル日時パーツ */
  dateTimeParts?: LocalDateTimeParts;
}
