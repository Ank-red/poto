import { geminiFilterService } from "../core/ai/geminiFilter";
import { localGemmaFilterProvider } from "../core/ai/providers/localGemmaProvider";
import { settingsService } from "../core/storage/settingsService";
import {
  formatStorageBytes,
  storageService,
} from "../core/storage/storageService";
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
  MisskeyVisibility,
  PostTarget,
  StorageUsageEstimate,
  ThemePreference,
  XAuthMode,
  XOAuthSessionStatus,
} from "../core/types";
import {
  AiConfigController,
  NgWordConfigController,
} from "./featureConfigState.svelte.ts";
import {
  PENDING_MASTODON_OAUTH_KEY,
  PENDING_MIAUTH_KEY,
  type CheckStatus,
  type PendingMastodonOAuthSession,
  type PendingMiAuthSession,
} from "./onboardingState.svelte.ts";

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
 * 設定モーダル (`SettingsModal.svelte`) 内の編集ドラフト・未保存検知・トークン表示切替・
 * Gemini / Misskey / Mastodon の接続確認・MiAuth / Mastodon OAuth / X OAuth 連携を管理する Svelte 5 Runes 状態クラス。
 */
export class SettingsState {
  /** 編集中の設定ドラフト */
  draft = $state<AppSettings>(settingsService.createDefaultSettings());

  /** Gemini APIキーを平文表示するかどうか */
  showGeminiKey = $state<boolean>(false);

  /** Gemini APIキーの疎通テスト状態 */
  geminiCheck = $state<CheckStatus>({ loading: false });

  /** ターゲットIDごとのトークン平文表示フラグ */
  visibleTokens = $state<Record<string, boolean>>({});

  /** ターゲットIDごとの Misskey / Mastodon 接続確認・上限取得状態 */
  metaStatus = $state<Record<string, CheckStatus>>({});

  /** ターゲットIDごとの Mastodon OAuth 開始処理中フラグ */
  mastodonOAuthLoading = $state<Record<string, boolean>>({});

  /** Cloudflare Workers の X OAuth セッション状態 */
  xOAuthSession = $state<XOAuthSessionStatus>({
    configured: false,
    connected: false,
  });

  /** AI プロバイダ可用性診断・モデルダウンロード制御 */
  readonly aiConfig = new AiConfigController();

  /** 共有 NG ワード辞書キャッシュ・購読管理制御 */
  readonly ngConfig: NgWordConfigController;

  /** `navigator.storage.estimate()` によるストレージ使用量情報 */
  storageEstimate = $state<StorageUsageEstimate>({ supported: false });

  /** ストレージ使用量の再計測中フラグ */
  storageEstimateLoading = $state<boolean>(false);

  /** キャッシュクリア処理実行中フラグ */
  storageClearing = $state<boolean>(false);

  /** キャッシュクリア確認モード（誤押下防止のインライン確認） */
  storageClearConfirming = $state<boolean>(false);

  /** キャッシュ操作のフィードバックメッセージ */
  storageStatusMessage = $state<string>("");

  /** モーダルを開いた直後のドラフトシリアライズ表現（未保存変更判定用） */
  private initialDraftJson = $state<string>("");

  /** 未保存の変更が存在するかどうか */
  readonly isDirty = $derived.by<boolean>(() => {
    if (!this.initialDraftJson) {
      return false;
    }
    return (
      JSON.stringify($state.snapshot(this.draft)) !== this.initialDraftJson
    );
  });

  /** 登録済みターゲットが1件以上存在するか */
  readonly hasTargets = $derived(this.draft.targets.length > 0);

  /** ドラフト内で使われている重複なしのグループ名一覧（入力候補チップ・datalist用） */
  readonly existingGroups = $derived.by<string[]>(() =>
    settingsService.collectGroupNames(this.draft.targets),
  );

  /** ストレージ使用量サマリー表示文字列 */
  readonly storageUsageSummary = $derived.by<string>(() => {
    if (!this.storageEstimate.supported) {
      return "";
    }
    const usage =
      this.storageEstimate.usageBytes !== undefined
        ? formatStorageBytes(this.storageEstimate.usageBytes)
        : "計測不可";
    const quota =
      this.storageEstimate.quotaBytes !== undefined
        ? formatStorageBytes(this.storageEstimate.quotaBytes)
        : null;
    return quota ? `${usage} / ${quota}` : usage;
  });

