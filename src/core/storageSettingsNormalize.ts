/** `@ankred/toolkit-dev/schema` を用いたアプリ設定・投稿先・NGワード・画像変換設定の宣言的スキーマおよび正規化モジュール */
import { s } from "@ankred/toolkit-dev/schema";
import { isSafePlainRecord } from "@ankred/toolkit-dev/security";
import {
  createDefaultNgWordSettings,
  DEFAULT_NG_WORD_PRESETS,
  sanitizeWordList,
} from "./filterNgWordService.ts";
import { DEFAULT_MEDIA_FILENAME_TEMPLATE } from "./mediaExifDate.ts";
import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  ImageConvertFormat,
  ImageConvertQualityMode,
  ImageConvertSettings,
  ImageFileNameMode,
  MastodonVisibility,
  MisskeyVisibility,
  NgWordSettings,
  NgWordSubscription,
  TargetType,
  ThemePreference,
} from "./types.ts";

const MAX_STORED_MIME_TYPES = 64;
const MAX_MIME_TYPE_LENGTH = 128;
const MAX_FILENAME_TEMPLATE_LENGTH = 160;

const themePreferenceSchema = s.enum(["auto", "light", "dark"] as const);
const aiThinkingLevelSchema = s.enum(["low", "medium", "high"] as const);
const aiProviderIdSchema = s.enum([
  "browser-builtin",
  "gemini",
  "local-gemma",
  "none",
] as const);
const aiFilterStrictnessSchema = s.enum([
  "relaxed",
  "standard",
  "strict",
] as const);
const imageConvertFormatSchema = s.enum(["none", "webp", "avif"] as const);
const imageConvertQualityModeSchema = s.enum(["manual", "auto"] as const);
const imageFileNameModeSchema = s.enum(["original", "template"] as const);
const misskeyVisibilitySchema = s.enum([
  "public",
  "home",
  "followers",
] as const);
const mastodonVisibilitySchema = s.enum([
  "public",
  "unlisted",
  "private",
  "direct",
] as const);

const targetSsimFieldSchema = s.transform(
  s.number({ min: 0.75, max: 0.99, clamp: true }),
  (val) => Math.round(val * 100) / 100,
);
const maxFileSizeKbFieldSchema = s.number({
  integer: true,
  min: 0,
  max: 51200,
  clamp: true,
});
const qualityPercentFieldSchema = s.number({
  integer: true,
  min: 1,
  max: 100,
  clamp: true,
});
const avifSpeedFieldSchema = s.number({
  integer: true,
  min: 0,
  max: 10,
  clamp: true,
});
const fileNameTemplateFieldSchema = s.string({
  trim: true,
  nonEmpty: true,
  maxLength: MAX_FILENAME_TEMPLATE_LENGTH,
});

const ngSubscriptionEntrySchema = s.object({
  id: s.string({ trim: true, nonEmpty: true }),
  url: s.string({ trim: true, nonEmpty: true }),
  name: s.optional(s.string({ trim: true })),
  license: s.optional(s.string({ trim: true })),
  enabled: s.withDefault(s.boolean(), true),
  isPreset: s.optional(s.boolean()),
});

/** 値がプロトタイプ汚染キーを含まない安全なプレーンオブジェクトかを判定する */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return isSafePlainRecord(value);
}

/** 1 以上の有限整数へ正規化し、上限が指定されていればクランプする */
export function sanitizePositiveInt(
  value: unknown,
  fallback: number,
  max?: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  const floored = Math.floor(value);
  return max !== undefined ? Math.min(floored, max) : floored;
}

/** テーマ設定文字列の型ガード */
export function isThemePreference(value: unknown): value is ThemePreference {
  return themePreferenceSchema.is(value);
}

/** Gemini 推論レベル文字列の型ガード */
export function isAiThinkingLevel(value: unknown): value is AiThinkingLevel {
  return aiThinkingLevelSchema.is(value);
}

/** AI プロバイダ識別子の型ガード */
export function isAiProviderId(value: unknown): value is AiProviderId {
  return aiProviderIdSchema.is(value);
}

/** AI フィルタ厳格度プリセットの型ガード */
export function isAiFilterStrictness(
  value: unknown,
): value is AiFilterStrictness {
  return aiFilterStrictnessSchema.is(value);
}

/** Misskey 公開範囲の型ガード */
export function isMisskeyVisibility(
  value: unknown,
): value is MisskeyVisibility {
  return misskeyVisibilitySchema.is(value);
}

/** Mastodon 公開範囲の型ガード */
export function isMastodonVisibility(
  value: unknown,
): value is MastodonVisibility {
  return mastodonVisibilitySchema.is(value);
}

/** 画像変換・ファイル名設定の既定値を返す */
export function createDefaultImageConvertSettings(): ImageConvertSettings {
  return {
    format: "none",
    qualityMode: "manual",
    targetSsim: 0.95,
    maxFileSizeKb: 0,
    webpLossless: false,
    webpQuality: 82,
    avifQuality: 65,
    avifSpeed: 6,
    fileNameMode: "original",
    fileNameTemplate: DEFAULT_MEDIA_FILENAME_TEMPLATE,
  };
}

function parseWithFallback<T>(
  schema: { parse: (v: unknown) => { ok: boolean; value?: T } },
  raw: unknown,
  fallback: T,
): T {
  const res = schema.parse(raw);
  return res.ok && res.value !== undefined ? res.value : fallback;
}

