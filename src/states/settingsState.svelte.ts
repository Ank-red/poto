/** 設定ダイアログの編集ドラフト・未保存検知・接続テスト・OAuth/MiAuth 開始を管理する状態クラス */
import { geminiFilterProvider } from "../core/aiGeminiProvider.ts";
import { localGemmaFilterProvider } from "../core/aiLocalGemmaProvider.ts";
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
  clearBrowserCaches,
  estimateStorageUsage,
  formatStorageBytes,
  storageService,
} from "../core/storageService.ts";
import {
  collectGroupNames,
  createDefaultSettings,
  createMastodonTarget,
  createMisskeyTarget,
  createXTarget,
  moveTargetInList,
  resolveMastodonVisibility,
  resolveMisskeyVisibility,
  sanitizeSettings,
} from "../core/storageSettings.ts";
import { mastodonTargetService } from "../core/targetMastodon.ts";
import {
  extractMisskeyFolderId,
  misskeyTargetService,
} from "../core/targetMisskey.ts";
import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  AppSettings,
  CachedNgWordList,
  ImageConvertFormat,
  ImageConvertQualityMode,
  ImageFileNameMode,
  MastodonVisibility,
  MisskeyDriveFolder,
  MisskeyVisibility,
  PostTarget,
  StorageUsageEstimate,
  ThemePreference,
} from "../core/types.ts";
import {
  AiConfigController,
  NgWordConfigController,
} from "./featureConfigState.svelte.ts";
import type { CheckStatus } from "./onboardingState.svelte.ts";

/**
 * 設定ダイアログ (`DialogSettings.svelte`) 内の編集ドラフト・未保存検知・トークン表示切替・ Gemini / Misskey /
 * Mastodon の接続確認・MiAuth / Mastodon OAuth 連携を管理する Svelte 5 Runes 状態クラス。
 */
export class SettingsState {
  /** 編集中の設定ドラフト */
  draft = $state<AppSettings>(createDefaultSettings());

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

  /** ターゲットIDごとの取得済み Misskey ドライブフォルダ一覧 */
  misskeyFolders = $state<Record<string, MisskeyDriveFolder[]>>({});

  /** ターゲットIDごとの Misskey ドライブフォルダ階層パンくずリスト */
  misskeyFolderTrail = $state<
    Record<string, Array<{ id: string; name: string }>>
  >({});

  /** ターゲットIDごとの Misskey フォルダ一覧取得・新規作成ステータス */
  misskeyFolderStatus = $state<Record<string, CheckStatus>>({});

  /** ターゲットIDごとの新規作成ドライブフォルダ名入力値 */
  newMisskeyFolderNames = $state<Record<string, string>>({});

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

