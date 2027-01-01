/**
 * 画像（JPEG / PNG / WebP / AVIF・HEIC）からの Exif ローカル撮影日時抽出と、
 * 任意のプレースホルダーテンプレートによる送信ファイル名生成モジュール
 */
import type { ImageFileNameMode, TargetType } from "./types.ts";

/** テンプレート指定モードの既定ファイル名パターン */
export const DEFAULT_MEDIA_FILENAME_TEMPLATE = "{sns}_{YYYYMMDD}_{HHMMSS}_{3f}";

/** ファイル名テンプレートの推奨プリセット一覧 */
export interface MediaFileNamePreset {
  /** プリセット識別子 */
  readonly id: string;
  /** UI 表示ラベル */
  readonly label: string;
  /** テンプレート文字列（拡張子を除く） */
  readonly template: string;
  /** 出力イメージの説明 */
  readonly example: string;
}

/** 設定画面でワンクリック選択できるファイル名テンプレートプリセット */
export const MEDIA_FILENAME_PRESETS: readonly MediaFileNamePreset[] = [
  {
    id: "sns-lower-ms",
    label: "sns_日時_ミリ秒",
    template: "{sns}_{YYYYMMDD}_{HHMMSS}_{3f}",
    example: "misskey_20270102_123456_789.avif",
  },
  {
    id: "sns-upper-ms",
    label: "SNS_日時_ミリ秒",
    template: "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
    example: "MISSKEY_20270102_123456_789.avif",
  },
  {
    id: "datetime-seq",
    label: "日時_連番",
    template: "{YYYYMMDD}_{HHMMSS}_{seq}",
    example: "20270102_123456_01.avif",
  },
  {
    id: "orig-sns",
    label: "元ファイル名_sns",
    template: "{orig}_{sns}",
    example: "DSC_0042_misskey.avif",
  },
];

/** ローカル時刻として分解済みの日時パーツ */
export interface LocalDateTimeParts {
  /** 西暦 4 桁（例: `"2027"`） */
  readonly year: string;
  /** 月 2 桁（`"01"`〜`"12"`） */
  readonly month: string;
  /** 日 2 桁（`"01"`〜`"31"`） */
  readonly day: string;
  /** 時 2 桁・24 時間制（`"00"`〜`"23"`） */
  readonly hours: string;
  /** 分 2 桁（`"00"`〜`"59"`） */
  readonly minutes: string;
  /** 秒 2 桁（`"00"`〜`"59"`） */
  readonly seconds: string;
  /** ミリ秒（サブ秒）3 桁（`"000"`〜`"999"`） */
  readonly subSec3: string;
  /** どの情報源から日時を取得したか */
  readonly source: "exif" | "lastModified" | "now";
}

const INITIAL_EXIF_SLICE_BYTES = 512 * 1024;
const MAX_FULL_EXIF_SCAN_BYTES = 16 * 1024 * 1024;
const MAX_IFD_ENTRIES = 512;
const MAX_FILENAME_STEM_LENGTH = 180;

