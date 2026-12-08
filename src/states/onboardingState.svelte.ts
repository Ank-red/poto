import { geminiFilterService } from "../core/ai/geminiFilter";
import { IMAGE_FORMAT_OPTIONS } from "../core/media/types";
import { settingsService } from "../core/storage/settingsService";
import { mastodonTargetService } from "../core/targets/mastodon";
import { misskeyTargetService } from "../core/targets/misskey";
import { xTargetService } from "../core/targets/x";
import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  AppSettings,
  CachedNgWordList,
  ImageConvertFormat,
  ImageConvertQualityMode,
  MastodonVisibility,
  PostTarget,
  XAuthMode,
  XOAuthSessionStatus,
} from "../core/types";
import {
  AiConfigController,
  NgWordConfigController,
} from "./featureConfigState.svelte.ts";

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

/** sessionStorage に一時保存する Mastodon OAuth 2.0 PKCE 待機情報 */
export interface PendingMastodonOAuthSession {
  /** CSRF 防止用 state 文字列 */
  state: string;
  /** PKCE code_verifier */
  codeVerifier: string;
  /** 動的登録された OAuth client_id */
  clientId: string;
  /** 動的登録された OAuth client_secret（返却時のみ） */
  clientSecret?: string;
  /** 連携先のターゲットID */
  targetId: string;
  /** 正規化済み Mastodon オリジンURL */
  endpoint: string;
  /** 認可登録時に使用した redirect_uri */
  redirectUri: string;
  /** 復帰先画面 */
  returnTo: "onboarding" | "settings" | "compose";
}

/** sessionStorage で共有する MiAuth 一時保存キー */
export const PENDING_MIAUTH_KEY = "poto:miauth:pending";

/** sessionStorage で共有する Mastodon OAuth 一時保存キー */
export const PENDING_MASTODON_OAUTH_KEY = "poto:mastodon:oauth:pending";

/** 初回セットアップの各ステップ識別子（全6ステップ） */
export type OnboardingStepId =
  "ai" | "ngwords" | "misskey" | "mastodon" | "x" | "media";

/** ウィザードステップ定義メタ情報 */
export interface OnboardingStepDef {
  /** ステップ識別子 */
  id: OnboardingStepId;
  /** ナビゲーション表示用の短縮ラベル */
  shortLabel: string;
  /** ステップ見出し用ラベル */
  label: string;
  /** 個別スキップが可能か */
  skippable: boolean;
}

/**
 * 初回セットアップウィザードのステップ一覧定義。
 * 1. AI フィルタ選択 → 2. 共有 NG ワード辞書 → 3. Misskey → 4. Mastodon → 5. X → 6. 画像変換 ＆ 完了サマリー
 */
export const ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
  {
    id: "ai",
    shortLabel: "AIフィルタ",
    label: "AI文面フィルタ選択",
    skippable: true,
  },
  {
    id: "ngwords",
    shortLabel: "NGワード",
    label: "共有NGワード辞書",
    skippable: true,
  },
  {
    id: "misskey",
    shortLabel: "Misskey",
    label: "Misskey連携",
    skippable: true,
  },
  {
    id: "mastodon",
    shortLabel: "Mastodon",
    label: "Mastodon連携",
    skippable: true,
  },
  { id: "x", shortLabel: "X", label: "X連携", skippable: true },
  {
    id: "media",
    shortLabel: "画像変換・完了",
    label: "画像変換オプション ＆ 完了",
    skippable: false,
  },
];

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
 * 初回セットアップ画面 (`OnboardingView.svelte`) のステップ進行・遷移方向制御、
 * 各項目の接続テスト、MiAuth / Mastodon OAuth 2.0 PKCE / X OAuth 遷移、および完了保存を管理する状態クラス。
 */
export class OnboardingState {
  /** 現在表示中のステップ識別子 */
  step = $state<OnboardingStepId>("ai");

  /** ステップ遷移のスライド方向（`1`: 進む / `-1`: 戻る） */
  transitionDirection = $state<1 | -1>(1);

  /** セットアップ中の設定ドラフト */
  draft = $state<AppSettings>(settingsService.createDefaultSettings());

  /** Gemini APIキー平文表示フラグ */
  showGeminiKey = $state<boolean>(false);

