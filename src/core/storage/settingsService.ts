import type { AppSettings, PostTarget, TargetType } from "../types";

const SETTINGS_STORAGE_KEY = "poto:settings:v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sanitizePositiveInt(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return fallback;
}

/**
 * LocalStorage 上のアプリ設定および投稿先ターゲット定義を管理するサービスクラス。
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
      endpoint: "https://misskey.io",
      token: "",
      maxTextLength: 3000,
      maxFiles: 16,
      enabled: true,
      ...overrides,
    };
  }

  /**
   * X 用の初期ターゲット設定を生成する（デフォルト最大20枚・280文字）。
   * @param overrides 上書きする初期プロパティ
   */
  createXTarget(overrides?: Partial<PostTarget>): PostTarget {
    return {
      id: this.generateTargetId("x"),
      name: "X",
      type: "x",
      endpoint: "",
      token: "",
      maxTextLength: 280,
      maxFiles: 20,
      enabled: false,
      ...overrides,
    };
  }

  /**
   * 初回起動時および破損フォールバック用のデフォルト設定を生成する。
   */
  createDefaultSettings(): AppSettings {
    return {
      geminiApiKey: "",
      customPrompt: "",
      enableAiFilter: true,
      targets: [
        this.createMisskeyTarget({ id: "misskey-default" }),
        this.createXTarget({ id: "x-default" }),
      ],
    };
  }

  /**
   * LocalStorage から設定を読み込み、欠損や型不正を安全な値へ正規化して返す。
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

      return {
        geminiApiKey:
          typeof parsed.geminiApiKey === "string" ? parsed.geminiApiKey : "",
        customPrompt:
          typeof parsed.customPrompt === "string" ? parsed.customPrompt : "",
        enableAiFilter:
          typeof parsed.enableAiFilter === "boolean"
            ? parsed.enableAiFilter
            : defaults.enableAiFilter,
        targets: parsedTargets.length > 0 ? parsedTargets : defaults.targets,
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
    return {
      geminiApiKey: settings.geminiApiKey.trim(),
      customPrompt: settings.customPrompt,
      enableAiFilter: settings.enableAiFilter,
      targets: settings.targets.map((target) => ({
        ...target,
        name:
          target.name.trim() || (target.type === "misskey" ? "Misskey" : "X"),
        endpoint: target.endpoint?.trim() ?? "",
        token: target.token?.trim() ?? "",
        maxTextLength: sanitizePositiveInt(
          target.maxTextLength,
          target.type === "misskey" ? 3000 : 280,
        ),
        maxFiles: sanitizePositiveInt(
          target.maxFiles,
          target.type === "misskey" ? 16 : 20,
        ),
      })),
    };
  }

  /**
   * 設定を LocalStorage へ保存する。
   * @param settings 保存する設定オブジェクト
   */
  saveSettings(settings: AppSettings): void {
    if (typeof localStorage === "undefined") {
      return;
    }

    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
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
    if (type !== "misskey" && type !== "x") {
      return null;
    }

    const id =
      typeof raw.id === "string" && raw.id.trim().length > 0
        ? raw.id
        : this.generateTargetId(type);
    const name =
      typeof raw.name === "string" && raw.name.trim().length > 0
        ? raw.name
        : type === "misskey"
          ? "Misskey"
          : "X";

    return {
      id,
      name,
      type,
      endpoint: typeof raw.endpoint === "string" ? raw.endpoint : "",
      token: typeof raw.token === "string" ? raw.token : "",
      maxTextLength: sanitizePositiveInt(
        raw.maxTextLength,
        type === "misskey" ? 3000 : 280,
      ),
      maxFiles: sanitizePositiveInt(raw.maxFiles, type === "misskey" ? 16 : 20),
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : false,
    };
  }
}

/** アプリ全体で共有する `SettingsService` インスタンス */
export const settingsService = new SettingsService();
