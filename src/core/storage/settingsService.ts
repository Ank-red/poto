import type {
  AppSettings,
  PostTarget,
  SetupIssue,
  TargetType,
  XAuthMode,
} from "../types";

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

function isXAuthMode(value: unknown): value is XAuthMode {
  return value === "intent" || value === "oauth" || value === "relay";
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
   * X 用の初期ターゲット設定を生成する（デフォルトは無料・設定不要の Web Intent、最大20枚・280文字）。
   * @param overrides 上書きする初期プロパティ
   */
  createXTarget(overrides?: Partial<PostTarget>): PostTarget {
    return {
      id: this.generateTargetId("x"),
      name: "X",
      type: "x",
      xMode: "intent",
      endpoint: "",
      token: "",
      accountHandle: "",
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
      setupCompleted: false,
      targets: [
        this.createMisskeyTarget({ id: "misskey-default" }),
        this.createXTarget({ id: "x-default" }),
      ],
    };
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
    if (target.type === "misskey") {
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

    if (settings.enableAiFilter && settings.geminiApiKey.trim().length === 0) {
      issues.push({
        id: "missing-gemini-key",
        message:
          "AI文面フィルタがONですが、Gemini APIキーが未設定です（フィルタを使わない場合は設定でOFFにできます）。",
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
            (target.type === "misskey" && Boolean(target.token?.trim())) ||
            (target.type === "x" && Boolean(target.endpoint?.trim())),
        );

      const setupCompleted =
        typeof parsed.setupCompleted === "boolean"
          ? parsed.setupCompleted
          : hasLegacyCredential;

      return {
        geminiApiKey,
        customPrompt:
          typeof parsed.customPrompt === "string" ? parsed.customPrompt : "",
        enableAiFilter:
          typeof parsed.enableAiFilter === "boolean"
            ? parsed.enableAiFilter
            : defaults.enableAiFilter,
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
    return {
      geminiApiKey: settings.geminiApiKey.trim(),
      customPrompt: settings.customPrompt,
      enableAiFilter: settings.enableAiFilter,
      setupCompleted: settings.setupCompleted,
      targets: settings.targets.map((target) => ({
        ...target,
        name:
          target.name.trim() || (target.type === "misskey" ? "Misskey" : "X"),
        xMode: target.type === "x" ? this.resolveXMode(target) : undefined,
        endpoint: target.endpoint?.trim() ?? "",
        token: target.token?.trim() ?? "",
        accountHandle: target.accountHandle?.trim() ?? "",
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
      xMode,
      endpoint,
      token: typeof raw.token === "string" ? raw.token : "",
      accountHandle:
        typeof raw.accountHandle === "string" ? raw.accountHandle : "",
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