  /** Misskey 手動トークン欄を展開するか */
  showMisskeyManualToken = $state<boolean>(false);

  /** Misskey トークン平文表示フラグ */
  showMisskeyToken = $state<boolean>(false);

  /** Mastodon 手動トークン欄を展開するか */
  showMastodonManualToken = $state<boolean>(false);

  /** Mastodon トークン平文表示フラグ */
  showMastodonToken = $state<boolean>(false);

  /** Mastodon OAuth 開始処理中フラグ */
  mastodonOAuthLoading = $state<boolean>(false);

  /** Gemini APIキーの接続確認状態 */
  geminiCheck = $state<CheckStatus>({ loading: false });

  /** Misskey の接続確認状態 */
  misskeyCheck = $state<CheckStatus>({ loading: false });

  /** Mastodon の接続確認状態 */
  mastodonCheck = $state<CheckStatus>({ loading: false });

  /** Cloudflare Workers 側の X OAuth セッション状態 */
  xOAuthSession = $state<XOAuthSessionStatus>({
    configured: false,
    connected: false,
  });

  /** AI プロバイダ可用性診断・モデルダウンロード制御 */
  readonly aiConfig = new AiConfigController();

  /** 共有 NG ワード辞書キャッシュ・購読管理制御 */
  readonly ngConfig: NgWordConfigController;

  /** 定義済みステップ一覧 */
  readonly steps = ONBOARDING_STEPS;

  /** 現在ステップの 0 始まりインデックス */
  readonly currentStepIndex = $derived.by<number>(() => {
    const idx = ONBOARDING_STEPS.findIndex((item) => item.id === this.step);
    return idx >= 0 ? idx : 0;
  });

  /** 全ステップ総数 */
  readonly totalSteps = ONBOARDING_STEPS.length;

  /** 現在のステップ番号表示（例: `STEP 2 / 5`） */
  readonly stepBadgeLabel = $derived(
    `STEP ${this.currentStepIndex + 1} / ${this.totalSteps}`,
  );

  /** 前のステップへ戻れるか */
  readonly canGoPrev = $derived(this.currentStepIndex > 0);

  /** 次のステップへ進めるか */
  readonly canGoNext = $derived(this.currentStepIndex < this.totalSteps - 1);

  /** 次のステップ定義（最終ステップ時は null） */
  readonly nextStepDef = $derived<OnboardingStepDef | null>(
    this.canGoNext ? ONBOARDING_STEPS[this.currentStepIndex + 1] : null,
  );

  /** 編集対象の Misskey ターゲット（無ければ null） */
  readonly misskeyTarget = $derived.by<PostTarget | null>(
    () =>
      this.draft.targets.find((target) => target.type === "misskey") ?? null,
  );

  /** 編集対象の Mastodon ターゲット（無ければ null） */
  readonly mastodonTarget = $derived.by<PostTarget | null>(
    () =>
      this.draft.targets.find((target) => target.type === "mastodon") ?? null,
  );

  /** 編集対象の X ターゲット（無ければ null） */
  readonly xTarget = $derived.by<PostTarget | null>(
    () => this.draft.targets.find((target) => target.type === "x") ?? null,
  );

  /** 現在選択中の X 連携モード */
  readonly currentXMode = $derived.by<XAuthMode>(() =>
    this.xTarget ? settingsService.resolveXMode(this.xTarget) : "intent",
  );

  /** 完了サマリー用の AI フィルタ表示文字列 */
  readonly aiSummaryLabel = $derived.by<string>(() => {
    if (!this.draft.enableAiFilter || this.draft.aiProvider === "none") {
      return "OFF（AIフィルタなしで投稿）";
    }
    if (this.draft.aiProvider === "browser-builtin") {
      const status = this.aiConfig.availabilities["browser-builtin"].status;
      return status === "available"
        ? "ブラウザ組み込み AI（利用可能）"
        : "ブラウザ組み込み AI（モデル要ダウンロード）";
    }
    if (this.draft.aiProvider === "local-gemma") {
      const status = this.aiConfig.availabilities["local-gemma"].status;
      return status === "available"
        ? "ローカル LLM: Gemma 4 E2B（準備済み）"
        : "ローカル LLM: Gemma 4 E2B（要ダウンロード）";
    }
    return this.draft.geminiApiKey.trim()
      ? "Gemini API（APIキー入力済み）"
      : "Gemini API（APIキー未入力・後から設定可能）";
  });