const TAG_IMAGE_DATETIME = 0x0132;
const TAG_EXIF_IFD_POINTER = 0x8769;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_SUBSEC_TIME = 0x9290;
const TAG_SUBSEC_TIME_ORIGINAL = 0x9291;
const TAG_SUBSEC_TIME_DIGITIZED = 0x9292;

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = "";
  for (let i = offset; i < end; i += 1) {
    const code = bytes[i] ?? 0;
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function readUintNBE(
  bytes: Uint8Array,
  offset: number,
  byteLen: number,
): number {
  if (byteLen === 0) return 0;
  let value = 0;
  for (let i = 0; i < byteLen; i += 1) {
    value = value * 256 + (bytes[offset + i] ?? 0);
  }
  return Number.isSafeInteger(value) ? value : -1;
}

function readTiffU16(
  tiff: Uint8Array,
  offset: number,
  littleEndian: boolean,
): number {
  if (offset < 0 || offset + 2 > tiff.length) return 0;
  return littleEndian
    ? (tiff[offset] ?? 0) | ((tiff[offset + 1] ?? 0) << 8)
    : readU16BE(tiff, offset);
}

function readTiffU32(
  tiff: Uint8Array,
  offset: number,
  littleEndian: boolean,
): number {
  if (offset < 0 || offset + 4 > tiff.length) return 0;
  return littleEndian ? readU32LE(tiff, offset) : readU32BE(tiff, offset);
}

function normalizeSubSecTo3Digits(rawSubSec: string | undefined): string {
  if (!rawSubSec) return "000";
  const digits = /^\d+/.exec(rawSubSec.trim())?.[0] ?? "";
  if (!digits) return "000";
  return digits.padEnd(3, "0").slice(0, 3);
}

function parseExifDateString(
  rawDate: string | undefined,
  rawSubSec: string | undefined,
): Omit<LocalDateTimeParts, "source"> | null {
  if (!rawDate) return null;
  const match =
    /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[T\s]+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/.exec(
      rawDate.trim(),
    );
  if (!match) return null;
  const [, year, month, day, hours, minutes, seconds, inlineFrac] = match;
  if (!year || !month || !day || !hours || !minutes || !seconds) return null;

  const m = Number(month);
  const d = Number(day);
  const h = Number(hours);
  const min = Number(minutes);
  const sec = Number(seconds);
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || min > 59 || sec > 59) {
    return null;
  }

  return {
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    subSec3: normalizeSubSecTo3Digits(rawSubSec || inlineFrac),
  };
}

function readTiffAsciiEntry(
  tiff: Uint8Array,
  entryOffset: number,
  littleEndian: boolean,
): string | undefined {
  const type = readTiffU16(tiff, entryOffset + 2, littleEndian);
  if (type !== 2 && type !== 7) return undefined;
  const count = readTiffU32(tiff, entryOffset + 4, littleEndian);
  if (count === 0 || count > 128) return undefined;
  const valueOffset =
    count <= 4
      ? entryOffset + 8
      : readTiffU32(tiff, entryOffset + 8, littleEndian);
  if (valueOffset + count > tiff.length) return undefined;
  return readAscii(tiff, valueOffset, count).trim();
}

function readTiffPointerEntry(
  tiff: Uint8Array,
  entryOffset: number,
  littleEndian: boolean,
): number | null {
  const type = readTiffU16(tiff, entryOffset + 2, littleEndian);
  const count = readTiffU32(tiff, entryOffset + 4, littleEndian);
  if ((type !== 4 && type !== 3) || count !== 1) return null;
  const ptr =
    type === 3
      ? readTiffU16(tiff, entryOffset + 8, littleEndian)
      : readTiffU32(tiff, entryOffset + 8, littleEndian);
  return ptr > 0 && ptr < tiff.length ? ptr : null;
}

function scanIfdTags(
  tiff: Uint8Array,
  ifdOffset: number,
  littleEndian: boolean,
): { strings: Map<number, string>; exifPointer: number | null } {
  const strings = new Map<number, string>();
  let exifPointer: number | null = null;
  if (ifdOffset < 8 || ifdOffset + 2 > tiff.length) {
    return { strings, exifPointer };
  }

  const rawCount = readTiffU16(tiff, ifdOffset, littleEndian);
  const entryCount = Math.min(rawCount, MAX_IFD_ENTRIES);

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifdOffset + 2 + i * 12;
    if (entryOffset + 12 > tiff.length) break;
    const tag = readTiffU16(tiff, entryOffset, littleEndian);
    if (tag === TAG_EXIF_IFD_POINTER) {
      exifPointer = readTiffPointerEntry(tiff, entryOffset, littleEndian);
      continue;
    }
    if (
      tag === TAG_IMAGE_DATETIME ||
      tag === TAG_DATETIME_ORIGINAL ||
      tag === TAG_DATETIME_DIGITIZED ||
      tag === TAG_SUBSEC_TIME ||
      tag === TAG_SUBSEC_TIME_ORIGINAL ||
      tag === TAG_SUBSEC_TIME_DIGITIZED
    ) {
      const str = readTiffAsciiEntry(tiff, entryOffset, littleEndian);
      if (str) strings.set(tag, str);
    }
  }

  return { strings, exifPointer };
}

