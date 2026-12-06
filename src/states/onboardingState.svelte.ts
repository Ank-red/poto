import { geminiFilterService } from "../core/ai/geminiFilter";
import { settingsService } from "../core/storage/settingsService";
import { misskeyTargetService } from "../core/targets/misskey";
import { xTargetService } from "../core/targets/x";
import type {
  AppSettings,
  PostTarget,
  XAuthMode,
  XOAuthSessionStatus,
} from "../core/types";

/** 接続テスト・検証処理の表示状態 */
export interface CheckStatus {
  /** 通信中かどうか */
  loading: boolean;
  /** 結果メッセージ */
  message?: string;
  /** エラー表示にするか */
  isError?: boolean;
}

/** sessionStorage に一時保存する Misskey MiAuth 待機情報 */
export interface PendingMiAuthSession {
  /** MiAuth 用に生成した一意セッションID */
  sessionId: string;
  /** 連携先のターゲットID */
  targetId: string;
  /** 正規化済み Misskey オリジンURL */
  endpoint: string;
  /** 復帰先画面 */
  returnTo: "onboarding" | "settings" | "compose";
}

/** sessionStorage で共有する MiAuth 一時保存キー */
export const PENDING_MIAUTH_KEY = "poto:miauth:pending";

/** 初回セットアップのステップ番号 */
export type OnboardingStep = 1 | 2 | 3;

function createSessionUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * 初回セットアップ画面 (`OnboardingView.svelte`) の 3 ステップ進行、
 * 各項目の接続テスト、MiAuth / X OAuth 遷移、および完了保存を管理する状態クラス。
 */
export class OnboardingState {
  /** 現在のステップ（1: AIフィルタ / 2: Misskey / 3: X & 完了） */
  step = $state<OnboardingStep>(1);

  /** セットアップ中の設定ドラフト */
  draft = $state<AppSettings>(settingsService.createDefaultSettings());

  /** Gemini APIキー平文表示フラグ */
  showGeminiKey = $state<boolean>(false);

  /** Misskey 手動トークン欄を展開するか */
  showMisskeyManualToken = $state<boolean>(false);

  /** Misskey トークン平文表示フラグ */
  showMisskeyToken = $state<boolean>(false);

  /** Gemini APIキーの接続確認状態 */
  geminiCheck = $state<CheckStatus>({ loading: false });

  /** Misskey の接続確認状態 */
  misskeyCheck = $state<CheckStatus>({ loading: false });

  /** Cloudflare Workers 側の X OAuth セッション状態 */
  xOAuthSession = $state<XOAuthSessionStatus>({
    configured: false,
    connected: false,
  });

  /** 編集対象の Misskey ターゲット（無ければ null） */
  readonly misskeyTarget = $derived.by<PostTarget | null>(
    () =>
      this.draft.targets.find((target) => target.type === "misskey") ?? null,
  );

  /** 編集対象の X ターゲット（無ければ null） */
  readonly xTarget = $derived.by<PostTarget | null>(
    () => this.draft.targets.find((target) => target.type === "x") ?? null,
  );

  /** 現在選択中の X 連携モード */
  readonly currentXMode = $derived.by<XAuthMode>(() =>
    this.xTarget ? settingsService.resolveXMode(this.xTarget) : "intent",
  );

  /** 完了サマリー用の有効ターゲット名一覧 */
  readonly enabledTargetSummaries = $derived.by<string[]>(() =>
    this.draft.targets
      .filter((target) => target.enabled)
      .map((target) => {
        if (target.type === "misskey") {
          const handle = target.accountHandle
            ? ` (@${target.accountHandle})`
            : target.token?.trim()
              ? "（トークン設定済み）"
              : "（トークン未設定）";
          return `${target.name}${handle}`;
        }

        const mode = settingsService.resolveXMode(target);
        if (mode === "intent") {
          return `${target.name}（無料 Web Intent）`;
        }
        if (mode === "oauth") {
          return this.xOAuthSession.connected
            ? `${target.name}（OAuth 連携済み${this.xOAuthSession.username ? `: @${this.xOAuthSession.username}` : ""}）`
            : `${target.name}（OAuth 未ログイン）`;
        }
        return target.endpoint?.trim()
          ? `${target.name}（外部中継URL設定済み）`
          : `${target.name}（外部中継URL未設定）`;
      }),
  );

