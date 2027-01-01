/** 初回セットアップウィザード（5ステップ・AIなし）のステップ進行・接続テスト・OAuth/MiAuth 遷移を管理する状態クラス */
import type { OnboardingStepId } from "../core/appVmTypes.ts";
import { DEFAULT_MEDIA_FILENAME_TEMPLATE } from "../core/mediaExifDate.ts";
import { IMAGE_FORMAT_OPTIONS } from "../core/mediaTypes.ts";
import {
  createAuthSessionId,
  PENDING_MASTODON_OAUTH_KEY,
  PENDING_MIAUTH_KEY,
  savePendingAuthSession,
} from "../core/pendingAuthSession.ts";
import type {
  PendingMastodonOAuthSession,
  PendingMiAuthSession,
} from "../core/pendingAuthSession.ts";
import {
  createDefaultSettings,
  createMastodonTarget,
  createMisskeyTarget,
  createXTarget,
  resolveMastodonVisibility,
  resolveMisskeyVisibility,
  sanitizeSettings,
} from "../core/storageSettings.ts";
import { mastodonTargetService } from "../core/targetMastodon.ts";
import { misskeyTargetService } from "../core/targetMisskey.ts";
import type {
  AppSettings,
  CachedNgWordList,
  ImageConvertFormat,
  ImageConvertQualityMode,
  ImageFileNameMode,
  MastodonVisibility,
  PostTarget,
} from "../core/types.ts";
import { NgWordConfigController } from "./featureConfigState.svelte.ts";

/** 接続テスト・検証処理の表示状態 */
export interface CheckStatus {
  /** 通信中かどうか */
  loading: boolean;
  /** 結果メッセージ */
  message?: string;
  /** エラー表示にするか */
  isError?: boolean;
}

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
 * 初回セットアップウィザードのステップ一覧定義（全5ステップ）。
 *
 * 1. 共有 NG ワード辞書 → 2. Misskey → 3. Mastodon → 4. X → 5. 画像変換・ファイル名 ＆ 完了
 */
const ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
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
    shortLabel: "画像・完了",
    label: "画像変換・ファイル名 ＆ 完了",
    skippable: false,
  },
];

function formatOnboardingTargetCredentialSuffix(target: PostTarget): string {
  if (target.accountHandle) {
    return ` (@${target.accountHandle})`;
  }
  return target.token?.trim() ? "（トークン設定済み）" : "（トークン未設定）";
}

/**
 * 初回セットアップ画面 (`Onboarding.svelte`) のステップ進行・遷移方向制御、 各 SNS の接続テスト、MiAuth /
 * Mastodon OAuth 2.0 PKCE 遷移、および完了保存を管理する状態クラス。
 */
export class OnboardingState {
  /** 現在表示中のステップ識別子 */
  step = $state<OnboardingStepId>("ngwords");

  /** ステップ遷移のスライド方向（`1`: 進む / `-1`: 戻る） */
  transitionDirection = $state<1 | -1>(1);

  /** セットアップ中の設定ドラフト */
  draft = $state<AppSettings>(createDefaultSettings());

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

  /** Misskey の接続確認状態 */
  misskeyCheck = $state<CheckStatus>({ loading: false });

  /** Mastodon の接続確認状態 */
  mastodonCheck = $state<CheckStatus>({ loading: false });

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
    this.canGoNext
      ? (ONBOARDING_STEPS[this.currentStepIndex + 1] ?? null)
      : null,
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

  /** 完了サマリー用の画像変換・ファイル名設定表示文字列 */
  readonly imageConvertSummaryLabel = $derived.by<string>(() => {
    const ic = this.draft.imageConvert;
    const meta = IMAGE_FORMAT_OPTIONS.find((opt) => opt.format === ic.format);
    const nameNote =
      ic.fileNameMode === "template"
        ? ` / ファイル名: ${ic.fileNameTemplate || DEFAULT_MEDIA_FILENAME_TEMPLATE}`
        : " / ファイル名: 元の名前を維持";

    if (ic.format === "webp" || ic.format === "avif") {
      if (
        ic.qualityMode === "auto" &&
        !(ic.format === "webp" && ic.webpLossless)
      ) {
        const sizeNote =
          ic.maxFileSizeKb > 0 ? ` / 上限 ${ic.maxFileSizeKb}KB` : "";
        return `${meta?.label ?? ic.format.toUpperCase()}（自動探索: 目標SSIM ${ic.targetSsim.toFixed(2)}${sizeNote}）${nameNote}`;
      }
    }
    if (ic.format === "webp") {
      const detail = ic.webpLossless ? "ロスレス" : `品質 ${ic.webpQuality}`;
      return `${meta?.label ?? "WebP"}（${detail}）${nameNote}`;
    }
    if (ic.format === "avif") {
      return `${meta?.label ?? "AVIF"}（品質 ${ic.avifQuality} / 速度 ${ic.avifSpeed}）${nameNote}`;
    }
    return `${meta?.label ?? "無変換（原本のまま）"}${nameNote}`;
  });

