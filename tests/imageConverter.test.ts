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
  targetRequiresAvifFallback,
} from "../src/core/mediaConverter.ts";
import {
  dateToLocalDateTimeParts,
  DEFAULT_MEDIA_FILENAME_TEMPLATE,
  extractExifLocalDateTime,
  formatMediaFileName,
  resolveMediaDateTimeParts,
} from "../src/core/mediaExifDate.ts";
import {
  computeWeightedSsim,
  downscaleRgbaImage,
} from "../src/core/mediaQualityMetrics.ts";
import type { RgbaImageBuffer } from "../src/core/mediaQualityMetrics.ts";
import {
  isSvgFile,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  validateImageDimensions,
} from "../src/core/mediaTypes.ts";
import { PostDispatcherService } from "../src/core/targetDispatcher.ts";
import type {
  ImageConvertSettings,
  PostTarget,
  TargetAdapter,
} from "../src/core/types.ts";

/** テスト用の最小 GIF89a バイナリ（指定フレーム数）を構築する */
function buildMinimalGifBytes(frameCount: number): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00,
    0x00,
  ];
  for (let i = 0; i < frameCount; i += 1) {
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
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}

/** テスト用の TIFF (IFD0 -> ExifIFD DateTimeOriginal + SubSecTimeOriginal) ペイロードを生成する */
function buildMinimalTiffExif(
  dateTimeOriginal: string,
  subSecOriginal: string,
  littleEndian: boolean,
): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const dtBytes = new Uint8Array([...enc.encode(dateTimeOriginal), 0x00]);
  const subBytes = new Uint8Array([...enc.encode(subSecOriginal), 0x00]);

  // TIFF Header (8) + IFD0 (2 + 1*12 + 4 = 18 -> offset 26) + ExifIFD (2 + 2*12 + 4 = 30 -> offset 56) + data
  const dtOffset = 56;
  const subOffset = dtOffset + dtBytes.length;
  const totalLen = subOffset + subBytes.length;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  bytes[0] = littleEndian ? 0x49 : 0x4d;
  bytes[1] = littleEndian ? 0x49 : 0x4d;
  view.setUint16(2, 0x002a, littleEndian);
  view.setUint32(4, 8, littleEndian);

  // IFD0 at offset 8: 1 entry (ExifIFDPointer = 0x8769 -> offset 26)
  view.setUint16(8, 1, littleEndian);
  view.setUint16(10, 0x8769, littleEndian);
  view.setUint16(12, 4, littleEndian); // LONG
  view.setUint32(14, 1, littleEndian);
  view.setUint32(18, 26, littleEndian);
  view.setUint32(22, 0, littleEndian);

  // ExifIFD at offset 26: 2 entries (DateTimeOriginal = 0x9003, SubSecTimeOriginal = 0x9291)
  view.setUint16(26, 2, littleEndian);
  view.setUint16(28, 0x9003, littleEndian);
  view.setUint16(30, 2, littleEndian); // ASCII
  view.setUint32(32, dtBytes.length, littleEndian);
  view.setUint32(36, dtOffset, littleEndian);

  view.setUint16(40, 0x9291, littleEndian);
  view.setUint16(42, 2, littleEndian); // ASCII
  view.setUint32(44, subBytes.length, littleEndian);
  view.setUint32(48, subBytes.length <= 4 ? 0 : subOffset, littleEndian);
  if (subBytes.length <= 4) {
    bytes.set(subBytes, 48);
  }
  view.setUint32(52, 0, littleEndian);

  bytes.set(dtBytes, dtOffset);
  if (subBytes.length > 4) {
    bytes.set(subBytes, subOffset);
  }
  return bytes;
}

function wrapJpegWithExif(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  const segLen = 2 + 6 + tiff.length;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  out[4] = (segLen >> 8) & 0xff;
  out[5] = segLen & 0xff;
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);
  out.set(tiff, 12);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