  /** 完了サマリー用の NG ワード辞書表示文字列 */
  readonly ngWordSummaryLabel = $derived.by<string>(() => {
    if (!this.draft.ngWords.enabled) {
      return "OFF";
    }
    const enabledSubs = this.draft.ngWords.subscriptions.filter(
      (s) => s.enabled,
    ).length;
    const customCount = this.draft.ngWords.customWords.length;
    return `ON（公開辞書 ${enabledSubs} 件・カスタム ${customCount} 語）`;
  });

  /** 完了サマリー用の画像変換設定表示文字列 */
  readonly imageConvertSummaryLabel = $derived.by<string>(() => {
    const ic = this.draft.imageConvert;
    const meta = IMAGE_FORMAT_OPTIONS.find((opt) => opt.format === ic.format);
    if (ic.format === "webp" || ic.format === "avif") {
      if (
        ic.qualityMode === "auto" &&
        !(ic.format === "webp" && ic.webpLossless)
      ) {
        const sizeNote =
          ic.maxFileSizeKb > 0 ? ` / 上限 ${ic.maxFileSizeKb}KB` : "";
        return `${meta?.label ?? ic.format.toUpperCase()}（自動探索: 目標SSIM ${ic.targetSsim.toFixed(2)}${sizeNote}）`;
      }
    }
    if (ic.format === "webp") {
      const detail = ic.webpLossless ? "ロスレス" : `品質 ${ic.webpQuality}`;
      return `${meta?.label ?? "WebP"}（${detail}）`;
    }
    if (ic.format === "avif") {
      return `${meta?.label ?? "AVIF"}（品質 ${ic.avifQuality} / 速度 ${ic.avifSpeed}）`;
    }
    return meta?.label ?? "無変換（原本のまま）";
  });