  /** 完了サマリー用の有効ターゲット名一覧 */
  readonly enabledTargetSummaries = $derived.by<string[]>(() =>
    this.draft.targets
      .filter((target) => target.enabled)
      .map((target) => {
        if (target.type === "misskey" || target.type === "mastodon") {
          return `${target.name}${formatOnboardingTargetCredentialSuffix(target)}`;
        }
        return `${target.name}（共有メニュー・投稿画面）`;
      }),
  );

  private readonly onPersistDraft: (draft: AppSettings) => void;
  private readonly onComplete: (finalSettings: AppSettings) => void;

  constructor(options: {
    onPersistDraft: (draft: AppSettings) => void;
    onComplete: (finalSettings: AppSettings) => void;
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
  }) {
    this.onPersistDraft = options.onPersistDraft;
    this.onComplete = options.onComplete;
    this.ngConfig = new NgWordConfigController({
      onCachesUpdated: options.onNgWordCachesUpdated,
    });
  }

  /**
   * 現在の設定からセットアップ画面を初期化する。
   *
   * @param source 現在のアプリ設定
   * @param initialStep 初期表示するステップ識別子
   */
  loadFrom(
    source: AppSettings,
    initialStep: OnboardingStepId = "ngwords",
  ): void {
    const cloned = structuredClone($state.snapshot(source));

    if (!cloned.targets.some((target) => target.type === "misskey")) {
      cloned.targets.unshift(createMisskeyTarget({ id: "misskey-default" }));
    }
    if (!cloned.targets.some((target) => target.type === "mastodon")) {
      const misskeyIndex = cloned.targets.findIndex(
        (target) => target.type === "misskey",
      );
      cloned.targets.splice(
        misskeyIndex + 1,
        0,
        createMastodonTarget({ id: "mastodon-default" }),
      );
    }
    if (!cloned.targets.some((target) => target.type === "x")) {
      cloned.targets.push(createXTarget({ id: "x-default" }));
    }

    cloned.targets = cloned.targets.map((target) => ({
      ...target,
      group: target.group ?? "",
      endpoint: target.endpoint ?? "",
      token: target.token ?? "",
      accountHandle: target.accountHandle ?? "",
      misskeyVisibility:
        target.type === "misskey"
          ? resolveMisskeyVisibility(target)
          : undefined,
      misskeyLocalOnly:
        target.type === "misskey"
          ? Boolean(target.misskeyLocalOnly)
          : undefined,
      misskeyFolderId:
        target.type === "misskey" ? (target.misskeyFolderId ?? "") : undefined,
      misskeyFolderName:
        target.type === "misskey"
          ? (target.misskeyFolderName ?? "")
          : undefined,
      mastodonVisibility:
        target.type === "mastodon"
          ? resolveMastodonVisibility(target)
          : undefined,
    }));

    this.draft = cloned;
    this.step = ONBOARDING_STEPS.some((s) => s.id === initialStep)
      ? initialStep
      : "ngwords";
    this.transitionDirection = 1;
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
  }

  /** 送信前の画像変換フォーマットを切り替える */
  selectImageConvertFormat = (format: ImageConvertFormat): void => {
    this.draft.imageConvert.format = format;
  };

  /** 画像変換時の品質決定方式（手動 / SSIM 自動探索）を切り替える */
  selectImageQualityMode = (mode: ImageConvertQualityMode): void => {
    this.draft.imageConvert.qualityMode = mode;
    if (mode === "auto") {
      this.draft.imageConvert.webpLossless = false;
    }
  };

  /** 送信時のファイル名生成モードを切り替える */
  selectImageFileNameMode = (mode: ImageFileNameMode): void => {
    this.draft.imageConvert.fileNameMode = mode;
  };

  /** 指定ステップへ移動し、移動方向を記録する */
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

  /** 次のステップへ進む */
  nextStep = (): void => {
    const next = ONBOARDING_STEPS[this.currentStepIndex + 1];
    if (!this.canGoNext || !next) {
      return;
    }
    this.transitionDirection = 1;
    this.step = next.id;
  };