function parseTiffExifDateTime(
  rawExifOrTiff: Uint8Array,
): Omit<LocalDateTimeParts, "source"> | null {
  let tiff = rawExifOrTiff;
  if (
    tiff.length >= 6 &&
    readAscii(tiff, 0, 4) === "Exif" &&
    tiff[4] === 0 &&
    tiff[5] === 0
  ) {
    tiff = tiff.subarray(6);
  }
  if (tiff.length < 8) return null;

  const byteOrder = readAscii(tiff, 0, 2);
  if (byteOrder !== "II" && byteOrder !== "MM") return null;
  const littleEndian = byteOrder === "II";
  if (readTiffU16(tiff, 2, littleEndian) !== 0x002a) return null;

  const ifd0Offset = readTiffU32(tiff, 4, littleEndian);
  const ifd0 = scanIfdTags(tiff, ifd0Offset, littleEndian);
  const exifTags =
    ifd0.exifPointer !== null
      ? scanIfdTags(tiff, ifd0.exifPointer, littleEndian).strings
      : new Map<number, string>();

  const candidates: ReadonlyArray<
    readonly [string | undefined, string | undefined]
  > = [
    [
      exifTags.get(TAG_DATETIME_ORIGINAL),
      exifTags.get(TAG_SUBSEC_TIME_ORIGINAL) ?? exifTags.get(TAG_SUBSEC_TIME),
    ],
    [
      exifTags.get(TAG_DATETIME_DIGITIZED),
      exifTags.get(TAG_SUBSEC_TIME_DIGITIZED) ?? exifTags.get(TAG_SUBSEC_TIME),
    ],
    [ifd0.strings.get(TAG_IMAGE_DATETIME), exifTags.get(TAG_SUBSEC_TIME)],
  ];

  for (const [dateStr, subSecStr] of candidates) {
    const parsed = parseExifDateString(dateStr, subSecStr);
    if (parsed) return parsed;
  }
  return null;
}

function skipJpegMarkerFill(bytes: Uint8Array, startOffset: number): number {
  let cursor = startOffset;
  while (cursor < bytes.length && bytes[cursor] === 0xff) {
    cursor += 1;
  }
  return cursor;
}

function isStandaloneJpegMarker(marker: number): boolean {
  return marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7);
}

function isJpegExifSegment(
  bytes: Uint8Array,
  payloadStart: number,
  payloadEnd: number,
): boolean {
  return (
    payloadEnd - payloadStart >= 14 &&
    readAscii(bytes, payloadStart, 4) === "Exif" &&
    bytes[payloadStart + 4] === 0 &&
    bytes[payloadStart + 5] === 0
  );
}

function extractJpegTiffSlice(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    offset = skipJpegMarkerFill(bytes, offset);
    const marker = bytes[offset];
    offset += 1;
    if (marker === undefined || marker === 0xd9 || marker === 0xda) break;
    if (isStandaloneJpegMarker(marker)) continue;
    if (offset + 2 > bytes.length) break;

    const segLength = readU16BE(bytes, offset);
    if (segLength < 2) break;
    const payloadStart = offset + 2;
    const payloadEnd = Math.min(bytes.length, offset + segLength);

    if (marker === 0xe1 && isJpegExifSegment(bytes, payloadStart, payloadEnd)) {
      return bytes.subarray(payloadStart + 6, payloadEnd);
    }
    offset += segLength;
  }
  return null;
}

function extractPngTiffSlice(bytes: Uint8Array): Uint8Array | null {
  if (
    bytes.length < 16 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const type = readAscii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.length) break;
    if (type === "eXIf" && length >= 8) {
      return bytes.subarray(dataStart, dataEnd);
    }
    if (type === "IEND") break;
    offset = dataEnd + 4;
  }
  return null;
}