function wrapPngWithExif(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const out = new Uint8Array(8 + 12 + tiff.length + 12);
  const view = new DataView(out.buffer);
  out.set(sig, 0);
  view.setUint32(8, tiff.length, false);
  out.set([0x65, 0x58, 0x49, 0x66], 12); // "eXIf"
  out.set(tiff, 16);
  const iendOffset = 16 + tiff.length + 4;
  view.setUint32(iendOffset, 0, false);
  out.set([0x49, 0x45, 0x4e, 0x44], iendOffset + 4);
  return out;
}

function wrapWebpWithExif(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  const pad = tiff.length % 2;
  const riffSize = 4 + 8 + tiff.length + pad;
  const out = new Uint8Array(8 + riffSize);
  const view = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  view.setUint32(4, riffSize, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
  out.set([0x45, 0x58, 0x49, 0x46], 12); // "EXIF"
  view.setUint32(16, tiff.length, true);
  out.set(tiff, 20);
  return out;
}

function wrapAvifWithExif(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  // ftyp (16) + meta (12 + iinf(28) + iloc(26) = 66) + mdat (8 + 4(tiffOffset=0) + tiff)
  const ftyp = new Uint8Array([
    0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
    0x00, 0x00, 0x00, 0x00,
  ]);

  // infe v2 (size=20): [size(4), "infe"(4), v=2(1), flags(3), item_ID=1(2), prot=0(2), "Exif"(4)]
  const infe = new Uint8Array([
    0x00, 0x00, 0x00, 0x14, 0x69, 0x6e, 0x66, 0x65, 0x02, 0x00, 0x00, 0x00,
    0x00, 0x01, 0x00, 0x00, 0x45, 0x78, 0x69, 0x66,
  ]);
  // iinf v0 (size=14+20=34): [size(4), "iinf"(4), v=0(1), flags(3), count=1(2), infe(20)]
  const iinf = new Uint8Array(14 + infe.length);
  new DataView(iinf.buffer).setUint32(0, iinf.length, false);
  iinf.set([0x69, 0x69, 0x6e, 0x66, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01], 4);
  iinf.set(infe, 14);

  const exifPayloadLen = 4 + tiff.length;
  // iloc v0 (size=8 + 4 + 2 + 2 + (2+2+2+4+4) = 28): offsetSize=4, lengthSize=4, baseOffsetSize=0
  const iloc = new Uint8Array(28);
  const ilocView = new DataView(iloc.buffer);
  ilocView.setUint32(0, iloc.length, false);
  iloc.set([0x69, 0x6c, 0x6f, 0x63], 4);
  iloc[12] = 0x44; // offsetSize=4, lengthSize=4
  iloc[13] = 0x00; // baseOffsetSize=0
  ilocView.setUint16(14, 1, false); // item_count = 1
  ilocView.setUint16(16, 1, false); // item_ID = 1
  ilocView.setUint16(18, 0, false); // data_reference_index = 0
  ilocView.setUint16(20, 1, false); // extent_count = 1

  const metaLen = 12 + iinf.length + iloc.length;
  const exifAbsOffset = ftyp.length + metaLen + 8;
  ilocView.setUint32(22, exifAbsOffset, false);
  ilocView.setUint32(26 - 2, exifAbsOffset, false);
  // Wait: offsets inside iloc:
  // 0..3 size(4), 4..7 "iloc"(4), 8..11 v/flags(4), 12..13 sizes(2), 14..15 item_count(2),
  // 16..17 item_ID(2), 18..19 data_ref(2), 20..21 extent_count(2), 22..25 extent_offset(4), 26..29 extent_length(4) -> total 30 bytes!
  const iloc30 = new Uint8Array(30);
  const iloc30View = new DataView(iloc30.buffer);
  const meta30Len = 12 + iinf.length + iloc30.length;
  const payloadStart = ftyp.length + meta30Len + 8;
  iloc30View.setUint32(0, 30, false);
  iloc30.set([0x69, 0x6c, 0x6f, 0x63], 4);
  iloc30[12] = 0x44;
  iloc30[13] = 0x00;
  iloc30View.setUint16(14, 1, false);
  iloc30View.setUint16(16, 1, false);
  iloc30View.setUint16(18, 0, false);
  iloc30View.setUint16(20, 1, false);
  iloc30View.setUint32(22, payloadStart, false);
  iloc30View.setUint32(26, exifPayloadLen, false);

  const meta = new Uint8Array(meta30Len);
  new DataView(meta.buffer).setUint32(0, meta30Len, false);
  meta.set([0x6d, 0x65, 0x74, 0x61, 0x00, 0x00, 0x00, 0x00], 4);
  meta.set(iinf, 12);
  meta.set(iloc30, 12 + iinf.length);

  const mdatLen = 8 + exifPayloadLen;
  const out = new Uint8Array(ftyp.length + meta.length + mdatLen);
  out.set(ftyp, 0);
  out.set(meta, ftyp.length);
  const mdatOffset = ftyp.length + meta.length;
  new DataView(out.buffer).setUint32(mdatOffset, mdatLen, false);
  out.set([0x6d, 0x64, 0x61, 0x74], mdatOffset + 4);
  new DataView(out.buffer).setUint32(mdatOffset + 8, 0, false); // tiffHeaderOffset = 0
  out.set(tiff, mdatOffset + 12);
  return out;
}

const BASE_CONVERT_SETTINGS: ImageConvertSettings = {
  format: "webp",
  qualityMode: "manual",
  targetSsim: 0.95,
  maxFileSizeKb: 0,
  webpLossless: false,
  webpQuality: 80,
  avifQuality: 65,
  avifSpeed: 6,
  fileNameMode: "original",
  fileNameTemplate: DEFAULT_MEDIA_FILENAME_TEMPLATE,
};

describe("Exif ローカル日時抽出と任意ファイル名テンプレート生成", () => {
  test("JPEG (LE/BE) / PNG / WebP / AVIF から Exif 撮影日時とミリ秒3桁(3f)を抽出し、不在時は lastModified へフォールバックする", async () => {
    const tiffLE = buildMinimalTiffExif("2027:01:02 14:05:09", "78", true);
    const tiffBE = buildMinimalTiffExif("2026:08:15 09:30:45", "9126", false);

    expect(extractExifLocalDateTime(wrapJpegWithExif(tiffLE))).toEqual({
      year: "2027",
      month: "01",
      day: "02",
      hours: "14",
      minutes: "05",
      seconds: "09",
      subSec3: "780",
    });

    expect(extractExifLocalDateTime(wrapJpegWithExif(tiffBE))).toEqual({
      year: "2026",
      month: "08",
      day: "15",
      hours: "09",
      minutes: "30",
      seconds: "45",
      subSec3: "912",
    });

    expect(extractExifLocalDateTime(wrapPngWithExif(tiffLE))?.subSec3).toBe(
      "780",
    );
    expect(extractExifLocalDateTime(wrapWebpWithExif(tiffBE))?.year).toBe(
      "2026",
    );
    expect(extractExifLocalDateTime(wrapAvifWithExif(tiffLE))).toEqual({
      year: "2027",
      month: "01",
      day: "02",
      hours: "14",
      minutes: "05",
      seconds: "09",
      subSec3: "780",
    });

    const exifFile = new File([wrapJpegWithExif(tiffLE)], "1000012345.jpg", {
      type: "image/jpeg",
      lastModified: new Date(2025, 0, 1, 0, 0, 0).getTime(),
    });
    const resolvedExif = await resolveMediaDateTimeParts(exifFile);
    expect(resolvedExif.source).toBe("exif");
    expect(resolvedExif.year).toBe("2027");
    expect(resolvedExif.subSec3).toBe("780");

    const fallbackStamp = new Date(2026, 10, 20, 18, 22, 33, 45);
    const noExifFile = new File([new Uint8Array([1, 2, 3, 4])], "plain.png", {
      type: "image/png",
      lastModified: fallbackStamp.getTime(),
    });
    const resolvedFallback = await resolveMediaDateTimeParts(noExifFile);
    expect(resolvedFallback.source).toBe("lastModified");
    expect(resolvedFallback.year).toBe("2026");
    expect(resolvedFallback.month).toBe("11");
    expect(resolvedFallback.day).toBe("20");
    expect(resolvedFallback.subSec3).toBe("045");
  });

  test("formatMediaFileName が元ファイル名維持・SNS_YYYYMMDD_HHMMSS_3f 等の任意テンプレート・重複回避を処理する", () => {
    const dt = dateToLocalDateTimeParts(
      new Date(2027, 0, 2, 12, 34, 56, 789),
      "now",
    );
    const used = new Set<string>();

    // 1. 元のファイル名維持モード（拡張子は出力形式に追従、同名重複時は _2 付与）
    expect(
      formatMediaFileName({
        mode: "original",
        targetType: "misskey",
        extension: "avif",
        originalName: "DSC_0042.JPG",
        dateTime: dt,
        index: 0,
        totalCount: 2,
        usedNames: used,
      }),
    ).toBe("DSC_0042.avif");
    expect(
      formatMediaFileName({
        mode: "original",
        targetType: "misskey",
        extension: "avif",
        originalName: "DSC_0042.PNG",
        dateTime: dt,
        index: 1,
        totalCount: 2,
        usedNames: used,
      }),
    ).toBe("DSC_0042_2.avif");

    // 2. テンプレートモード（{SNS}_{YYYYMMDD}_{HHMMSS}_{3f} / 禁則文字サニタイズ）
    expect(
      formatMediaFileName({
        mode: "template",
        template: "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
        targetType: "misskey",
        extension: "jpg",
        originalName: "1000012345.jpg",
        dateTime: dt,
        index: 0,
        totalCount: 1,
      }),
    ).toBe("MISSKEY_20270102_123456_789.jpg");

    expect(
      formatMediaFileName({
        mode: "template",
        template: "photo/{sns}:{orig}_{seq}",
        targetType: "mastodon",
        extension: "webp",
        originalName: "snap.png",
        dateTime: dt,
        index: 0,
        totalCount: 3,
      }),
    ).toBe("photo_mastodon_snap_01.webp");
  });
});

describe("画像変換: ファイル名生成・無変換保護・GIF判定", () => {
  test("buildTargetMediaFileName が SNS_日付.<ext> と複数枚連番を正しく生成する", () => {
    const date = new Date(2026, 11, 7, 9, 5, 3);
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
    expect(
      detectImageSkipReason({ name: "photo.png", type: "image/png" }, "webp"),
    ).toBeNull();
  });

  test("X および AVIF 非対応 Mastodon を AVIF フォールバック対象として検出する", () => {
    const xTarget: PostTarget = {
      id: "x-share",
      name: "X",
      type: "x",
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

    expect(targetRequiresAvifFallback(xTarget)).toBe(true);
    expect(targetRequiresAvifFallback(misskey)).toBe(false);
    expect(targetRequiresAvifFallback(mastodonNoAvif)).toBe(true);
    expect(targetRequiresAvifFallback(mastodonWithAvif)).toBe(false);
  });

  test("SVG 入力の拒否および高解像度ピクセル数上限チェック (Decompression Bomb 対策) が機能する", async () => {
    expect(isSvgFile({ name: "vector.svg", type: "image/svg+xml" })).toBe(true);
    expect(isSvgFile({ name: "vector.svgz", type: "" })).toBe(true);
    expect(isSvgFile({ name: "photo.png", type: "image/png" })).toBe(false);

    expect(() => validateImageDimensions(4000, 3000)).not.toThrow();
    expect(() => validateImageDimensions(0, 100)).toThrow();
    expect(() => validateImageDimensions(-10, 100)).toThrow();
    expect(() => validateImageDimensions(Number.NaN, 100)).toThrow();
    expect(() => validateImageDimensions(MAX_IMAGE_DIMENSION + 1, 100)).toThrow(
      "最大辺上限",
    );
    expect(() => validateImageDimensions(10_000, 5_000)).toThrow(
      "総ピクセル数",
    );
    expect(10_000 * 5_000).toBeGreaterThan(MAX_IMAGE_PIXELS);

    const converter = new ImageConverterService();
    const svgFile = new File(["<svg></svg>"], "xss.svg", {
      type: "image/svg+xml",
    });

    await expect(
      converter.prepareBatch([svgFile], BASE_CONVERT_SETTINGS),
    ).rejects.toThrow("SVG");
    await expect(
      converter.prepareBatch([svgFile], {
        ...BASE_CONVERT_SETTINGS,
        format: "none",
      }),
    ).rejects.toThrow("SVG");
  });
});

describe("ImageConverterService & PostDispatcherService 連携", () => {
  test("マルチ SNS 投稿で WASM エンコードを1回だけ実行し、テンプレートファイル名差し替え＆X AVIFフォールバックを行う", async () => {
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
      ...BASE_CONVERT_SETTINGS,
      format: "avif",
      webpQuality: 82,
      fileNameMode: "template",
      fileNameTemplate: "{sns}_{YYYYMMDD}_{HHMMSS}_{3f}",
    };

    const tiff = buildMinimalTiffExif("2026:12:07 14:30:00", "25", true);
    const jpegWithExif = new File([wrapJpegWithExif(tiff)], "1000099999.jpg", {
      type: "image/jpeg",
    });
    const videoStamp = new Date(2026, 11, 7, 14, 30, 0, 50);
    const videoFile = new File([new Uint8Array([7, 7])], "clip.mp4", {
      type: "video/mp4",
      lastModified: videoStamp.getTime(),
    });

    const progressSteps: number[] = [];
    const prepared = await converter.prepareBatch(
      [jpegWithExif, videoFile],
      settings,
      {
        onProgress: (p) => progressSteps.push(p.percent),
      },
    );

    expect(encodeCalls).toEqual([{ format: "avif" }]);
    expect(prepared[0]?.converted).toBe(true);
    expect(prepared[1]?.converted).toBe(false);
    expect(prepared[1]?.skippedReason).toBe("video");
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
        maxTextLength: 280,
        maxFiles: 4,
        enabled: true,
      },
    ];

    const results = await dispatcher.dispatchPrepared(targets, {
      text: "マルチテスト",
      preparedItems: prepared,
      convertSettings: settings,
    });

    expect(results.every((r) => r.ok)).toBe(true);
    expect(encodeCalls).toEqual([{ format: "avif" }, { format: "webp" }]);

    const mkFiles = receivedFiles.get("mk-1");
    expect(mkFiles?.[0]?.name).toBe("misskey_20261207_143000_250.avif");
    expect(mkFiles?.[0]?.type).toBe("image/avif");
    expect(mkFiles?.[1]?.name).toBe("misskey_20261207_143000_050.mp4");

    const mdFiles = receivedFiles.get("md-1");
    expect(mdFiles?.[0]?.name).toBe("mastodon_20261207_143000_250.avif");

    const xFiles = receivedFiles.get("x-1");
    expect(xFiles?.[0]?.name).toBe("x_20261207_143000_250.webp");
    expect(xFiles?.[0]?.type).toBe("image/webp");
  });

  test("無変換モード (format: none) でもテンプレート指定時は再エンコードせずファイル名のみ Exif 日時へ差し替える", async () => {
    const converter = new ImageConverterService(async () => {
      throw new Error("無変換モードではエンコーダは呼ばれないはず");
    });

    const tiff = buildMinimalTiffExif("2027:01:02 08:15:30", "123", true);
    const avifBytes = wrapAvifWithExif(tiff);
    const avifFile = new File([avifBytes], "1000054321.avif", {
      type: "image/avif",
    });

    const templateNoneSettings: ImageConvertSettings = {
      ...BASE_CONVERT_SETTINGS,
      format: "none",
      fileNameMode: "template",
      fileNameTemplate: "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
    };

    const prepared = await converter.prepareBatch(
      [avifFile],
      templateNoneSettings,
    );
    const mkTarget: PostTarget = {
      id: "mk-none",
      name: "Misskey",
      type: "misskey",
      maxTextLength: 3000,
      maxFiles: 16,
      enabled: true,
    };

    const files = await converter.materializeFilesForTarget(
      prepared,
      mkTarget,
      templateNoneSettings,
    );
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe("MISSKEY_20270102_081530_123.avif");
    expect(new Uint8Array(await files[0]!.arrayBuffer())).toEqual(avifBytes);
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
      await converter.prepareBatch([file], BASE_CONVERT_SETTINGS, {
        signal: controller.signal,
      });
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
    data[i] = Math.min(255, Math.max(0, (data[i] ?? 0) + sign));
    data[i + 1] = Math.min(255, Math.max(0, (data[i + 1] ?? 0) + sign));
    data[i + 2] = Math.min(255, Math.max(0, (data[i + 2] ?? 0) + sign));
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
        const noiseAmp = Math.max(0, Math.round((80 - q) * 1.4));
        return addLumaNoise(base, noiseAmp);
      },
    });

    expect(result.proxyStepCount).toBe(4);
    expect(result.fullEncodeCount).toBe(1);
    expect(result.sizeLimitExceeded).toBe(false);
    expect(result.proxySsim).toBeGreaterThanOrEqual(0.95);

    const proxyCalls = encodeCalls.slice(0, 4);
    expect(
      proxyCalls.every(
        (c) =>
          c.width === 1024 &&
          c.height === 512 &&
          c.speed === AUTO_SEARCH_AVIF_SPEED,
      ),
    ).toBe(true);

    const prodCall = encodeCalls[4];
    expect(prodCall).toEqual({
      width: 2000,
      height: 1000,
      quality: result.selectedQuality,
      speed: 4,
    });
  });

  test("maxFileSizeKb 超過時は品質を減衰させながら最大 2 回まで再エンコードする", async () => {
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
        const size = quality >= 60 ? 25 * 1024 : 8 * 1024;
        if (image.width === 1200) {
          smallSizes.push(quality);
        }
        return new ArrayBuffer(size);
      },
      async decode(encoded) {
        const proxy = downscaleRgbaImage(bigImg, 1024);
        return encoded.byteLength >= 25 * 1024
          ? proxy
          : addLumaNoise(proxy, 60);
      },
    });

    expect(converged.fullEncodeCount).toBe(2);
    expect(converged.sizeLimitExceeded).toBe(false);
    expect(converged.buffer.byteLength).toBe(8 * 1024);
    expect(smallSizes[0] ?? 0).toBeGreaterThanOrEqual(60);
    expect(smallSizes[1] ?? 100).toBeLessThan(60);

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
        return new ArrayBuffer(20 * 1024);
      },
      async decode() {
        return createGradientRgba(1024, 768);
      },
    });

    expect(stepIndex).toBe(4 + 3);
    expect(alwaysOver.proxyStepCount).toBe(4);
    expect(alwaysOver.fullEncodeCount).toBe(3);
    expect(alwaysOver.sizeLimitExceeded).toBe(true);
    expect(stage2Qualities).toHaveLength(3);
    expect(stage2Qualities[0] ?? 0).toBeGreaterThan(stage2Qualities[1] ?? 0);
    expect(stage2Qualities[1] ?? 0).toBeGreaterThan(stage2Qualities[2] ?? 0);
  });
});