  /** 完了サマリー用の有効ターゲット名一覧 */
  readonly enabledTargetSummaries = $derived.by<string[]>(() =>
    this.draft.targets
      .filter((target) => target.enabled)
      .map((target) => {
        if (target.type === "misskey" || target.type === "mastodon") {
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
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
  }) {
    this.onPersistDraft = options.onPersistDraft;
    this.onComplete = options.onComplete;
    this.onRefreshXOAuth = options.onRefreshXOAuth;
    this.ngConfig = new NgWordConfigController({
      onCachesUpdated: options.onNgWordCachesUpdated,
    });
  }

  /** ウィザード破棄時に進行中のモデルダウンロード等を中断する */
  destroy = (): void => {
    this.aiConfig.dispose();
  };

  /**
   * 現在の設定と X OAuth セッション状態からセットアップ画面を初期化する。
   * @param source 現在のアプリ設定
   * @param xSession 現在の X OAuth 状態
   * @param initialStep 初期表示するステップ識別子
   */
  loadFrom(
    source: AppSettings,
    xSession: XOAuthSessionStatus,
    initialStep: OnboardingStepId = "ai",
  ): void {
    const cloned = structuredClone($state.snapshot(source));

    if (!cloned.targets.some((target) => target.type === "misskey")) {
      cloned.targets.unshift(
        settingsService.createMisskeyTarget({ id: "misskey-default" }),
      );
    }
    if (!cloned.targets.some((target) => target.type === "mastodon")) {
      const misskeyIndex = cloned.targets.findIndex(
        (target) => target.type === "misskey",
      );
      cloned.targets.splice(
        misskeyIndex + 1,
        0,
        settingsService.createMastodonTarget({ id: "mastodon-default" }),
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
      mastodonVisibility:
        target.type === "mastodon"
          ? settingsService.resolveMastodonVisibility(target)
          : undefined,
    }));

    this.draft = cloned;
    this.xOAuthSession = { ...xSession };
    this.step = initialStep;
    this.transitionDirection = 1;
    this.geminiCheck = { loading: false };
    this.misskeyCheck = { loading: false };
    this.mastodonCheck = { loading: false };
    this.mastodonOAuthLoading = false;
    this.showMisskeyManualToken = Boolean(
      this.misskeyTarget?.token?.trim() && !this.misskeyTarget?.accountHandle,
    );
    this.showMastodonManualToken = Boolean(
      this.mastodonTarget?.token?.trim() && !this.mastodonTarget?.accountHandle,
    );

    void this.ngConfig.loadCaches();
    void this.aiConfig.refreshAvailability().then((availabilities) => {
      // 初回未設定時のみ、ブラウザ組み込み AI が利用可能ならデフォルト推奨として優先選択する
      if (
        !source.setupCompleted &&
        !this.draft.geminiApiKey.trim() &&
        this.draft.aiProvider === "gemini"
      ) {
        const recommended =
          availabilities["browser-builtin"].status === "available" ||
          availabilities["browser-builtin"].status === "downloadable"
            ? "browser-builtin"
            : "gemini";
        if (recommended === "browser-builtin") {
          this.draft.aiProvider = "browser-builtin";
          this.draft.enableAiFilter = true;
        }
      }
    });
  }

  /** AI プロバイダを選択し、`enableAiFilter` との整合を維持する。 */
  selectAiProvider = (provider: AiProviderId): void => {
    this.draft.aiProvider = provider;
    this.draft.enableAiFilter = provider !== "none";
  };

  /** AI 判定厳格度プリセットを切り替える。 */
  setAiStrictness = (strictness: AiFilterStrictness): void => {
    this.draft.aiFilterStrictness = strictness;
  };

  /** Gemini 推論レベルを切り替える。 */
  setAiThinkingLevel = (level: AiThinkingLevel): void => {
    this.draft.aiThinkingLevel = level;
  };

  /** 送信前の画像変換フォーマットを切り替える。 */
  selectImageConvertFormat = (format: ImageConvertFormat): void => {
    this.draft.imageConvert.format = format;
  };

  /** 画像変換時の品質決定方式（手動 / SSIM 自動探索）を切り替える。 */
  selectImageQualityMode = (mode: ImageConvertQualityMode): void => {
    this.draft.imageConvert.qualityMode = mode;
    if (mode === "auto") {
      this.draft.imageConvert.webpLossless = false;
    }
  };

  /**
   * 初期化後に非同期解決された X OAuth セッション状態をドラフトを壊さず同期する。
   * @param xSession 最新の X OAuth セッション状態
   */
  syncXOAuthSession(xSession: XOAuthSessionStatus): void {
    this.xOAuthSession = { ...xSession };
  }

  /** 指定ステップへ移動し、移動方向を記録する。 */
  goToStep = (nextStep: OnboardingStepId): void => {
    if (nextStep === this.step) {
      return;
    }
    const currentIndex = this.currentStepIndex;
    const nextIndex = ONBOARDING_STEPS.findIndex(
      (item) => item.id === nextStep,
    );
    if (nextIndex === -1) {
      return;
    }
    this.transitionDirection = nextIndex >= currentIndex ? 1 : -1;
    this.step = nextStep;
  };

  /** 次のステップへ進む。 */
  nextStep = (): void => {
    if (!this.canGoNext) {
      return;
    }
    this.transitionDirection = 1;
    this.step = ONBOARDING_STEPS[this.currentStepIndex + 1].id;
  };

  /** 前のステップへ戻る。 */
  prevStep = (): void => {
    if (!this.canGoPrev) {
      return;
    }
    this.transitionDirection = -1;
    this.step = ONBOARDING_STEPS[this.currentStepIndex - 1].id;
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

  /** Mastodon 手動トークン入力欄の開閉を切り替える。 */
  toggleMastodonManualToken = (): void => {
    this.showMastodonManualToken = !this.showMastodonManualToken;
  };

  /** Mastodon トークン表示を切り替える。 */
  toggleMastodonTokenVisibility = (): void => {
    this.showMastodonToken = !this.showMastodonToken;
  };

  /** Mastodon の公開範囲を切り替える。 */
  setMastodonVisibility = (visibility: MastodonVisibility): void => {
    const target = this.mastodonTarget;
    if (!target) {
      return;
    }
    target.mastodonVisibility = visibility;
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
      try {
        sessionStorage.setItem(PENDING_MIAUTH_KEY, JSON.stringify(pending));
      } catch {
        throw new Error(
          "ブラウザのセッションストレージに書き込めないため MiAuth を開始できません。",
        );
      }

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

  /** Misskey ステップを個別スキップする（未連携なら OFF にして次へ進む）。 */
  skipMisskeyStep = (): void => {
    const target = this.misskeyTarget;
    if (target && !target.token?.trim()) {
      target.enabled = false;
    }
    this.nextStep();
  };

  /**
   * 動的アプリ登録 (`POST /api/v1/apps`) を行い、Mastodon OAuth 2.0 PKCE 認可ページへ遷移する。
   */
  startMastodonOAuth = async (): Promise<void> => {
    const target = this.mastodonTarget;
    if (!target || this.mastodonOAuthLoading) {
      return;
    }

    this.mastodonOAuthLoading = true;
    this.mastodonCheck = { loading: true };

    try {
      const origin = mastodonTargetService.normalizeOrigin(
        target.endpoint ?? "",
      );
      const callbackUrl = new URL("/", window.location.origin);
      callbackUrl.searchParams.set("mastodon_oauth", "1");
      const redirectUri = callbackUrl.toString();

      const appReg = await mastodonTargetService.registerApp(
        origin,
        redirectUri,
      );
      const { codeVerifier, codeChallenge } =
        await mastodonTargetService.createPkcePair();
      const state = createSessionUuid();

      const pending: PendingMastodonOAuthSession = {
        state,
        codeVerifier,
        clientId: appReg.clientId,
        clientSecret: appReg.clientSecret,
        targetId: target.id,
        endpoint: origin,
        redirectUri,
        returnTo: "onboarding",
      };

      target.enabled = true;
      this.persistDraftWithoutCompleting();
      try {
        sessionStorage.setItem(
          PENDING_MASTODON_OAUTH_KEY,
          JSON.stringify(pending),
        );
      } catch {
        throw new Error(
          "ブラウザのセッションストレージに書き込めないため Mastodon OAuth を開始できません。",
        );
      }

      window.location.href = mastodonTargetService.buildAuthorizeUrl(origin, {
        clientId: appReg.clientId,
        redirectUri,
        state,
        codeChallenge,
      });
    } catch (error: unknown) {
      this.mastodonCheck = {
        loading: false,
        message:
          error instanceof Error
            ? error.message
            : "Mastodon OAuth 連携の開始に失敗しました。",
        isError: true,
      };
    } finally {
      this.mastodonOAuthLoading = false;
    }
  };

  /**
   * Mastodon のインスタンス情報取得と任意トークンの接続確認を実行し、上限文字数・添付枚数を反映する。
   */
  verifyMastodonConnection = async (): Promise<void> => {
    const target = this.mastodonTarget;
    if (!target) {
      return;
    }

    this.mastodonCheck = { loading: true };
    try {
      const result = await mastodonTargetService.verifyConnection(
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
            item.name.trim() === "" || item.name === "Mastodon"
              ? result.instance.title
              : item.name,
          maxTextLength: result.instance.maxTextLength,
          maxFiles: Math.min(result.instance.maxFiles, 20),
          mastodonSupportedMimeTypes: result.instance.supportedMimeTypes,
          accountHandle: result.username ?? item.accountHandle,
        };
      });

      this.mastodonCheck = {
        loading: false,
        message: result.message,
        isError: result.tokenStatus === "invalid",
      };
    } catch (error: unknown) {
      this.mastodonCheck = {
        loading: false,
        message:
          error instanceof Error
            ? error.message
            : "Mastodon の接続確認に失敗しました。",
        isError: true,
      };
    }
  };

  /** Mastodon ステップを個別スキップする（未連携なら OFF にして次へ進む）。 */
  skipMastodonStep = (): void => {
    const target = this.mastodonTarget;
    if (target && !target.token?.trim()) {
      target.enabled = false;
    }
    this.nextStep();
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

  /** X ステップを個別スキップする（OFF にして完了サマリーへ進む）。 */
  skipXStep = (): void => {
    const target = this.xTarget;
    if (target) {
      target.enabled = false;
    }
    this.nextStep();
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
