/** LocalStorage 上のアプリ設定・投稿先ターゲット定義・設定完了診断を管理するモジュール */
import { createDefaultNgWordSettings } from "./filterNgWordService.ts";
import {
  createDefaultImageConvertSettings,
  defaultMaxFiles,
  defaultMaxTextLength,
  defaultTargetName,
  isAiFilterStrictness,
  isAiProviderId,
  isAiThinkingLevel,
  isMastodonVisibility,
  isMisskeyVisibility,
  isRecord,
  isThemePreference,
  normalizeImageConvertSettings,
  normalizeNgWordSettings,
  sanitizeMimeTypes,
  sanitizePositiveInt,
} from "./storageSettingsNormalize.ts";
import { extractMisskeyFolderId } from "./targetMisskey.ts";
import type {
  AiProviderId,
  AppSettings,
  MastodonVisibility,
  MisskeyVisibility,
  PostTarget,
  SetupIssue,
  TargetType,
} from "./types.ts";

const SETTINGS_STORAGE_KEY = "poto:settings:v1";

/** 汎用入力UI (`FieldSend.svelte`) と整合する添付ファイル上限の最大値 */
export const MAX_TARGET_FILES_LIMIT = 20;

const TOKEN_REQUIRED_TYPES: ReadonlySet<TargetType> = new Set([
  "misskey",
  "mastodon",
]);

function generateTargetId(prefix: TargetType): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}

function resolveLoadedAiProvider(
  rawProvider: unknown,
  enableAiFilter: boolean,
): AiProviderId {
  if (isAiProviderId(rawProvider)) {
    return rawProvider;
  }
  return enableAiFilter ? "gemini" : "none";
}

function collectCredentialTargetSetupIssue(
  target: PostTarget,
): SetupIssue | null {
  const missingUrl = !target.endpoint?.trim();
  const missingToken = !target.token?.trim();
  if (!missingUrl && !missingToken) {
    return null;
  }

  if (target.type === "misskey") {
    let message = `「${target.name}」のMisskeyアクセストークンが未設定です（MiAuth連携または手動入力してください）。`;
    if (missingUrl && missingToken) {
      message = `「${target.name}」のインスタンスURLとAPIトークンが未設定です（MiAuthで1クリック連携できます）。`;
    } else if (missingUrl) {
      message = `「${target.name}」のMisskeyインスタンスURLが未設定です。`;
    }
    return { id: `target-${target.id}`, message, severity: "warning" };
  }

  if (target.type === "mastodon") {
    let message = `「${target.name}」のMastodonアクセストークンが未設定です（OAuth連携または手動入力してください）。`;
    if (missingUrl && missingToken) {
      message = `「${target.name}」のインスタンスURLとアクセストークンが未設定です（OAuth連携または手動入力してください）。`;
    } else if (missingUrl) {
      message = `「${target.name}」のMastodonインスタンスURLが未設定です。`;
    }
    return { id: `target-${target.id}`, message, severity: "warning" };
  }

  return null;
}

function resolveTargetNonEmptyString(
  value: unknown,
  fallback: () => string,
): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : fallback();
}

function resolveMisskeyFolderPair(
  type: TargetType,
  rawFolderId: unknown,
  rawFolderName: unknown,
): { misskeyFolderId?: string; misskeyFolderName?: string } {
  if (type !== "misskey") {
    return { misskeyFolderId: undefined, misskeyFolderName: undefined };
  }
  const folderId =
    typeof rawFolderId === "string" ? extractMisskeyFolderId(rawFolderId) : "";
  const folderName =
    folderId && typeof rawFolderName === "string"
      ? rawFolderName
          .replace(/\p{Cc}+/gu, "")
          .trim()
          .slice(0, 128)
      : "";
  return { misskeyFolderId: folderId, misskeyFolderName: folderName };
}

/** Misskey 用の初期ターゲット設定を生成する（デフォルト最大16枚・3000文字）。 */
export function createMisskeyTarget(
  overrides?: Partial<PostTarget>,
): PostTarget {
  return {
    id: generateTargetId("misskey"),
    name: "Misskey.io",
    type: "misskey",
    group: "",
    misskeyVisibility: "public",
    misskeyLocalOnly: false,
    misskeyFolderId: "",
    misskeyFolderName: "",
    endpoint: "https://misskey.io",
    token: "",
    accountHandle: "",
    maxTextLength: 3000,
    maxFiles: 16,
    enabled: true,
    ...overrides,
  };
}