  private readonly onPersistDraft: (draft: AppSettings) => void;
  private readonly onComplete: (finalSettings: AppSettings) => void;
  private readonly onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;

  constructor(options: {
    onPersistDraft: (draft: AppSettings) => void;
    onComplete: (finalSettings: AppSettings) => void;
    onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;
  }) {
    this.onPersistDraft = options.onPersistDraft;
    this.onComplete = options.onComplete;
    this.onRefreshXOAuth = options.onRefreshXOAuth;
  }

  /**
   * 現在の設定と X OAuth セッション状態からセットアップ画面を初期化する。
   * @param source 現在のアプリ設定
   * @param xSession 現在の X OAuth 状態
   * @param initialStep 初期表示するステップ番号
   */
  loadFrom(
    source: AppSettings,
    xSession: XOAuthSessionStatus,
    initialStep: OnboardingStep = 1,
  ): void {
    const cloned = structuredClone($state.snapshot(source));

    if (!cloned.targets.some((target) => target.type === "misskey")) {
      cloned.targets.unshift(
        settingsService.createMisskeyTarget({ id: "misskey-default" }),
      );
    }
    if (!cloned.targets.some((target) => target.type === "x")) {
      cloned.targets.push(settingsService.createXTarget({ id: "x-default" }));
    }

    cloned.targets = cloned.targets.map((target) => ({
      ...target,
      group: target.group ?? "",
      endpoint: target.endpoint ?? "",
      token: target.token ?? "",
      accountHandle: target.accountHandle ?? "",
      xMode:
        target.type === "x" ? settingsService.resolveXMode(target) : undefined,
      misskeyVisibility:
        target.type === "misskey"
          ? settingsService.resolveMisskeyVisibility(target)
          : undefined,
      misskeyLocalOnly:
        target.type === "misskey"
          ? Boolean(target.misskeyLocalOnly)
          : undefined,
    }));

    this.draft = cloned;
    this.xOAuthSession = { ...xSession };
    this.step = initialStep;
    this.geminiCheck = { loading: false };
    this.misskeyCheck = { loading: false };
    this.showMisskeyManualToken = Boolean(
      this.misskeyTarget?.token?.trim() && !this.misskeyTarget?.accountHandle,
    );
  }

  /** 指定ステップへ移動する。 */
  goToStep = (nextStep: OnboardingStep): void => {
    this.step = nextStep;
  };

  /** 次のステップへ進む。 */
  nextStep = (): void => {
    if (this.step === 1) {
      this.step = 2;
    } else if (this.step === 2) {
      this.step = 3;
    }
  };

  /** 前のステップへ戻る。 */
  prevStep = (): void => {
    if (this.step === 3) {
      this.step = 2;
    } else if (this.step === 2) {
      this.step = 1;
    }
  };

  /** Gemini APIキー表示を切り替える。 */
  toggleGeminiKeyVisibility = (): void => {
    this.showGeminiKey = !this.showGeminiKey;
  };

  /** Misskey 手動トークン入力欄の開閉を切り替える。 */
  toggleMisskeyManualToken = (): void => {
    this.showMisskeyManualToken = !this.showMisskeyManualToken;
  };

  /** Misskey トークン表示を切り替える。 */
  toggleMisskeyTokenVisibility = (): void => {
    this.showMisskeyToken = !this.showMisskeyToken;
  };

  /** Gemini APIキーの有効性をトークン消費なしで疎通テストする。 */
  verifyGeminiKey = async (): Promise<void> => {
    const key = this.draft.geminiApiKey.trim();
    if (!key) {
      this.geminiCheck = {
        loading: false,
        message: "先に Gemini APIキーを入力してください。",
        isError: true,
      };
      return;
    }

    this.geminiCheck = { loading: true };
    try {
      const info = await geminiFilterService.verifyApiKey(key);
      this.geminiCheck = {
        loading: false,
        message: `接続OK: ${info.displayName || info.model} の利用を確認しました。`,
        isError: false,
      };
    } catch (error: unknown) {
      this.geminiCheck = {
        loading: false,
        message:
          error instanceof Error
            ? `接続エラー: ${error.message}`
            : "Gemini APIキーの接続確認に失敗しました。",
        isError: true,
      };
    }
  };