  /** ドラフト内で使われている重複なしのグループ名一覧 */
  readonly existingGroups = $derived.by<string[]>(() =>
    collectGroupNames(this.draft.targets),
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

  constructor(options: {
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onClose: () => void;
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
  }) {
    this.onSaveCallback = options.onSave;
    this.onPersistSilently = options.onPersistSilently;
    this.onCloseCallback = options.onClose;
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
   */
  openFrom(source: AppSettings): void {
    const cloned = structuredClone($state.snapshot(source));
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
    this.initialDraftJson = JSON.stringify(cloned);
    this.geminiCheck = { loading: false };
    this.metaStatus = {};
    this.mastodonOAuthLoading = {};
    this.misskeyFolders = {};
    this.misskeyFolderTrail = {};
    this.misskeyFolderStatus = {};
    this.newMisskeyFolderNames = {};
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
      this.storageEstimate = await estimateStorageUsage();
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

  /** 再取得可能なキャッシュを削除し、下書き・非公開ログ・投稿履歴・設定を保護したまま空き容量を回復する */
  confirmClearCaches = async (): Promise<void> => {
    if (this.storageClearing) {
      return;
    }
    this.storageClearing = true;
    this.storageClearConfirming = false;

    try {
      await storageService.clearNgWordLists().catch(() => undefined);
      const cacheApi = typeof caches !== "undefined" ? caches : undefined;
      const deletedCaches = await clearBrowserCaches(cacheApi);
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

  /** AI プロバイダを切り替え、`enableAiFilter` との整合を維持する */
  selectAiProvider = (provider: AiProviderId): void => {
    this.draft.aiProvider = provider;
    this.draft.enableAiFilter = provider !== "none";
  };

  /** AI 判定厳格度プリセットを切り替える */
  setAiStrictness = (strictness: AiFilterStrictness): void => {
    this.draft.aiFilterStrictness = strictness;
  };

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

  /** AIフィルタの推論レベルを切り替える */
  setAiThinkingLevel = (level: AiThinkingLevel): void => {
    this.draft.aiThinkingLevel = level;
  };

  /** UIカラーテーマ設定を切り替える */
  setThemePreference = (preference: ThemePreference): void => {
    this.draft.themePreference = preference;
  };

  /** Gemini APIキーの表示/非表示を切り替える */
  toggleGeminiKeyVisibility = (): void => {
    this.showGeminiKey = !this.showGeminiKey;
  };

  /** Gemini APIキーの疎通をトークン消費なしでテストする */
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
      const info = await geminiFilterProvider.verifyApiKey(key);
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

  /** 指定ターゲットのトークン表示/非表示を切り替える */
  toggleTokenVisibility = (targetId: string): void => {
    this.visibleTokens = {
      ...this.visibleTokens,
      [targetId]: !this.visibleTokens[targetId],
    };
  };

  /** 新規 Misskey ターゲットをドラフト末尾へ追加する */
  addMisskeyTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      createMisskeyTarget({
        name: "Misskey",
        endpoint: "",
        enabled: true,
      }),
    ];
  };

  /** 新規 Mastodon ターゲットをドラフト末尾へ追加する */
  addMastodonTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      createMastodonTarget({
        name: "Mastodon",
        endpoint: "",
        enabled: true,
      }),
    ];
  };

  /** 新規 X ターゲットをドラフト末尾へ追加する */
  addXTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      createXTarget({
        name: "X",
        enabled: true,
      }),
    ];
  };

  /** 指定IDのターゲットをドラフト内で上下へ並べ替える */
  moveTarget = (targetId: string, direction: -1 | 1): void => {
    this.draft.targets = moveTargetInList(
      this.draft.targets,
      targetId,
      direction,
    );
  };

  /** 指定IDのターゲットへグループ名を設定（空文字で解除）する */
  setTargetGroup = (targetId: string, groupName: string): void => {
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId ? { ...target, group: groupName } : target,
    );
  };

  /** 指定IDのターゲットをドラフトから削除する */
  removeTarget = (targetId: string): void => {
    this.draft.targets = this.draft.targets.filter(
      (target) => target.id !== targetId,
    );
  };

  /** Misskey ターゲットの公開範囲を切り替える */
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

  /** Misskey ドライブ保存先フォルダ（ID またはフォルダURL）の手入力を反映する */
  setMisskeyFolderInput = (targetId: string, rawInput: string): void => {
    const cleanId = extractMisskeyFolderId(rawInput);
    const knownFolders = this.misskeyFolders[targetId] ?? [];
    const matched = knownFolders.find((item) => item.id === cleanId);
    this.draft.targets = this.draft.targets.map((target) => {
      if (target.id !== targetId) return target;
      let nextName = "";
      if (cleanId) {
        if (matched) {
          nextName = matched.name;
        } else if (target.misskeyFolderId === cleanId) {
          nextName = target.misskeyFolderName ?? "";
        }
      }
      return {
        ...target,
        misskeyFolderId: cleanId,
        misskeyFolderName: nextName,
      };
    });
  };

  /** 取得済みの Misskey フォルダ一覧から保存先フォルダを選択（null でルートに戻す）する */
  selectMisskeyFolder = (
    targetId: string,
    folder: { id: string; name: string } | null,
  ): void => {
    const trail = this.misskeyFolderTrail[targetId] ?? [];
    const prefix = trail.map((t) => t.name).join(" / ");
    let displayName = "";
    if (folder) {
      displayName = prefix ? `${prefix} / ${folder.name}` : folder.name;
    }
    this.draft.targets = this.draft.targets.map((target) =>
      target.id === targetId
        ? {
            ...target,
            misskeyFolderId: folder ? folder.id : "",
            misskeyFolderName: displayName,
          }
        : target,
    );
  };

  /** 指定 Misskey ターゲットのドライブフォルダ一覧（指定親フォルダ直下）を取得する */
  loadMisskeyFolders = async (
    target: PostTarget,
    parentFolder: { id: string; name: string } | null = null,
  ): Promise<void> => {
    const endpoint = target.endpoint?.trim() ?? "";
    const token = target.token?.trim() ?? "";
    if (!endpoint || !token) {
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message:
            "先に Misskey のインスタンスURLとAPIトークンを設定してください。",
          isError: true,
        },
      };
      return;
    }

    this.misskeyFolderStatus = {
      ...this.misskeyFolderStatus,
      [target.id]: { loading: true },
    };

    try {
      const folders = await misskeyTargetService.listDriveFolders(
        endpoint,
        token,
        parentFolder ? parentFolder.id : null,
      );
      const currentTrail = this.misskeyFolderTrail[target.id] ?? [];
      let nextTrail: Array<{ id: string; name: string }> = [];
      if (parentFolder) {
        const existingIdx = currentTrail.findIndex(
          (t) => t.id === parentFolder.id,
        );
        nextTrail =
          existingIdx >= 0
            ? currentTrail.slice(0, existingIdx + 1)
            : [...currentTrail, parentFolder];
      }

      this.misskeyFolderTrail = {
        ...this.misskeyFolderTrail,
        [target.id]: nextTrail,
      };
      this.misskeyFolders = {
        ...this.misskeyFolders,
        [target.id]: folders,
      };
      const locationLabel =
        nextTrail.length > 0
          ? `「${nextTrail.map((t) => t.name).join(" / ")}」直下`
          : "ルート直下";
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message:
            folders.length > 0
              ? `${locationLabel}のフォルダを ${folders.length} 件取得しました。`
              : `${locationLabel}にフォルダはありません（下で新規作成できます）。`,
          isError: false,
        },
      };
    } catch (error: unknown) {
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "ドライブフォルダ一覧の取得に失敗しました。",
          isError: true,
        },
      };
    }
  };

  /** 1つ上の親フォルダ階層へ戻ってフォルダ一覧を再取得する */
  navigateMisskeyFolderUp = async (target: PostTarget): Promise<void> => {
    const currentTrail = this.misskeyFolderTrail[target.id] ?? [];
    if (currentTrail.length <= 1) {
      await this.loadMisskeyFolders(target, null);
      return;
    }
    const parent = currentTrail[currentTrail.length - 2] ?? null;
    this.misskeyFolderTrail = {
      ...this.misskeyFolderTrail,
      [target.id]: currentTrail.slice(0, -1),
    };
    await this.loadMisskeyFolders(target, parent);
  };

  /** 新規ドライブフォルダを作成し、そのまま保存先フォルダとして選択する */
  createAndSelectMisskeyFolder = async (target: PostTarget): Promise<void> => {
    const endpoint = target.endpoint?.trim() ?? "";
    const token = target.token?.trim() ?? "";
    const folderName = (this.newMisskeyFolderNames[target.id] ?? "").trim();
    if (!endpoint || !token) {
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message:
            "先に Misskey のインスタンスURLとAPIトークンを設定してください。",
          isError: true,
        },
      };
      return;
    }
    if (!folderName) {
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message: "作成するフォルダ名を入力してください。",
          isError: true,
        },
      };
      return;
    }

    this.misskeyFolderStatus = {
      ...this.misskeyFolderStatus,
      [target.id]: { loading: true },
    };

    const trail = this.misskeyFolderTrail[target.id] ?? [];
    const currentParent = trail[trail.length - 1] ?? null;

    try {
      const created = await misskeyTargetService.createDriveFolder(
        endpoint,
        token,
        {
          name: folderName,
          parentId: currentParent ? currentParent.id : null,
        },
      );
      const existingList = this.misskeyFolders[target.id] ?? [];
      this.misskeyFolders = {
        ...this.misskeyFolders,
        [target.id]: [created, ...existingList],
      };
      this.newMisskeyFolderNames = {
        ...this.newMisskeyFolderNames,
        [target.id]: "",
      };
      this.selectMisskeyFolder(target.id, created);
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message: `フォルダ「${created.name}」を作成し、保存先に設定しました。`,
          isError: false,
        },
      };
    } catch (error: unknown) {
      this.misskeyFolderStatus = {
        ...this.misskeyFolderStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "ドライブフォルダの作成に失敗しました。",
          isError: true,
        },
      };
    }
  };

  /** Mastodon ターゲットの公開範囲を切り替える */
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

  /** 指定した Misskey ターゲットの `/api/meta` と任意トークンの接続確認を行う */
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
              ? result.info.name
              : item.name,
          maxTextLength: result.info.maxNoteTextLength,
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

  /** 編集中の設定を退避保存した上で、指定 Misskey ターゲットの MiAuth ワンクリック認可を開始する */
  startMisskeyMiAuth = (target: PostTarget): void => {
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
        returnTo: "settings",
      };

      const snapshot = structuredClone($state.snapshot(this.draft));
      this.onPersistSilently(sanitizeSettings(snapshot));
      savePendingAuthSession(PENDING_MIAUTH_KEY, pending, "MiAuth");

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

  /** 指定した Mastodon ターゲットのインスタンス情報取得と任意トークンの接続確認を行う */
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
              ? result.info.title
              : item.name,
          maxTextLength: result.info.maxTextLength,
          maxFiles: Math.min(result.info.maxFiles, 20),
          mastodonSupportedMimeTypes: result.info.supportedMimeTypes,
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

  /** 編集中の設定を退避保存した上で、動的アプリ登録による Mastodon OAuth 2.0 PKCE 認可を開始する */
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
      const state = createAuthSessionId();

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
      this.onPersistSilently(sanitizeSettings(snapshot));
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

  /** 編集中のドラフトを正規化して保存し、モーダルを閉じる */
  saveAndClose = (): void => {
    const snapshot = structuredClone($state.snapshot(this.draft));
    const sanitized = sanitizeSettings(snapshot);
    this.initialDraftJson = JSON.stringify(snapshot);
    this.onSaveCallback(sanitized);
    this.onCloseCallback();
  };

  /** フォーム送信イベントからの保存ハンドラ */
  handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    this.saveAndClose();
  };
}
