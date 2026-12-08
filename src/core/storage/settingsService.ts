import {
  createDefaultNgWordSettings,
  DEFAULT_NG_WORD_PRESETS,
  sanitizeWordList,
} from "../filter/ngWordService";
import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  AppSettings,
  ImageConvertFormat,
  ImageConvertQualityMode,
  ImageConvertSettings,
  MastodonVisibility,
  MisskeyVisibility,
  NgWordSettings,
  NgWordSubscription,
  PostTarget,
  SetupIssue,
  TargetType,
  ThemePreference,
  XAuthMode,
} from "../types";

const SETTINGS_STORAGE_KEY = "poto:settings:v1";

/** 汎用入力UI (`Send.svelte`) と整合する添付ファイル上限の最大値 */
export const MAX_TARGET_FILES_LIMIT = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sanitizePositiveInt(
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

function isXAuthMode(value: unknown): value is XAuthMode {
  return value === "intent" || value === "oauth" || value === "relay";
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "auto" || value === "light" || value === "dark";
}

function isAiThinkingLevel(value: unknown): value is AiThinkingLevel {
  return value === "low" || value === "medium" || value === "high";
}

function isAiProviderId(value: unknown): value is AiProviderId {
  return (
    value === "browser-builtin" ||
    value === "gemini" ||
    value === "local-gemma" ||
    value === "none"
  );
}

function isAiFilterStrictness(value: unknown): value is AiFilterStrictness {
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

function createDefaultImageConvertSettings(): ImageConvertSettings {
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
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    if (!id || !url) {
      continue;
    }
    const entry: NgWordSubscription = {
      id,
      name:
        typeof item.name === "string" && item.name.trim().length > 0
          ? item.name.trim()
          : url,
      url,
      license:
        typeof item.license === "string" && item.license.trim().length > 0
          ? item.license.trim()
          : undefined,
      enabled: typeof item.enabled === "boolean" ? item.enabled : true,
      isPreset: Boolean(item.isPreset),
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

function normalizeNgWordSettings(raw: unknown): NgWordSettings {
  const defaults = createDefaultNgWordSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  const customWords = Array.isArray(raw.customWords)
    ? sanitizeWordList(
        raw.customWords.filter((w): w is string => typeof w === "string"),
      )
    : [];
  const excludedWords = Array.isArray(raw.excludedWords)
    ? sanitizeWordList(
        raw.excludedWords.filter((w): w is string => typeof w === "string"),
      )
    : [];

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaults.enabled,
    subscriptions: normalizeNgWordSubscriptions(raw.subscriptions),
    customWords,
    excludedWords,
  };
}

function normalizeImageConvertSettings(raw: unknown): ImageConvertSettings {
  const defaults = createDefaultImageConvertSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  return {
    format: isImageConvertFormat(raw.format) ? raw.format : defaults.format,
    qualityMode: isImageConvertQualityMode(raw.qualityMode)
      ? raw.qualityMode
      : defaults.qualityMode,
    targetSsim: clampFloat(raw.targetSsim, 0.75, 0.99, defaults.targetSsim),
    maxFileSizeKb: clampInt(
      raw.maxFileSizeKb,
      0,
      51200,
      defaults.maxFileSizeKb,
    ),
    webpLossless:
      typeof raw.webpLossless === "boolean"
        ? raw.webpLossless
        : defaults.webpLossless,
    webpQuality: clampInt(raw.webpQuality, 1, 100, defaults.webpQuality),
    avifQuality: clampInt(raw.avifQuality, 1, 100, defaults.avifQuality),
    avifSpeed: clampInt(raw.avifSpeed, 0, 10, defaults.avifSpeed),
  };
}

function isMisskeyVisibility(value: unknown): value is MisskeyVisibility {
  return value === "public" || value === "home" || value === "followers";
}

function isMastodonVisibility(value: unknown): value is MastodonVisibility {
  return (
    value === "public" ||
    value === "unlisted" ||
    value === "private" ||
    value === "direct"
  );
}

function defaultTargetName(type: TargetType): string {
  if (type === "misskey") return "Misskey";
  if (type === "mastodon") return "Mastodon";
  return "X";
}

function defaultMaxTextLength(type: TargetType): number {
  if (type === "misskey") return 3000;
  if (type === "mastodon") return 500;
  return 280;
}

function defaultMaxFiles(type: TargetType): number {
  if (type === "misskey") return 16;
  return 4;
}

const MAX_STORED_MIME_TYPES = 64;
const MAX_MIME_TYPE_LENGTH = 128;

function sanitizeMimeTypes(value: unknown): string[] | undefined {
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

/**
 * LocalStorage 上のアプリ設定・投稿先ターゲット定義・設定完了診断を管理するサービスクラス。
 * 個人利用前提の軽量設定永続化を担当する。
 */
export class SettingsService {
  /**
   * Misskey 用の初期ターゲット設定を生成する（デフォルト最大16枚・3000文字）。
   * @param overrides 上書きする初期プロパティ
   */
  createMisskeyTarget(overrides?: Partial<PostTarget>): PostTarget {
    return {
      id: this.generateTargetId("misskey"),
      name: "Misskey.io",
      type: "misskey",
      group: "",
      misskeyVisibility: "public",
      misskeyLocalOnly: false,
      endpoint: "https://misskey.io",
      token: "",
      accountHandle: "",
      maxTextLength: 3000,
      maxFiles: 16,
      enabled: true,
      ...overrides,
    };
  }

  /**
   * Mastodon 用の初期ターゲット設定を生成する（デフォルト最大4枚・500文字）。
   * @param overrides 上書きする初期プロパティ
   */
  createMastodonTarget(overrides?: Partial<PostTarget>): PostTarget {
    return {
      id: this.generateTargetId("mastodon"),
      name: "Mastodon",
      type: "mastodon",
      group: "",
      mastodonVisibility: "public",
      endpoint: "https://mastodon.social",
      token: "",
      accountHandle: "",
      maxTextLength: 500,
      maxFiles: 4,
      enabled: false,
      ...overrides,
    };
  }

  /**
   * X 用の初期ターゲット設定を生成する（デフォルトは無料・設定不要の Web Intent、最大4枚・280文字）。
   * @param overrides 上書きする初期プロパティ
   */
  createXTarget(overrides?: Partial<PostTarget>): PostTarget {
    return {
      id: this.generateTargetId("x"),
      name: "X",
      type: "x",
      group: "",
      xMode: "intent",
      endpoint: "",
      token: "",
      accountHandle: "",
      maxTextLength: 280,
      maxFiles: 4,
      enabled: false,
      ...overrides,
    };
  }

  /**
   * 初回起動時および破損フォールバック用のデフォルト設定を生成する。
   */
  createDefaultSettings(): AppSettings {
    return {
      aiProvider: "gemini",
      aiFilterStrictness: "standard",
      geminiApiKey: "",
      customPrompt: "",
      enableAiFilter: true,
      aiThinkingLevel: "low",
      ngWords: createDefaultNgWordSettings(),
      imageConvert: createDefaultImageConvertSettings(),
      themePreference: "auto",
      reduceMotion: false,
      setupCompleted: false,
      targets: [
        this.createMisskeyTarget({ id: "misskey-default" }),
        this.createMastodonTarget({ id: "mastodon-default" }),
        this.createXTarget({ id: "x-default" }),
      ],
    };
  }

  /**
   * Mastodon ターゲットの公開範囲を安全に解決する（未指定時は `"public"`）。
   * @param target 対象のターゲット設定
   */
  resolveMastodonVisibility(target: PostTarget): MastodonVisibility {
    return isMastodonVisibility(target.mastodonVisibility)
      ? target.mastodonVisibility
      : "public";
  }

  /**
   * Misskey ターゲットの公開範囲を安全に解決する（未指定時は `"public"`）。
   * @param target 対象のターゲット設定
   */
  resolveMisskeyVisibility(target: PostTarget): MisskeyVisibility {
    return isMisskeyVisibility(target.misskeyVisibility)
      ? target.misskeyVisibility
      : "public";
  }

  /**
   * ターゲットのグループ名を正規化して返す（未設定・空白のみなら空文字）。
   * @param target 対象のターゲット設定
   */
  resolveGroupName(target: PostTarget): string {
    return target.group?.trim() ?? "";
  }

  /**
   * 登録済みターゲットから重複のないグループ名一覧を出現順で抽出する。
   * @param targets ターゲット配列
   */
  collectGroupNames(targets: PostTarget[]): string[] {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const target of targets) {
      const group = this.resolveGroupName(target);
      if (group && !seen.has(group)) {
        seen.add(group);
        names.push(group);
      }
    }
    return names;
  }

  /**
   * 指定IDのターゲットを一覧内で上下へ1つ移動した新しい配列を返す。
   * @param targets 元のターゲット配列
   * @param targetId 移動対象のターゲットID
   * @param direction `-1` で上へ、`1` で下へ移動
   */
  moveTargetInList(
    targets: PostTarget[],
    targetId: string,
    direction: -1 | 1,
  ): PostTarget[] {
    const index = targets.findIndex((target) => target.id === targetId);
    if (index === -1) {
      return targets;
    }
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= targets.length) {
      return targets;
    }

    const reordered = [...targets];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIndex, 0, moved);
    return reordered;
  }

  /**
   * 指定グループに属する全ターゲットの ON/OFF を一括トグルした新しい配列を返す。
   * 全員ONなら全員OFF、一部ONまたは全員OFFなら全員ONにする。
   * @param targets 元のターゲット配列
   * @param groupName 対象グループ名
   */
  toggleGroupTargets(targets: PostTarget[], groupName: string): PostTarget[] {
    const normalized = groupName.trim();
    if (!normalized) {
      return targets;
    }

    const members = targets.filter(
      (target) => this.resolveGroupName(target) === normalized,
    );
    if (members.length === 0) {
      return targets;
    }

    const nextEnabled = !members.every((target) => target.enabled);
    return targets.map((target) =>
      this.resolveGroupName(target) === normalized
        ? { ...target, enabled: nextEnabled }
        : target,
    );
  }

  /**
   * X ターゲットの有効な連携方式を解決する（未指定時は既存URLの有無から後方互換判定）。
   * @param target 対象のターゲット設定
   */
  resolveXMode(target: PostTarget): XAuthMode {
    if (isXAuthMode(target.xMode)) {
      return target.xMode;
    }
    return target.endpoint?.trim() ? "relay" : "intent";
  }

  /**
   * 指定ターゲットが投稿可能な設定状態を満たしているかを判定する。
   * @param target 判定対象のターゲット
   * @param xOAuthConnected Cloudflare Workers の X OAuth ログイン済み状態
   */
  isTargetReady(target: PostTarget, xOAuthConnected = false): boolean {
    if (target.type === "misskey" || target.type === "mastodon") {
      return Boolean(target.endpoint?.trim() && target.token?.trim());
    }

    const mode = this.resolveXMode(target);
    if (mode === "intent") {
      return true;
    }
    if (mode === "oauth") {
      return xOAuthConnected;
    }
    return Boolean(target.endpoint?.trim());
  }

  /**
   * 現在の設定内容から未設定項目や不足している必須設定を洗い出して返す。
   * @param settings 現在のアプリ設定
   * @param xOAuthConnected Cloudflare Workers の X OAuth ログイン済み状態
   */
  getSetupIssues(settings: AppSettings, xOAuthConnected = false): SetupIssue[] {
    const issues: SetupIssue[] = [];

    if (
      settings.enableAiFilter &&
      settings.aiProvider === "gemini" &&
      settings.geminiApiKey.trim().length === 0
    ) {
      issues.push({
        id: "missing-gemini-key",
        message:
          "AI文面フィルタ（Gemini API）が有効ですが、Gemini APIキーが未設定です（ブラウザ組み込みAIへ切り替えるか、設定でOFFにできます）。",
        severity: "warning",
      });
    }

    const enabledTargets = settings.targets.filter((target) => target.enabled);
    if (enabledTargets.length === 0) {
      issues.push({
        id: "no-enabled-targets",
        message:
          "有効な投稿先がありません。上部のターゲットバーで投稿先をONにするか、設定画面から追加してください。",
        severity: "warning",
      });
      return issues;
    }

    for (const target of enabledTargets) {
      if (target.type === "misskey") {
        const missingUrl = !target.endpoint?.trim();
        const missingToken = !target.token?.trim();
        if (missingUrl && missingToken) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のインスタンスURLとAPIトークンが未設定です（MiAuthで1クリック連携できます）。`,
            severity: "warning",
          });
        } else if (missingUrl) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のMisskeyインスタンスURLが未設定です。`,
            severity: "warning",
          });
        } else if (missingToken) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のMisskeyアクセストークンが未設定です（MiAuth連携または手動入力してください）。`,
            severity: "warning",
          });
        }
        continue;
      }

      if (target.type === "mastodon") {
        const missingUrl = !target.endpoint?.trim();
        const missingToken = !target.token?.trim();
        if (missingUrl && missingToken) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のインスタンスURLとアクセストークンが未設定です（OAuth連携または手動入力してください）。`,
            severity: "warning",
          });
        } else if (missingUrl) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のMastodonインスタンスURLが未設定です。`,
            severity: "warning",
          });
        } else if (missingToken) {
          issues.push({
            id: `target-${target.id}`,
            message: `「${target.name}」のMastodonアクセストークンが未設定です（OAuth連携または手動入力してください）。`,
            severity: "warning",
          });
        }
        continue;
      }

      const mode = this.resolveXMode(target);
      if (mode === "oauth" && !xOAuthConnected) {
        issues.push({
          id: `target-${target.id}`,
          message: `「${target.name}」は X OAuth 自動投稿モードですが未ログインです。設定画面から「Xでログイン」するか、無料の Web Intent モードへ切り替えてください。`,
          severity: "warning",
        });
      } else if (mode === "relay" && !target.endpoint?.trim()) {
        issues.push({
          id: `target-${target.id}`,
          message: `「${target.name}」の中継エンドポイントURLが未設定です。URLを指定するか、無料の Web Intent モードへ切り替えてください。`,
          severity: "warning",
        });
      }
    }

    return issues;
  }

  /**
   * LocalStorage から設定を読み込み、欠損や型不正を安全な値へ正規化して返す。
   * 既存のバージョンで既にAPIキー・トークン等を設定済みの端末は `setupCompleted: true` とみなす。
   */
  loadSettings(): AppSettings {
    const defaults = this.createDefaultSettings();

    if (typeof localStorage === "undefined") {
      return defaults;
    }

    try {
      const rawJson = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!rawJson) {
        return defaults;
      }

      const parsed: unknown = JSON.parse(rawJson);
      if (!isRecord(parsed)) {
        return defaults;
      }

      const parsedTargets = Array.isArray(parsed.targets)
        ? parsed.targets
            .map((item) => this.normalizeTarget(item))
            .filter((item): item is PostTarget => item !== null)
        : defaults.targets;

      const targets =
        parsedTargets.length > 0 ? parsedTargets : defaults.targets;
      const geminiApiKey =
        typeof parsed.geminiApiKey === "string" ? parsed.geminiApiKey : "";

      const hasLegacyCredential =
        geminiApiKey.trim().length > 0 ||
        targets.some(
          (target) =>
            ((target.type === "misskey" || target.type === "mastodon") &&
              Boolean(target.token?.trim())) ||
            (target.type === "x" && Boolean(target.endpoint?.trim())),
        );

      const setupCompleted =
        typeof parsed.setupCompleted === "boolean"
          ? parsed.setupCompleted
          : hasLegacyCredential;

      const enableAiFilter =
        typeof parsed.enableAiFilter === "boolean"
          ? parsed.enableAiFilter
          : defaults.enableAiFilter;
      const aiProvider: AiProviderId = isAiProviderId(parsed.aiProvider)
        ? parsed.aiProvider
        : enableAiFilter
          ? "gemini"
          : "none";

      return {
        aiProvider,
        aiFilterStrictness: isAiFilterStrictness(parsed.aiFilterStrictness)
          ? parsed.aiFilterStrictness
          : defaults.aiFilterStrictness,
        geminiApiKey,
        customPrompt:
          typeof parsed.customPrompt === "string" ? parsed.customPrompt : "",
        enableAiFilter: aiProvider === "none" ? false : enableAiFilter,
        aiThinkingLevel: isAiThinkingLevel(parsed.aiThinkingLevel)
          ? parsed.aiThinkingLevel
          : defaults.aiThinkingLevel,
        ngWords: normalizeNgWordSettings(parsed.ngWords),
        imageConvert: normalizeImageConvertSettings(parsed.imageConvert),
        themePreference: isThemePreference(parsed.themePreference)
          ? parsed.themePreference
          : defaults.themePreference,
        reduceMotion:
          typeof parsed.reduceMotion === "boolean"
            ? parsed.reduceMotion
            : defaults.reduceMotion,
        setupCompleted,
        targets,
      };
    } catch {
      return defaults;
    }
  }

  /**
   * 編集済み設定の各項目をトリム・数値正規化し、安全な `AppSettings` へ整える。
   * @param settings 入力フォームから受け取った設定
   */
  sanitizeSettings(settings: AppSettings): AppSettings {
    const aiProvider: AiProviderId = isAiProviderId(settings.aiProvider)
      ? settings.aiProvider
      : "gemini";
    const enableAiFilter =
      aiProvider === "none" ? false : Boolean(settings.enableAiFilter);

    return {
      aiProvider,
      aiFilterStrictness: isAiFilterStrictness(settings.aiFilterStrictness)
        ? settings.aiFilterStrictness
        : "standard",
      geminiApiKey: settings.geminiApiKey.trim(),
      customPrompt: settings.customPrompt,
      enableAiFilter,
      aiThinkingLevel: isAiThinkingLevel(settings.aiThinkingLevel)
        ? settings.aiThinkingLevel
        : "low",
      ngWords: normalizeNgWordSettings(settings.ngWords),
      imageConvert: normalizeImageConvertSettings(settings.imageConvert),
      themePreference: isThemePreference(settings.themePreference)
        ? settings.themePreference
        : "auto",
      reduceMotion: Boolean(settings.reduceMotion),
      setupCompleted: settings.setupCompleted,
      targets: settings.targets.map((target) => ({
        ...target,
        name: target.name.trim() || defaultTargetName(target.type),
        group: target.group?.trim() ?? "",
        xMode: target.type === "x" ? this.resolveXMode(target) : undefined,
        misskeyVisibility:
          target.type === "misskey"
            ? this.resolveMisskeyVisibility(target)
            : undefined,
        misskeyLocalOnly:
          target.type === "misskey"
            ? Boolean(target.misskeyLocalOnly)
            : undefined,
        mastodonVisibility:
          target.type === "mastodon"
            ? this.resolveMastodonVisibility(target)
            : undefined,
        mastodonSupportedMimeTypes:
          target.type === "mastodon"
            ? sanitizeMimeTypes(target.mastodonSupportedMimeTypes)
            : undefined,
        endpoint: target.endpoint?.trim() ?? "",
        token: target.token?.trim() ?? "",
        accountHandle: target.accountHandle?.trim() ?? "",
        maxTextLength: sanitizePositiveInt(
          target.maxTextLength,
          defaultMaxTextLength(target.type),
        ),
        maxFiles: sanitizePositiveInt(
          target.maxFiles,
          defaultMaxFiles(target.type),
          MAX_TARGET_FILES_LIMIT,
        ),
      })),
    };
  }

  /**
   * 設定を LocalStorage へ保存する。
   * プライベートブラウジングや `QuotaExceededError` 時も例外を送出せず安全に継続し、成否を返す。
   * @param settings 保存する設定オブジェクト
   */
  saveSettings(settings: AppSettings): boolean {
    if (typeof localStorage === "undefined") {
      return false;
    }

    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      return true;
    } catch {
      return false;
    }
  }

  private generateTargetId(prefix: TargetType): string {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}-${Date.now().toString(36)}`;
  }

  private normalizeTarget(raw: unknown): PostTarget | null {
    if (!isRecord(raw)) {
      return null;
    }

    const type = raw.type;
    if (type !== "misskey" && type !== "mastodon" && type !== "x") {
      return null;
    }

    const id =
      typeof raw.id === "string" && raw.id.trim().length > 0
        ? raw.id
        : this.generateTargetId(type);
    const name =
      typeof raw.name === "string" && raw.name.trim().length > 0
        ? raw.name
        : defaultTargetName(type);
    const endpoint = typeof raw.endpoint === "string" ? raw.endpoint : "";
    const xMode: XAuthMode | undefined =
      type === "x"
        ? isXAuthMode(raw.xMode)
          ? raw.xMode
          : endpoint.trim()
            ? "relay"
            : "intent"
        : undefined;

    return {
      id,
      name,
      type,
      group: typeof raw.group === "string" ? raw.group.trim() : "",
      xMode,
      misskeyVisibility:
        type === "misskey"
          ? isMisskeyVisibility(raw.misskeyVisibility)
            ? raw.misskeyVisibility
            : "public"
          : undefined,
      misskeyLocalOnly:
        type === "misskey" ? Boolean(raw.misskeyLocalOnly) : undefined,
      mastodonVisibility:
        type === "mastodon"
          ? isMastodonVisibility(raw.mastodonVisibility)
            ? raw.mastodonVisibility
            : "public"
          : undefined,
      mastodonSupportedMimeTypes:
        type === "mastodon"
          ? sanitizeMimeTypes(raw.mastodonSupportedMimeTypes)
          : undefined,
      endpoint,
      token: typeof raw.token === "string" ? raw.token : "",
      accountHandle:
        typeof raw.accountHandle === "string" ? raw.accountHandle : "",
      maxTextLength: sanitizePositiveInt(
        raw.maxTextLength,
        defaultMaxTextLength(type),
      ),
      maxFiles: sanitizePositiveInt(
        raw.maxFiles,
        defaultMaxFiles(type),
        MAX_TARGET_FILES_LIMIT,
      ),
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : false,
    };
  }
}

/** アプリ全体で共有する `SettingsService` インスタンス */
export const settingsService = new SettingsService();