function extractWebpTiffSlice(bytes: Uint8Array): Uint8Array | null {
  if (
    bytes.length < 16 ||
    readAscii(bytes, 0, 4) !== "RIFF" ||
    readAscii(bytes, 8, 4) !== "WEBP"
  ) {
    return null;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourCc = readAscii(bytes, offset, 4);
    const chunkSize = readU32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + chunkSize);
    if (fourCc === "EXIF" && dataEnd - dataStart >= 8) {
      return bytes.subarray(dataStart, dataEnd);
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  return null;
}

interface IsoBoxSpan {
  readonly type: string;
  readonly contentStart: number;
  readonly end: number;
}

function readNextIsoBox(
  bytes: Uint8Array,
  offset: number,
  limit: number,
): IsoBoxSpan | null {
  if (offset + 8 > limit) return null;
  const rawSize = readU32BE(bytes, offset);
  const type = readAscii(bytes, offset + 4, 4);
  if (rawSize === 0) {
    return { type, contentStart: offset + 8, end: limit };
  }
  if (rawSize === 1) {
    if (offset + 16 > limit) return null;
    const largeSize = readUintNBE(bytes, offset + 8, 8);
    if (largeSize < 16 || offset + largeSize > limit) return null;
    return { type, contentStart: offset + 16, end: offset + largeSize };
  }
  if (rawSize < 8 || offset + rawSize > limit) return null;
  return { type, contentStart: offset + 8, end: offset + rawSize };
}

function findExifItemIdInIinf(
  bytes: Uint8Array,
  box: IsoBoxSpan,
): number | null {
  if (box.contentStart + 6 > box.end) return null;
  const version = bytes[box.contentStart] ?? 0;
  const countOffset = box.contentStart + 4;
  const entryCount =
    version === 0
      ? readU16BE(bytes, countOffset)
      : readU32BE(bytes, countOffset);
  let cursor = countOffset + (version === 0 ? 2 : 4);
  const maxScan = Math.min(entryCount, 256);

  for (let i = 0; i < maxScan; i += 1) {
    const infe = readNextIsoBox(bytes, cursor, box.end);
    if (!infe) break;
    if (infe.type === "infe" && infe.contentStart + 12 <= infe.end) {
      const infeVersion = bytes[infe.contentStart] ?? 0;
      if (infeVersion === 2 && infe.contentStart + 12 <= infe.end) {
        const itemId = readU16BE(bytes, infe.contentStart + 4);
        const itemType = readAscii(bytes, infe.contentStart + 8, 4);
        if (itemType === "Exif") return itemId;
      } else if (infeVersion === 3 && infe.contentStart + 14 <= infe.end) {
        const itemId = readU32BE(bytes, infe.contentStart + 4);
        const itemType = readAscii(bytes, infe.contentStart + 10, 4);
        if (itemType === "Exif") return itemId;
      }
    }
    cursor = infe.end;
  }
  return null;
}

interface IlocHeaderInfo {
  readonly version: number;
  readonly offsetSize: number;
  readonly lengthSize: number;
  readonly baseOffsetSize: number;
  readonly indexSize: number;
  readonly maxItems: number;
  readonly firstItemCursor: number;
}

function parseIlocHeader(
  bytes: Uint8Array,
  box: IsoBoxSpan,
): IlocHeaderInfo | null {
  if (box.contentStart + 8 > box.end) return null;
  const version = bytes[box.contentStart] ?? 0;
  if (version > 2) return null;

  const sizeByte0 = bytes[box.contentStart + 4] ?? 0;
  const sizeByte1 = bytes[box.contentStart + 5] ?? 0;
  const countCursor = box.contentStart + 6;
  const isV2 = version >= 2;
  const itemCount = isV2
    ? readU32BE(bytes, countCursor)
    : readU16BE(bytes, countCursor);

  return {
    version,
    offsetSize: (sizeByte0 >> 4) & 0x0f,
    lengthSize: sizeByte0 & 0x0f,
    baseOffsetSize: (sizeByte1 >> 4) & 0x0f,
    indexSize: version === 1 || version === 2 ? sizeByte1 & 0x0f : 0,
    maxItems: Math.min(itemCount, 256),
    firstItemCursor: countCursor + (isV2 ? 4 : 2),
  };
}

function sliceIlocFirstExtent(
  bytes: Uint8Array,
  header: IlocHeaderInfo,
  meta: {
    readonly extentStart: number;
    readonly baseOffset: number;
    readonly constructionMethod: number;
    readonly idatSpan: IsoBoxSpan | null;
  },
): Uint8Array | null {
  const firstExtentPos = meta.extentStart + header.indexSize;
  const extentOffset = readUintNBE(bytes, firstExtentPos, header.offsetSize);
  const extentLength = readUintNBE(
    bytes,
    firstExtentPos + header.offsetSize,
    header.lengthSize,
  );
  if (extentOffset < 0 || extentLength < 10) return null;
  const baseAnchor =
    meta.constructionMethod === 1 && meta.idatSpan
      ? meta.idatSpan.contentStart
      : 0;
  const absStart = baseAnchor + meta.baseOffset + extentOffset;
  const absEnd = absStart + extentLength;
  return absStart >= 0 && absEnd <= bytes.length
    ? bytes.subarray(absStart, absEnd)
    : null;
}

function resolveExifExtentFromIloc(
  bytes: Uint8Array,
  box: IsoBoxSpan,
  targetItemId: number,
  idatSpan: IsoBoxSpan | null,
): Uint8Array | null {
  const header = parseIlocHeader(bytes, box);
  if (!header) return null;

  const idLen = header.version < 2 ? 2 : 4;
  const hasMethod = header.version === 1 || header.version === 2;
  const perExtentBytes =
    header.indexSize + header.offsetSize + header.lengthSize;
  let cursor = header.firstItemCursor;

  for (let i = 0; i < header.maxItems; i += 1) {
    const minRowBytes =
      idLen + (hasMethod ? 2 : 0) + 2 + header.baseOffsetSize + 2;
    if (cursor + minRowBytes > box.end) break;

    const itemId =
      idLen === 2 ? readU16BE(bytes, cursor) : readU32BE(bytes, cursor);
    cursor += idLen;

    let constructionMethod = 0;
    if (hasMethod) {
      constructionMethod = readU16BE(bytes, cursor) & 0x000f;
      cursor += 2;
    }

    cursor += 2; // data_reference_index
    const baseOffset = readUintNBE(bytes, cursor, header.baseOffsetSize);
    cursor += header.baseOffsetSize;
    const extentCount = readU16BE(bytes, cursor);
    cursor += 2;

    if (cursor + extentCount * perExtentBytes > box.end) break;

    if (itemId === targetItemId) {
      if (extentCount < 1 || baseOffset < 0) return null;
      return sliceIlocFirstExtent(bytes, header, {
        extentStart: cursor,
        baseOffset,
        constructionMethod,
        idatSpan,
      });
    }

    cursor += extentCount * perExtentBytes;
  }
  return null;
}

function extractIsoBmffTiffSlice(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 16 || readAscii(bytes, 4, 4) !== "ftyp") return null;

  let cursor = 0;
  let metaBox: IsoBoxSpan | null = null;
  while (cursor < bytes.length) {
    const box = readNextIsoBox(bytes, cursor, bytes.length);
    if (!box) break;
    if (box.type === "meta") {
      metaBox = box;
      break;
    }
    cursor = box.end;
  }
  if (!metaBox || metaBox.contentStart + 4 > metaBox.end) return null;

  let childCursor = metaBox.contentStart + 4; // FullBox version + flags
  let iinfBox: IsoBoxSpan | null = null;
  let ilocBox: IsoBoxSpan | null = null;
  let idatBox: IsoBoxSpan | null = null;

  while (childCursor < metaBox.end) {
    const child = readNextIsoBox(bytes, childCursor, metaBox.end);
    if (!child) break;
    if (child.type === "iinf") iinfBox = child;
    else if (child.type === "iloc") ilocBox = child;
    else if (child.type === "idat") idatBox = child;
    childCursor = child.end;
  }
  if (!iinfBox || !ilocBox) return null;

  const exifItemId = findExifItemIdInIinf(bytes, iinfBox);
  if (exifItemId === null) return null;

  const rawPayload = resolveExifExtentFromIloc(
    bytes,
    ilocBox,
    exifItemId,
    idatBox,
  );
  if (!rawPayload || rawPayload.length < 10) return null;

  // ISO BMFF Exif item: 先頭 4 bytes は TIFF ヘッダまでのオフセット（"Exif\0\0" 等の長さ）
  const tiffHeaderOffset = readU32BE(rawPayload, 0);
  const tiffStart = 4 + tiffHeaderOffset;
  if (tiffStart >= 4 && tiffStart + 8 <= rawPayload.length) {
    return rawPayload.subarray(tiffStart);
  }
  return rawPayload.subarray(4);
}