  /**
   * 現在のドラフトを保存した上で Misskey MiAuth 認可ページへ遷移する。
   */
  startMisskeyMiAuth = (): void => {
    const target = this.misskeyTarget;
    if (!target) {
      return;
    }

    try {
      const origin = misskeyTargetService.normalizeOrigin(
        target.endpoint ?? "",
      );
      const sessionId = createSessionUuid();
      const callbackUrl = new URL("/", window.location.origin);
      callbackUrl.searchParams.set("miauth", "1");

      const pending: PendingMiAuthSession = {
        sessionId,
        targetId: target.id,
        endpoint: origin,
        returnTo: "onboarding",
      };

      // リダイレクト前に途中入力を保持しておく
      this.persistDraftWithoutCompleting();
      sessionStorage.setItem(PENDING_MIAUTH_KEY, JSON.stringify(pending));

      window.location.href = misskeyTargetService.buildMiAuthUrl(
        origin,
        sessionId,
        callbackUrl.toString(),
      );
    } catch (error: unknown) {
      this.misskeyCheck = {
        loading: false,
        message:
          error instanceof Error
            ? error.message
            : "Misskey インスタンスURLを確認してください。",
        isError: true,
      };
    }
  };

  /**
   * Misskey の `/api/meta` と任意トークンの接続確認を実行し、上限文字数を反映する。
   */
  verifyMisskeyConnection = async (): Promise<void> => {
    const target = this.misskeyTarget;
    if (!target) {
      return;
    }

    this.misskeyCheck = { loading: true };
    try {
      const result = await misskeyTargetService.verifyConnection(
        target.endpoint ?? "",
        target.token,
      );

      this.draft.targets = this.draft.targets.map((item) => {
        if (item.id !== target.id) {
          return item;
        }
        return {
          ...item,
          name:
            item.name.trim() === "" || item.name === "Misskey"
              ? result.meta.name
              : item.name,
          maxTextLength: result.meta.maxNoteTextLength,
          accountHandle: result.username ?? item.accountHandle,
        };
      });

      this.misskeyCheck = {
        loading: false,
        message: result.message,
        isError: result.tokenStatus === "invalid",
      };
    } catch (error: unknown) {
      this.misskeyCheck = {
        loading: false,
        message:
          error instanceof Error
            ? error.message
            : "Misskey の接続確認に失敗しました。",
        isError: true,
      };
    }
  };

  /** Misskey を今回は使わない（OFFにして次へ進む）。 */
  skipMisskeyStep = (): void => {
    const target = this.misskeyTarget;
    if (target && !target.token?.trim()) {
      target.enabled = false;
    }
    this.step = 3;
  };

  /** X ターゲットの連携方式を切り替える。 */
  selectXMode = (mode: XAuthMode): void => {
    const target = this.xTarget;
    if (!target) {
      return;
    }
    target.xMode = mode;
    if (mode === "intent") {
      target.enabled = true;
    }
  };

  /**
   * 現在のドラフトを保存した上で Cloudflare Workers の X OAuth 2.0 PKCE 認可へ遷移する。
   */
  startXOAuth = (): void => {
    const target = this.xTarget;
    if (!target) {
      return;
    }
    target.xMode = "oauth";
    this.persistDraftWithoutCompleting();
    window.location.href = xTargetService.buildOAuthStartUrl(
      target.id,
      "onboarding",
    );
  };

  /** X OAuth セッションからログアウトし状態を更新する。 */
  logoutXOAuth = async (): Promise<void> => {
    await xTargetService.logoutOAuth();
    this.xOAuthSession = await this.onRefreshXOAuth();
    if (this.xTarget) {
      this.xTarget.accountHandle = "";
    }
  };

  /** セットアップ内容を保存して通常の投稿画面へ移行する。 */
  finishSetup = (): void => {
    const snapshot = structuredClone($state.snapshot(this.draft));
    snapshot.setupCompleted = true;
    const sanitized = settingsService.sanitizeSettings(snapshot);
    this.onComplete(sanitized);
  };

  /** 細かな設定をスキップし、とりあえずアプリを使い始める。 */
  skipAllAndStart = (): void => {
    const snapshot = structuredClone($state.snapshot(this.draft));
    snapshot.setupCompleted = true;
    const sanitized = settingsService.sanitizeSettings(snapshot);
    this.onComplete(sanitized);
  };

  private persistDraftWithoutCompleting(): void {
    const snapshot = structuredClone($state.snapshot(this.draft));
    const sanitized = settingsService.sanitizeSettings(snapshot);
    this.onPersistDraft(sanitized);
  }
}