  /** ストレージ使用率（0〜100%、取得できない場合 null） */
  readonly storageUsagePercent = $derived.by<number | null>(() => {
    const { usageBytes, quotaBytes } = this.storageEstimate;
    if (
      usageBytes === undefined ||
      quotaBytes === undefined ||
      quotaBytes <= 0
    ) {
      return null;
    }
    return Math.min(100, Math.max(0, (usageBytes / quotaBytes) * 100));
  });

  /** ストレージ種別ごとの内訳表示文字列 */
  readonly storageBreakdownSummary = $derived.by<string>(() => {
    const parts: string[] = [];
    if (this.storageEstimate.indexedDbBytes !== undefined) {
      parts.push(
        `IndexedDB: ${formatStorageBytes(this.storageEstimate.indexedDbBytes)}`,
      );
    }
    if (this.storageEstimate.cachesBytes !== undefined) {
      parts.push(
        `Cache Storage: ${formatStorageBytes(this.storageEstimate.cachesBytes)}`,
      );
    }
    return parts.join(" / ");
  });

  private readonly onSaveCallback: (nextSettings: AppSettings) => void;
  private readonly onPersistSilently: (nextSettings: AppSettings) => void;
  private readonly onCloseCallback: () => void;
  private readonly onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;

  constructor(options: {
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onClose: () => void;
    onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
  }) {
    this.onSaveCallback = options.onSave;
    this.onPersistSilently = options.onPersistSilently;
    this.onCloseCallback = options.onClose;
    this.onRefreshXOAuth = options.onRefreshXOAuth;
    this.ngConfig = new NgWordConfigController({
      onCachesUpdated: options.onNgWordCachesUpdated,
    });
  }

  /** モーダル破棄時に進行中のダウンロード等を安全に中断する */
  destroy = (): void => {
    this.aiConfig.dispose();
  };

  /**
   * モーダルを開いた際、現在の設定を `$state.snapshot()` と `structuredClone()` で
   * 安全にディープコピーして編集ドラフトへ読み込む。
   * @param source 現在のアプリ設定
   * @param xSession 現在の X OAuth セッション状態
   */
  openFrom(source: AppSettings, xSession: XOAuthSessionStatus): void {
    const cloned = structuredClone($state.snapshot(source));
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
    this.initialDraftJson = JSON.stringify(cloned);
    this.xOAuthSession = { ...xSession };
    this.geminiCheck = { loading: false };
    this.metaStatus = {};
    this.mastodonOAuthLoading = {};
    this.storageClearConfirming = false;
    this.storageStatusMessage = "";
    void this.aiConfig.refreshAvailability();
    void this.ngConfig.loadCaches();
    void this.refreshStorageEstimate();
  }

  /** `navigator.storage.estimate()` でストレージ使用量を計測する */
  refreshStorageEstimate = async (): Promise<void> => {
    if (this.storageEstimateLoading) {
      return;
    }
    this.storageEstimateLoading = true;
    try {
      this.storageEstimate = await storageService.estimateStorageUsage();
    } finally {
      this.storageEstimateLoading = false;
    }
  };

  /** キャッシュ削除のインライン確認を表示する */
  requestClearCaches = (): void => {
    this.storageClearConfirming = true;
    this.storageStatusMessage = "";
  };

  /** キャッシュ削除の確認をキャンセルする */
  cancelClearCaches = (): void => {
    this.storageClearConfirming = false;
  };

  /**
   * 再取得可能なキャッシュ（NG ワード辞書キャッシュ・Cache Storage・ローカル LLM 状態）を削除し、
   * 下書き・非公開ログ・投稿履歴・設定を保護したまま空き容量を回復する。
   */
  confirmClearCaches = async (): Promise<void> => {
    if (this.storageClearing) {
      return;
    }
    this.storageClearing = true;
    this.storageClearConfirming = false;

    try {
      await storageService.clearNgWordLists().catch(() => undefined);
      const deletedCaches = await storageService.clearBrowserCaches();
      localGemmaFilterProvider.resetDownloadedState();
      await this.ngConfig.loadCaches();
      await this.aiConfig.refreshAvailability();
      await this.refreshStorageEstimate();

      this.storageStatusMessage =
        deletedCaches > 0
          ? `NGワード辞書キャッシュとブラウザキャッシュ（${deletedCaches}件）を削除しました（下書き・非公開ログ・設定は保持されています）。`
          : "NGワード辞書キャッシュおよび一時キャッシュを削除しました（下書き・非公開ログ・設定は保持されています）。";
    } finally {
      this.storageClearing = false;
    }
  };

  /** AI プロバイダを切り替え、`enableAiFilter` との整合を維持する。 */
  selectAiProvider = (provider: AiProviderId): void => {
    this.draft.aiProvider = provider;
    this.draft.enableAiFilter = provider !== "none";
  };