  /** 前のステップへ戻る */
  prevStep = (): void => {
    const prev = ONBOARDING_STEPS[this.currentStepIndex - 1];
    if (!this.canGoPrev || !prev) {
      return;
    }
    this.transitionDirection = -1;
    this.step = prev.id;
  };

  /** Misskey 手動トークン入力欄の開閉を切り替える */
  toggleMisskeyManualToken = (): void => {
    this.showMisskeyManualToken = !this.showMisskeyManualToken;
  };

  /** Misskey トークン表示を切り替える */
  toggleMisskeyTokenVisibility = (): void => {
    this.showMisskeyToken = !this.showMisskeyToken;
  };

  /** Mastodon 手動トークン入力欄の開閉を切り替える */
  toggleMastodonManualToken = (): void => {
    this.showMastodonManualToken = !this.showMastodonManualToken;
  };

  /** Mastodon トークン表示を切り替える */
  toggleMastodonTokenVisibility = (): void => {
    this.showMastodonToken = !this.showMastodonToken;
  };

  /** Mastodon の公開範囲を切り替える */
  setMastodonVisibility = (visibility: MastodonVisibility): void => {
    const target = this.mastodonTarget;
    if (!target) {
      return;
    }
    target.mastodonVisibility = visibility;
  };

  /** 現在のドラフトを保存した上で Misskey MiAuth 認可ページへ遷移する */
  startMisskeyMiAuth = (): void => {
    const target = this.misskeyTarget;
    if (!target) {
      return;
    }

    try {
      const origin = misskeyTargetService.normalizeOrigin(
        target.endpoint ?? "",
      );
      const sessionId = createAuthSessionId();
      const callbackUrl = new URL("/", window.location.origin);
      callbackUrl.searchParams.set("miauth", "1");

      const pending: PendingMiAuthSession = {
        sessionId,
        targetId: target.id,
        endpoint: origin,
        returnTo: "onboarding",
      };

      this.persistDraftWithoutCompleting();
      savePendingAuthSession(PENDING_MIAUTH_KEY, pending, "MiAuth");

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

  /** Misskey の `/api/meta` と任意トークンの接続確認を実行し、上限文字数を反映する */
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
              ? result.info.name
              : item.name,
          maxTextLength: result.info.maxNoteTextLength,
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

  /** Misskey ステップを個別スキップする（未連携なら OFF にして次へ進む） */
  skipMisskeyStep = (): void => {
    const target = this.misskeyTarget;
    if (target && !target.token?.trim()) {
      target.enabled = false;
    }
    this.nextStep();
  };

  /** 動的アプリ登録 (`POST /api/v1/apps`) を行い、Mastodon OAuth 2.0 PKCE 認可ページへ遷移する */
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
      const state = createAuthSessionId();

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
      savePendingAuthSession(
        PENDING_MASTODON_OAUTH_KEY,
        pending,
        "Mastodon OAuth",
      );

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

  /** Mastodon のインスタンス情報取得と任意トークンの接続確認を実行し、上限文字数・添付枚数を反映する */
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
              ? result.info.title
              : item.name,
          maxTextLength: result.info.maxTextLength,
          maxFiles: Math.min(result.info.maxFiles, 20),
          mastodonSupportedMimeTypes: result.info.supportedMimeTypes,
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

  /** Mastodon ステップを個別スキップする（未連携なら OFF にして次へ進む） */
  skipMastodonStep = (): void => {
    const target = this.mastodonTarget;
    if (target && !target.token?.trim()) {
      target.enabled = false;
    }
    this.nextStep();
  };

  /** X ステップを個別スキップする（OFF にして完了サマリーへ進む） */
  skipXStep = (): void => {
    const target = this.xTarget;
    if (target) {
      target.enabled = false;
    }
    this.nextStep();
  };

  /** セットアップ内容を保存して通常の投稿画面へ移行する */
  finishSetup = (): void => {
    const snapshot = structuredClone($state.snapshot(this.draft));
    snapshot.setupCompleted = true;
    const sanitized = sanitizeSettings(snapshot);
    this.onComplete(sanitized);
  };

  /** 細かな設定をスキップし、とりあえずアプリを使い始める */
  skipAllAndStart = (): void => {
    const snapshot = structuredClone($state.snapshot(this.draft));
    snapshot.setupCompleted = true;
    const sanitized = sanitizeSettings(snapshot);
    this.onComplete(sanitized);
  };

  private persistDraftWithoutCompleting(): void {
    const snapshot = structuredClone($state.snapshot(this.draft));
    const sanitized = sanitizeSettings(snapshot);
    this.onPersistDraft(sanitized);
  }
}