/** 購読 NG ワードリスト一覧を既定プリセットとマージして正規化する */
function normalizeNgWordSubscriptions(raw: unknown): NgWordSubscription[] {
  const defaults = DEFAULT_NG_WORD_PRESETS.map((preset) => ({ ...preset }));
  if (!Array.isArray(raw)) {
    return defaults;
  }

  const parsedMap = new Map<string, NgWordSubscription>();
  const customList: NgWordSubscription[] = [];

  for (const item of raw) {
    const res = ngSubscriptionEntrySchema.parse(item);
    if (!res.ok) continue;
    const val = res.value;
    const entry: NgWordSubscription = {
      id: val.id,
      name: val.name && val.name.length > 0 ? val.name : val.url,
      url: val.url,
      license: val.license && val.license.length > 0 ? val.license : undefined,
      enabled: val.enabled,
      isPreset: Boolean(val.isPreset),
    };

    if (DEFAULT_NG_WORD_PRESETS.some((preset) => preset.id === val.id)) {
      parsedMap.set(val.id, entry);
    } else {
      customList.push(entry);
    }
  }

  const mergedPresets = defaults.map((preset) => {
    const saved = parsedMap.get(preset.id);
    return saved ? { ...preset, enabled: saved.enabled } : preset;
  });

  return [...mergedPresets, ...customList];
}

/** NG ワードフィルタ設定を宣言的スキーマと辞書サニタイザで正規化する */
export function normalizeNgWordSettings(raw: unknown): NgWordSettings {
  const defaults = createDefaultNgWordSettings();
  if (!isSafePlainRecord(raw)) {
    return defaults;
  }

  const extractStrings = (val: unknown): string[] =>
    Array.isArray(val)
      ? sanitizeWordList(val.filter((w): w is string => typeof w === "string"))
      : [];

  return {
    enabled: parseWithFallback(s.boolean(), raw["enabled"], defaults.enabled),
    subscriptions: normalizeNgWordSubscriptions(raw["subscriptions"]),
    customWords: extractStrings(raw["customWords"]),
    excludedWords: extractStrings(raw["excludedWords"]),
  };
}

/** 画像変換・ファイル名設定を宣言的スキーマで安全な範囲へ正規化する */
export function normalizeImageConvertSettings(
  raw: unknown,
): ImageConvertSettings {
  const defaults = createDefaultImageConvertSettings();
  if (!isSafePlainRecord(raw)) {
    return defaults;
  }

  const format: ImageConvertFormat = parseWithFallback(
    imageConvertFormatSchema,
    raw["format"],
    defaults.format,
  );
  const qualityMode: ImageConvertQualityMode = parseWithFallback(
    imageConvertQualityModeSchema,
    raw["qualityMode"],
    defaults.qualityMode,
  );
  const fileNameMode: ImageFileNameMode = parseWithFallback(
    imageFileNameModeSchema,
    raw["fileNameMode"],
    defaults.fileNameMode,
  );

  return {
    format,
    qualityMode,
    targetSsim: parseWithFallback(
      targetSsimFieldSchema,
      raw["targetSsim"],
      defaults.targetSsim,
    ),
    maxFileSizeKb: parseWithFallback(
      maxFileSizeKbFieldSchema,
      raw["maxFileSizeKb"],
      defaults.maxFileSizeKb,
    ),
    webpLossless: parseWithFallback(
      s.boolean(),
      raw["webpLossless"],
      defaults.webpLossless,
    ),
    webpQuality: parseWithFallback(
      qualityPercentFieldSchema,
      raw["webpQuality"],
      defaults.webpQuality,
    ),
    avifQuality: parseWithFallback(
      qualityPercentFieldSchema,
      raw["avifQuality"],
      defaults.avifQuality,
    ),
    avifSpeed: parseWithFallback(
      avifSpeedFieldSchema,
      raw["avifSpeed"],
      defaults.avifSpeed,
    ),
    fileNameMode,
    fileNameTemplate: parseWithFallback(
      fileNameTemplateFieldSchema,
      raw["fileNameTemplate"],
      defaults.fileNameTemplate,
    ),
  };
}

/** ターゲット種別ごとの既定表示名を返す */
export function defaultTargetName(type: TargetType): string {
  if (type === "misskey") return "Misskey";
  if (type === "mastodon") return "Mastodon";
  return "X";
}

/** ターゲット種別ごとの既定最大文字数を返す */
export function defaultMaxTextLength(type: TargetType): number {
  if (type === "misskey") return 3000;
  if (type === "mastodon") return 500;
  return 280;
}

/** ターゲット種別ごとの既定最大添付ファイル数を返す */
export function defaultMaxFiles(type: TargetType): number {
  if (type === "misskey") return 16;
  return 4;
}

/** 対応 MIME タイプ配列を重複排除・長さ制限して正規化する */
export function sanitizeMimeTypes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MAX_MIME_TYPE_LENGTH ||
      seen.has(trimmed)
    ) {
      continue;
    }
    seen.add(trimmed);
    filtered.push(trimmed);
    if (filtered.length >= MAX_STORED_MIME_TYPES) {
      break;
    }
  }
  return filtered.length > 0 ? filtered : undefined;
}