/**
 * JPEG / PNG / WebP / AVIF (HEIC) のバイナリから Exif 撮影日時（ローカル時刻パーツ＋ミリ秒 3 桁）を抽出する。
 * Exif が存在しないか解析できない場合は例外を送出せず `null` を返す。
 */
export function extractExifLocalDateTime(
  bytes: Uint8Array,
): Omit<LocalDateTimeParts, "source"> | null {
  const tiffSlice =
    extractJpegTiffSlice(bytes) ??
    extractWebpTiffSlice(bytes) ??
    extractPngTiffSlice(bytes) ??
    extractIsoBmffTiffSlice(bytes);
  if (!tiffSlice) return null;
  return parseTiffExifDateTime(tiffSlice);
}

/** `Date` オブジェクトを実行環境のローカル時刻で `LocalDateTimeParts` へ変換する */
export function dateToLocalDateTimeParts(
  date: Date,
  source: "lastModified" | "now" = "now",
): LocalDateTimeParts {
  const pad2 = (n: number): string => String(n).padStart(2, "0");
  return {
    year: String(date.getFullYear()).padStart(4, "0"),
    month: pad2(date.getMonth() + 1),
    day: pad2(date.getDate()),
    hours: pad2(date.getHours()),
    minutes: pad2(date.getMinutes()),
    seconds: pad2(date.getSeconds()),
    subSec3: String(date.getMilliseconds()).padStart(3, "0"),
    source,
  };
}