  /** AI 判定厳格度プリセットを切り替える。 */
  setAiStrictness = (strictness: AiFilterStrictness): void => {
    this.draft.aiFilterStrictness = strictness;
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
   * 編集中の設定ドラフトを壊さずに、非同期取得された X OAuth セッション状態だけを同期する。
   * @param xSession 最新の X OAuth セッション状態
   */
  syncXOAuthSession(xSession: XOAuthSessionStatus): void {
    this.xOAuthSession = { ...xSession };
  }

  /** AIフィルタの推論レベルを切り替える。 */
  setAiThinkingLevel = (level: AiThinkingLevel): void => {
    this.draft.aiThinkingLevel = level;
  };

  /** UIカラーテーマ設定を切り替える。 */
  setThemePreference = (preference: ThemePreference): void => {
    this.draft.themePreference = preference;
  };

  /** Gemini APIキーの表示/非表示を切り替える。 */
  toggleGeminiKeyVisibility = (): void => {
    this.showGeminiKey = !this.showGeminiKey;
  };

  /** Gemini APIキーの疎通をトークン消費なしでテストする。 */
  verifyGeminiApiKey = async (): Promise<void> => {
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
        message: `接続OK: ${info.displayName || info.model} を確認しました。`,
        isError: false,
      };
    } catch (error: unknown) {
      this.geminiCheck = {
        loading: false,
        message:
          error instanceof Error
            ? `接続エラー: ${error.message}`
            : "Gemini APIキーの確認に失敗しました。",
        isError: true,
      };
    }
  };

  /**
   * 指定ターゲットのトークン表示/非表示を切り替える。
   * @param targetId 対象ターゲットID
   */
  toggleTokenVisibility = (targetId: string): void => {
    this.visibleTokens = {
      ...this.visibleTokens,
      [targetId]: !this.visibleTokens[targetId],
    };
  };

  /** 新規 Misskey ターゲットをドラフト末尾へ追加する（デフォルト最大16枚）。 */
  addMisskeyTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      settingsService.createMisskeyTarget({
        name: "Misskey",
        endpoint: "",
        enabled: true,
      }),
    ];
  };

  /** 新規 Mastodon ターゲットをドラフト末尾へ追加する（デフォルト最大4枚・500文字）。 */
  addMastodonTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      settingsService.createMastodonTarget({
        name: "Mastodon",
        endpoint: "",
        enabled: true,
      }),
    ];
  };

  /** 新規 X ターゲットをドラフト末尾へ追加する（デフォルト最大4枚・Web Intent）。 */
  addXTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      settingsService.createXTarget({
        name: "X",
        enabled: true,
      }),
    ];
  };

  /**
   * 指定IDのターゲットをドラフト内で上下へ並べ替える。
   * @param targetId 並べ替え対象のターゲットID
   * @param direction `-1` で上へ、`1` で下へ移動
   */
  moveTarget = (targetId: string, direction: -1 | 1): void => {
    this.draft.targets = settingsService.moveTargetInList(
      this.draft.targets,
      targetId,
      direction,
    );
  };

  /**
   * 指定IDのターゲットへグループ名を設定（空文字で解除）する。
   * @param targetId 対象ターゲットID
   * @param groupName 設定するグループ名
   */
  setTargetGroup = (targetId: string, groupName: string): void => {
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId ? { ...target, group: groupName } : target,
    );
  };

  /**
   * 指定IDのターゲットをドラフトから削除する。
   * @param targetId 削除対象のターゲットID
   */
  removeTarget = (targetId: string): void => {
    this.draft.targets = this.draft.targets.filter(
      (target) => target.id !== targetId,
    );
  };

  /**
   * Misskey ターゲットの公開範囲を切り替える。
   * @param targetId 対象ターゲットID
   * @param visibility 公開範囲
   */
  setMisskeyVisibility = (
    targetId: string,
    visibility: MisskeyVisibility,
  ): void => {
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId
        ? { ...target, misskeyVisibility: visibility }
        : target,
    );
  };

  /**
   * Mastodon ターゲットの公開範囲を切り替える。
   * @param targetId 対象ターゲットID
   * @param visibility 公開範囲
   */
  setMastodonVisibility = (
    targetId: string,
    visibility: MastodonVisibility,
  ): void => {
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId
        ? { ...target, mastodonVisibility: visibility }
        : target,
    );
  };

  /**
   * X ターゲットの連携方式を切り替える。
   * @param targetId 対象ターゲットID
   * @param mode 変更後の連携方式
   */
  setXMode = (targetId: string, mode: XAuthMode): void => {
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId ? { ...target, xMode: mode } : target,
    );
  };

  /**
   * 指定した Misskey ターゲットの `/api/meta` と任意トークンの接続確認を行う。
   * @param target 確認対象のターゲット
   */
  verifyMisskeyTarget = async (target: PostTarget): Promise<void> => {
    const endpoint = target.endpoint?.trim() ?? "";
    if (!endpoint) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: "先にインスタンスURLを入力してください。",
          isError: true,
        },
      };
      return;
    }

    this.metaStatus = {
      ...this.metaStatus,
      [target.id]: { loading: true },
    };

    try {
      const result = await misskeyTargetService.verifyConnection(
        endpoint,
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

      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: result.message,
          isError: result.tokenStatus === "invalid",
        },
      };
    } catch (error: unknown) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "Misskey の接続確認に失敗しました。",
          isError: true,
        },
      };
    }
  };

  /**
   * 編集中の設定を退避保存した上で、指定 Misskey ターゲットの MiAuth ワンクリック認可を開始する。
   * @param target 連携対象の Misskey ターゲット
   */
  startMisskeyMiAuth = (target: PostTarget): void => {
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
        returnTo: "settings",
      };

      const snapshot = structuredClone($state.snapshot(this.draft));
      this.onPersistSilently(settingsService.sanitizeSettings(snapshot));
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
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "Misskey インスタンスURLを確認してください。",
          isError: true,
        },
      };
    }
  };

  /**
   * 指定した Mastodon ターゲットのインスタンス情報取得と任意トークンの接続確認を行う。
   * @param target 確認対象のターゲット
   */
  verifyMastodonTarget = async (target: PostTarget): Promise<void> => {
    const endpoint = target.endpoint?.trim() ?? "";
    if (!endpoint) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: "先にインスタンスURLを入力してください。",
          isError: true,
        },
      };
      return;
    }

    this.metaStatus = {
      ...this.metaStatus,
      [target.id]: { loading: true },
    };

    try {
      const result = await mastodonTargetService.verifyConnection(
        endpoint,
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

      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: result.message,
          isError: result.tokenStatus === "invalid",
        },
      };
    } catch (error: unknown) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "Mastodon の接続確認に失敗しました。",
          isError: true,
        },
      };
    }
  };

  /**
   * 編集中の設定を退避保存した上で、動的アプリ登録による Mastodon OAuth 2.0 PKCE 認可を開始する。
   * @param target 連携対象の Mastodon ターゲット
   */
  startMastodonOAuth = async (target: PostTarget): Promise<void> => {
    if (this.mastodonOAuthLoading[target.id]) {
      return;
    }

    this.mastodonOAuthLoading = {
      ...this.mastodonOAuthLoading,
      [target.id]: true,
    };
    this.metaStatus = {
      ...this.metaStatus,
      [target.id]: { loading: true },
    };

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
        returnTo: "settings",
      };

      const snapshot = structuredClone($state.snapshot(this.draft));
      this.onPersistSilently(settingsService.sanitizeSettings(snapshot));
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
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "Mastodon OAuth 連携の開始に失敗しました。",
          isError: true,
        },
      };
    } finally {
      this.mastodonOAuthLoading = {
        ...this.mastodonOAuthLoading,
        [target.id]: false,
      };
    }
  };

  /**
   * 編集中の設定を退避保存した上で、Cloudflare Workers の X OAuth 2.0 PKCE 認可を開始する。
   * @param target 連携対象の X ターゲット
   */
  startXOAuth = (target: PostTarget): void => {
    this.setXMode(target.id, "oauth");
    const snapshot = structuredClone($state.snapshot(this.draft));
    this.onPersistSilently(settingsService.sanitizeSettings(snapshot));
    window.location.href = xTargetService.buildOAuthStartUrl(
      target.id,
      "settings",
    );
  };

  /** X OAuth セッションからログアウトする。 */
  logoutXOAuth = async (targetId: string): Promise<void> => {
    await xTargetService.logoutOAuth();
    this.xOAuthSession = await this.onRefreshXOAuth();
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId ? { ...target, accountHandle: "" } : target,
    );
  };

  /** フォーム送信時にドラフトを正規化して保存し、モーダルを閉じる。 */
  handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const snapshot = structuredClone($state.snapshot(this.draft));
    const sanitized = settingsService.sanitizeSettings(snapshot);
    this.initialDraftJson = JSON.stringify(snapshot);
    this.onSaveCallback(sanitized);
    this.onCloseCallback();
  };
}