/** Mastodon 用の初期ターゲット設定を生成する（デフォルト最大4枚・500文字）。 */
export function createMastodonTarget(
  overrides?: Partial<PostTarget>,
): PostTarget {
  return {
    id: generateTargetId("mastodon"),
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

/** X 用の初期ターゲット設定を生成する（設定不要の共有方式、最大4枚・280文字）。 */
export function createXTarget(overrides?: Partial<PostTarget>): PostTarget {
  return {
    id: generateTargetId("x"),
    name: "X",
    type: "x",
    group: "",
    endpoint: "",
    token: "",
    accountHandle: "",
    maxTextLength: 280,
    maxFiles: 4,
    enabled: false,
    ...overrides,
  };
}

/** 初回起動時および破損フォールバック用のデフォルト設定を生成する（AI フィルタは既定で OFF）。 */
export function createDefaultSettings(): AppSettings {
  return {
    aiProvider: "none",
    aiFilterStrictness: "standard",
    geminiApiKey: "",
    customPrompt: "",
    enableAiFilter: false,
    aiThinkingLevel: "low",
    ngWords: createDefaultNgWordSettings(),
    imageConvert: createDefaultImageConvertSettings(),
    themePreference: "auto",
    reduceMotion: false,
    setupCompleted: false,
    targets: [
      createMisskeyTarget({ id: "misskey-default" }),
      createMastodonTarget({ id: "mastodon-default" }),
      createXTarget({ id: "x-default" }),
    ],
  };
}

/** Mastodon ターゲットの公開範囲を安全に解決する（未指定時は `"public"`） */
export function resolveMastodonVisibility(
  target: PostTarget,
): MastodonVisibility {
  return isMastodonVisibility(target.mastodonVisibility)
    ? target.mastodonVisibility
    : "public";
}

/** Misskey ターゲットの公開範囲を安全に解決する（未指定時は `"public"`） */
export function resolveMisskeyVisibility(
  target: PostTarget,
): MisskeyVisibility {
  return isMisskeyVisibility(target.misskeyVisibility)
    ? target.misskeyVisibility
    : "public";
}

/** ターゲットのグループ名を正規化して返す（未設定・空白のみなら空文字） */
export function resolveGroupName(target: PostTarget): string {
  return target.group?.trim() ?? "";
}

/** 登録済みターゲットから重複のないグループ名一覧を出現順で抽出する */
export function collectGroupNames(targets: readonly PostTarget[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const target of targets) {
    const group = resolveGroupName(target);
    if (group && !seen.has(group)) {
      seen.add(group);
      names.push(group);
    }
  }
  return names;
}

/** 指定IDのターゲットを一覧内で上下へ1つ移動した新しい配列を返す */
export function moveTargetInList(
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
  if (!moved) {
    return targets;
  }
  reordered.splice(nextIndex, 0, moved);
  return reordered;
}

/** 指定グループに属する全ターゲットの ON/OFF を一括トグルした新しい配列を返す */
export function toggleGroupTargets(
  targets: PostTarget[],
  groupName: string,
): PostTarget[] {
  const normalized = groupName.trim();
  if (!normalized) {
    return targets;
  }

  const members = targets.filter(
    (target) => resolveGroupName(target) === normalized,
  );
  if (members.length === 0) {
    return targets;
  }

  const nextEnabled = !members.every((target) => target.enabled);
  return targets.map((target) =>
    resolveGroupName(target) === normalized
      ? { ...target, enabled: nextEnabled }
      : target,
  );
}

/** 指定ターゲットが投稿可能な設定状態を満たしているかを判定する */
export function isTargetReady(target: PostTarget): boolean {
  if (TOKEN_REQUIRED_TYPES.has(target.type)) {
    return Boolean(target.endpoint?.trim() && target.token?.trim());
  }
  return true;
}

/** 現在の設定内容から未設定項目や不足している必須設定を洗い出して返す */
export function getSetupIssues(settings: AppSettings): SetupIssue[] {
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
    if (!TOKEN_REQUIRED_TYPES.has(target.type)) {
      continue;
    }
    const targetIssue = collectCredentialTargetSetupIssue(target);
    if (targetIssue) {
      issues.push(targetIssue);
    }
  }

  return issues;
}

/** 編集済み設定の各項目をトリム・数値正規化し、安全な `AppSettings` へ整える */
export function sanitizeSettings(settings: AppSettings): AppSettings {
  const aiProvider: AiProviderId = isAiProviderId(settings.aiProvider)
    ? settings.aiProvider
    : "none";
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
    setupCompleted: Boolean(settings.setupCompleted),
    targets: settings.targets.map((target) => ({
      ...target,
      name: target.name.trim() || defaultTargetName(target.type),
      group: target.group?.trim() ?? "",
      misskeyVisibility:
        target.type === "misskey"
          ? resolveMisskeyVisibility(target)
          : undefined,
      misskeyLocalOnly:
        target.type === "misskey"
          ? Boolean(target.misskeyLocalOnly)
          : undefined,
      ...resolveMisskeyFolderPair(
        target.type,
        target.misskeyFolderId,
        target.misskeyFolderName,
      ),
      mastodonVisibility:
        target.type === "mastodon"
          ? resolveMastodonVisibility(target)
          : undefined,
      mastodonSupportedMimeTypes:
        target.type === "mastodon"
          ? sanitizeMimeTypes(target.mastodonSupportedMimeTypes)
          : undefined,
      endpoint: target.type === "x" ? "" : (target.endpoint?.trim() ?? ""),
      token: target.type === "x" ? "" : (target.token?.trim() ?? ""),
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

function resolveLoadedMisskeyVisibility(
  type: TargetType,
  rawVal: unknown,
): MisskeyVisibility | undefined {
  if (type !== "misskey") {
    return undefined;
  }
  return isMisskeyVisibility(rawVal) ? rawVal : "public";
}

function resolveLoadedMastodonVisibility(
  type: TargetType,
  rawVal: unknown,
): MastodonVisibility | undefined {
  if (type !== "mastodon") {
    return undefined;
  }
  return isMastodonVisibility(rawVal) ? rawVal : "public";
}

function normalizeLoadedTarget(raw: unknown): PostTarget | null {
  if (!isRecord(raw)) {
    return null;
  }

  const type = raw["type"];
  if (type !== "misskey" && type !== "mastodon" && type !== "x") {
    return null;
  }

  const id = resolveTargetNonEmptyString(raw["id"], () =>
    generateTargetId(type),
  );
  const name = resolveTargetNonEmptyString(raw["name"], () =>
    defaultTargetName(type),
  );
  const hasRemoteAuth = TOKEN_REQUIRED_TYPES.has(type);
  const rawEndpoint = raw["endpoint"];
  const rawToken = raw["token"];
  const rawGroup = raw["group"];
  const rawAccountHandle = raw["accountHandle"];
  const rawEnabled = raw["enabled"];
  const endpoint =
    hasRemoteAuth && typeof rawEndpoint === "string" ? rawEndpoint : "";
  const token = hasRemoteAuth && typeof rawToken === "string" ? rawToken : "";

  return {
    id,
    name,
    type,
    group: typeof rawGroup === "string" ? rawGroup.trim() : "",
    misskeyVisibility: resolveLoadedMisskeyVisibility(
      type,
      raw["misskeyVisibility"],
    ),
    misskeyLocalOnly:
      type === "misskey" ? Boolean(raw["misskeyLocalOnly"]) : undefined,
    ...resolveMisskeyFolderPair(
      type,
      raw["misskeyFolderId"],
      raw["misskeyFolderName"],
    ),
    mastodonVisibility: resolveLoadedMastodonVisibility(
      type,
      raw["mastodonVisibility"],
    ),
    mastodonSupportedMimeTypes:
      type === "mastodon"
        ? sanitizeMimeTypes(raw["mastodonSupportedMimeTypes"])
        : undefined,
    endpoint,
    token,
    accountHandle: typeof rawAccountHandle === "string" ? rawAccountHandle : "",
    maxTextLength: sanitizePositiveInt(
      raw["maxTextLength"],
      defaultMaxTextLength(type),
    ),
    maxFiles: sanitizePositiveInt(
      raw["maxFiles"],
      defaultMaxFiles(type),
      MAX_TARGET_FILES_LIMIT,
    ),
    enabled: typeof rawEnabled === "boolean" ? rawEnabled : false,
  };
}

/** LocalStorage キーを保持しアプリ設定の読み込み・永続化を行うサービスクラス */
export class SettingsService {
  private readonly storageKey: string;

  constructor(storageKey = SETTINGS_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  /** LocalStorage から設定を読み込み、欠損や型不正を安全な値へ正規化して返す */
  loadSettings(): AppSettings {
    const defaults = createDefaultSettings();

    if (typeof localStorage === "undefined") {
      return defaults;
    }

    try {
      const rawJson = localStorage.getItem(this.storageKey);
      if (!rawJson) {
        return defaults;
      }

      const parsed: unknown = JSON.parse(rawJson);
      if (!isRecord(parsed)) {
        return defaults;
      }

      const rawTargets = parsed["targets"];
      const parsedTargets = Array.isArray(rawTargets)
        ? rawTargets
            .map((item) => normalizeLoadedTarget(item))
            .filter((item): item is PostTarget => item !== null)
        : defaults.targets;

      const targets =
        parsedTargets.length > 0 ? parsedTargets : defaults.targets;
      const rawGeminiKey = parsed["geminiApiKey"];
      const geminiApiKey = typeof rawGeminiKey === "string" ? rawGeminiKey : "";

      const hasLegacyCredential =
        geminiApiKey.trim().length > 0 ||
        targets.some(
          (target) =>
            ((target.type === "misskey" || target.type === "mastodon") &&
              Boolean(target.token?.trim())) ||
            (target.type === "x" && Boolean(target.endpoint?.trim())),
        );

      const rawSetupCompleted = parsed["setupCompleted"];
      const setupCompleted =
        typeof rawSetupCompleted === "boolean"
          ? rawSetupCompleted
          : hasLegacyCredential;

      const rawEnableAiFilter = parsed["enableAiFilter"];
      const enableAiFilter =
        typeof rawEnableAiFilter === "boolean"
          ? rawEnableAiFilter
          : defaults.enableAiFilter;
      const aiProvider = resolveLoadedAiProvider(
        parsed["aiProvider"],
        enableAiFilter,
      );

      const rawStrictness = parsed["aiFilterStrictness"];
      const rawCustomPrompt = parsed["customPrompt"];
      const rawThinkingLevel = parsed["aiThinkingLevel"];
      const rawThemePref = parsed["themePreference"];
      const rawReduceMotion = parsed["reduceMotion"];

      return {
        aiProvider,
        aiFilterStrictness: isAiFilterStrictness(rawStrictness)
          ? rawStrictness
          : defaults.aiFilterStrictness,
        geminiApiKey,
        customPrompt:
          typeof rawCustomPrompt === "string" ? rawCustomPrompt : "",
        enableAiFilter: aiProvider === "none" ? false : enableAiFilter,
        aiThinkingLevel: isAiThinkingLevel(rawThinkingLevel)
          ? rawThinkingLevel
          : defaults.aiThinkingLevel,
        ngWords: normalizeNgWordSettings(parsed["ngWords"]),
        imageConvert: normalizeImageConvertSettings(parsed["imageConvert"]),
        themePreference: isThemePreference(rawThemePref)
          ? rawThemePref
          : defaults.themePreference,
        reduceMotion:
          typeof rawReduceMotion === "boolean"
            ? rawReduceMotion
            : defaults.reduceMotion,
        setupCompleted,
        targets,
      };
    } catch {
      return defaults;
    }
  }

  /** 設定を LocalStorage へ保存する（`QuotaExceededError` 等でも例外を送出せず成否を返す） */
  saveSettings(settings: AppSettings): boolean {
    if (typeof localStorage === "undefined") {
      return false;
    }

    try {
      localStorage.setItem(this.storageKey, JSON.stringify(settings));
      return true;
    } catch {
      return false;
    }
  }
}

/** アプリ全体で共有する `SettingsService` インスタンス */
export const settingsService = new SettingsService();