/**
 * `File`（または `Blob` + `lastModified`）から Exif 撮影日時を最優先で読み取り、 未記録の場合は
 * `lastModified` → `fallbackNow` の順でローカル日時パーツを解決する。
 */
export async function resolveMediaDateTimeParts(
  file: Blob & { readonly lastModified?: number },
  fallbackNow: Date = new Date(),
): Promise<LocalDateTimeParts> {
  try {
    const headSlice = file.slice(
      0,
      Math.min(file.size, INITIAL_EXIF_SLICE_BYTES),
    );
    const headBytes = new Uint8Array(await headSlice.arrayBuffer());
    const fromHead = extractExifLocalDateTime(headBytes);
    if (fromHead) {
      return { ...fromHead, source: "exif" };
    }

    if (
      file.size > INITIAL_EXIF_SLICE_BYTES &&
      file.size <= MAX_FULL_EXIF_SCAN_BYTES
    ) {
      const fullBytes = new Uint8Array(await file.arrayBuffer());
      const fromFull = extractExifLocalDateTime(fullBytes);
      if (fromFull) {
        return { ...fromFull, source: "exif" };
      }
    }
  } catch {
    // バイナリ読み取り失敗時はタイムスタンプフォールバックへ進む
  }

  if (
    typeof file.lastModified === "number" &&
    Number.isFinite(file.lastModified) &&
    file.lastModified > 0
  ) {
    return dateToLocalDateTimeParts(
      new Date(file.lastModified),
      "lastModified",
    );
  }

  return dateToLocalDateTimeParts(fallbackNow, "now");
}

