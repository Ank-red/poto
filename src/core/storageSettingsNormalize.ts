/** アプリ設定・投稿先ターゲット・NGワード／画像変換設定の型ガードおよび正規化ヘルパー群 */
import {
  createDefaultNgWordSettings,
  DEFAULT_NG_WORD_PRESETS,
  sanitizeWordList,
} from "./filterNgWordService.ts";
import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  ImageConvertFormat,
  ImageConvertQualityMode,
  ImageConvertSettings,
  MastodonVisibility,
  MisskeyVisibility,
  NgWordSettings,
  NgWordSubscription,
  TargetType,
  ThemePreference,
} from "./types.ts";

const MAX_STORED_MIME_TYPES = 64;
const MAX_MIME_TYPE_LENGTH = 128;

/** 値が非 null のレコードオブジェクトかを判定する */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** 1 以上の有限整数へ正規化し、上限が指定されていればクランプする */
export function sanitizePositiveInt(
  value: unknown,
  fallback: number,
  max?: number,
): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1) {
    const floored = Math.floor(value);
    return max !== undefined ? Math.min(floored, max) : floored;
  }
  return fallback;
}

/** テーマ設定文字列の型ガード */
export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "auto" || value === "light" || value === "dark";
}

/** Gemini 推論レベル文字列の型ガード */
export function isAiThinkingLevel(value: unknown): value is AiThinkingLevel {
  return value === "low" || value === "medium" || value === "high";
}

/** AI プロバイダ識別子の型ガード */
export function isAiProviderId(value: unknown): value is AiProviderId {
  return (
    value === "browser-builtin" ||
    value === "gemini" ||
    value === "local-gemma" ||
    value === "none"
  );
}

/** AI フィルタ厳格度プリセットの型ガード */
export function isAiFilterStrictness(
  value: unknown,
): value is AiFilterStrictness {
  return value === "relaxed" || value === "standard" || value === "strict";
}

function isImageConvertFormat(value: unknown): value is ImageConvertFormat {
  return value === "none" || value === "webp" || value === "avif";
}

function isImageConvertQualityMode(
  value: unknown,
): value is ImageConvertQualityMode {
  return value === "manual" || value === "auto";
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(max, Math.max(min, Math.round(value)));
  }
  return fallback;
}

function clampFloat(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    const clamped = Math.min(max, Math.max(min, value));
    return Math.round(clamped * 100) / 100;
  }
  return fallback;
}

/** 画像変換設定の既定値を返す */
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
  };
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
    if (!isRecord(item)) {
      continue;
    }
    const rawId = item["id"];
    const rawUrl = item["url"];
    const id = typeof rawId === "string" ? rawId.trim() : "";
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!id || !url) {
      continue;
    }
    const rawName = item["name"];
    const rawLicense = item["license"];
    const rawEnabled = item["enabled"];
    const entry: NgWordSubscription = {
      id,
      name:
        typeof rawName === "string" && rawName.trim().length > 0
          ? rawName.trim()
          : url,
      url,
      license:
        typeof rawLicense === "string" && rawLicense.trim().length > 0
          ? rawLicense.trim()
          : undefined,
      enabled: typeof rawEnabled === "boolean" ? rawEnabled : true,
      isPreset: Boolean(item["isPreset"]),
    };

    if (DEFAULT_NG_WORD_PRESETS.some((preset) => preset.id === id)) {
      parsedMap.set(id, entry);
    } else {
      customList.push(entry);
    }
  }

  const mergedPresets = defaults.map((preset) => {
    const saved = parsedMap.get(preset.id);
    return saved
      ? {
          ...preset,
          enabled: saved.enabled,
        }
      : preset;
  });

  return [...mergedPresets, ...customList];
}

/** NG ワードフィルタ設定を正規化する */
export function normalizeNgWordSettings(raw: unknown): NgWordSettings {
  const defaults = createDefaultNgWordSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  const rawCustomWords = raw["customWords"];
  const customWords = Array.isArray(rawCustomWords)
    ? sanitizeWordList(
        rawCustomWords.filter((w): w is string => typeof w === "string"),
      )
    : [];
  const rawExcludedWords = raw["excludedWords"];
  const excludedWords = Array.isArray(rawExcludedWords)
    ? sanitizeWordList(
        rawExcludedWords.filter((w): w is string => typeof w === "string"),
      )
    : [];
  const rawEnabled = raw["enabled"];

  return {
    enabled: typeof rawEnabled === "boolean" ? rawEnabled : defaults.enabled,
    subscriptions: normalizeNgWordSubscriptions(raw["subscriptions"]),
    customWords,
    excludedWords,
  };
}

/** 画像変換設定を安全な範囲へ正規化する */
export function normalizeImageConvertSettings(
  raw: unknown,
): ImageConvertSettings {
  const defaults = createDefaultImageConvertSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  const rawFormat = raw["format"];
  const rawQualityMode = raw["qualityMode"];
  const rawWebpLossless = raw["webpLossless"];

  return {
    format: isImageConvertFormat(rawFormat) ? rawFormat : defaults.format,
    qualityMode: isImageConvertQualityMode(rawQualityMode)
      ? rawQualityMode
      : defaults.qualityMode,
    targetSsim: clampFloat(raw["targetSsim"], 0.75, 0.99, defaults.targetSsim),
    maxFileSizeKb: clampInt(
      raw["maxFileSizeKb"],
      0,
      51200,
      defaults.maxFileSizeKb,
    ),
    webpLossless:
      typeof rawWebpLossless === "boolean"
        ? rawWebpLossless
        : defaults.webpLossless,
    webpQuality: clampInt(raw["webpQuality"], 1, 100, defaults.webpQuality),
    avifQuality: clampInt(raw["avifQuality"], 1, 100, defaults.avifQuality),
    avifSpeed: clampInt(raw["avifSpeed"], 0, 10, defaults.avifSpeed),
  };
}

/** Misskey 公開範囲の型ガード */
export function isMisskeyVisibility(
  value: unknown,
): value is MisskeyVisibility {
  return value === "public" || value === "home" || value === "followers";
}

/** Mastodon 公開範囲の型ガード */
export function isMastodonVisibility(
  value: unknown,
): value is MastodonVisibility {
  return (
    value === "public" ||
    value === "unlisted" ||
    value === "private" ||
    value === "direct"
  );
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
    if (typeof item !== "string") {
      continue;
    }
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