function sanitizeFileNameStem(rawStem: string, fallback = "file"): string {
  const cleaned = rawStem
    .replace(/\p{Cc}+/gu, "")
    .replace(/[<>:"/\\|?*]+/g, "_")
    .replace(/\.{2,}/g, "_")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (!cleaned) return fallback;
  return cleaned.slice(0, MAX_FILENAME_STEM_LENGTH);
}

function stripOriginalExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const base = trimmed.replace(/^.*[\\/]/, "");
  const dotIdx = base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return sanitizeFileNameStem(stem, "file");
}

function dedupeFileNameInBatch(
  stem: string,
  cleanExt: string,
  usedNames?: Set<string>,
): string {
  const candidate = `${stem}.${cleanExt}`;
  if (!usedNames) return candidate;

  const lowerCandidate = candidate.toLowerCase();
  if (!usedNames.has(lowerCandidate)) {
    usedNames.add(lowerCandidate);
    return candidate;
  }

  let suffix = 2;
  while (suffix < 10_000) {
    const next = `${stem}_${suffix}.${cleanExt}`;
    const lowerNext = next.toLowerCase();
    if (!usedNames.has(lowerNext)) {
      usedNames.add(lowerNext);
      return next;
    }
    suffix += 1;
  }
  return `${stem}_${Date.now()}.${cleanExt}`;
}

/** `formatMediaFileName` の入力パラメータ */
export interface FormatMediaFileNameParams {
  /** ファイル名生成モード（`"original"` または `"template"`） */
  readonly mode: ImageFileNameMode;
  /** カスタムテンプレート文字列（空欄時は既定テンプレート） */
  readonly template?: string;
  /** 投稿先 SNS 種別 */
  readonly targetType: TargetType;
  /** 出力ファイルの拡張子（ドットなし、例: `"avif"`, `"webp"`, `"jpg"`） */
  readonly extension: string;
  /** 元のファイル名 */
  readonly originalName: string;
  /** Exif またはタイムスタンプから解決済みのローカル日時パーツ */
  readonly dateTime: LocalDateTimeParts;
  /** バッチ内の 0 始まりインデックス */
  readonly index: number;
  /** バッチ内の総ファイル件数 */
  readonly totalCount: number;
  /** 同一バッチ内での重複名衝突を回避するための追跡セット（省略可） */
  readonly usedNames?: Set<string>;
}

/** ファイル名設定（元のファイル名維持／任意テンプレート）と解決済み日時パーツから、 送信用の安全なファイル名（拡張子付き）を生成する。 */
export function formatMediaFileName(params: FormatMediaFileNameParams): string {
  const cleanExt =
    params.extension
      .trim()
      .replace(/^\.+/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "bin";
  const origStem = stripOriginalExtension(params.originalName);

  if (params.mode === "original") {
    return dedupeFileNameInBatch(origStem, cleanExt, params.usedNames);
  }

  const rawTemplate =
    params.template && params.template.trim().length > 0
      ? params.template.trim()
      : DEFAULT_MEDIA_FILENAME_TEMPLATE;

  const padWidth = Math.max(2, String(Math.max(1, params.totalCount)).length);
  const seq = String(params.index + 1).padStart(padWidth, "0");
  const dt = params.dateTime;

  const tokenMap: Readonly<Record<string, string>> = {
    sns: params.targetType.toLowerCase(),
    SNS: params.targetType.toUpperCase(),
    YYYYMMDD: `${dt.year}${dt.month}${dt.day}`,
    HHMMSS: `${dt.hours}${dt.minutes}${dt.seconds}`,
    HHmmss: `${dt.hours}${dt.minutes}${dt.seconds}`,
    YYYY: dt.year,
    MM: dt.month,
    DD: dt.day,
    HH: dt.hours,
    mm: dt.minutes,
    ss: dt.seconds,
    "3f": dt.subSec3,
    seq,
    n: String(params.index + 1),
    orig: origStem,
    ext: cleanExt,
  };

  let expanded = rawTemplate.replace(
    /\{(sns|SNS|YYYYMMDD|HHMMSS|HHmmss|YYYY|MM|DD|HH|mm|ss|3f|seq|n|orig|ext)\}/g,
    (_full, key: string) => tokenMap[key] ?? "",
  );

  // テンプレート末尾に `.ext` 等が含まれていた場合の二重拡張子を防止
  const extSuffixRe = new RegExp(`\\.${cleanExt}$`, "i");
  expanded = expanded.replace(extSuffixRe, "").replace(/\.\{?ext\}?$/i, "");

  const fallbackStem = `${params.targetType}_${dt.year}${dt.month}${dt.day}_${dt.hours}${dt.minutes}${dt.seconds}_${dt.subSec3}`;
  const safeStem = sanitizeFileNameStem(expanded, fallbackStem);
  return dedupeFileNameInBatch(safeStem, cleanExt, params.usedNames);
}
