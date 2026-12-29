import { runViewTransition } from "@ankred/toolkit-ui/svelte";
/** Poto アプリケーション全体の状態・派生データ・各フロー委譲を集約する Svelte 5 Runes 状態クラス */
import { aiProviderRegistry } from "../core/aiProviderRegistry.ts";
import {
  copyTextWithFeedback,
  importPrivateLogsAction,
  removePrivateLogAction,
  requestClearPostHistoryAction,
  requestClearPrivateLogsAction,
} from "../core/appArchiveActions.ts";
import type { ArchiveActionsHost } from "../core/appArchiveActions.ts";
import { initializeAppState } from "../core/appBootstrap.ts";
import {
  retryFailedTargetsAction,
  savePrivateLogAndResetAction,
  startDispatchWithLimitCheckAction,
} from "../core/appDispatchActions.ts";
import type { DispatchActionsHost } from "../core/appDispatchActions.ts";
import { runAiFilterOrDispatchFlow } from "../core/appFilterFlow.ts";
import {
  cycleThemeAction,
  requestCloseSettingsAction,
  toggleAiFilterAction,
  toggleTargetChipAction,
} from "../core/appSettingsActions.ts";
import type { SettingsActionsHost } from "../core/appSettingsActions.ts";
import {
  buildFilterViewModel,
  buildPrivateLogItems,
  buildTargetChips,
  buildTargetMeters,
  buildVisibleHistory,
} from "../core/appViewModels.ts";
import type {
  ConfirmDialogState,
  FilterViewModel,
  NoticeBanner,
  PostHistoryViewModel,
  PrivateLogFilterMode,
  PrivateLogViewModel,
  RetryDispatchContext,
  TargetChipViewModel,
  TargetMeterViewModel,
} from "../core/appVmTypes.ts";
import { ngWordService } from "../core/filterNgWordService.ts";
import { imageConverterService } from "../core/mediaConverter.ts";
import type { ImageConvertProgress } from "../core/mediaTypes.ts";
import { DraftSyncController } from "../core/storageDraftSync.ts";
import { storageService } from "../core/storageService.ts";
import { settingsService } from "../core/storageSettings.ts";
import { postDispatcherService } from "../core/targetDispatcher.ts";
import { themeService } from "../core/themeService.ts";
import type {
  ActiveView,
  AppSettings,
  CachedNgWordList,
  FilterDecision,
  NgWordCheckResult,
  PostHistoryRecord,
  PrivateLogRecord,
  SetupIssue,
  TargetPostResult,
} from "../core/types.ts";
import type { OnboardingStepId } from "./onboardingState.svelte.ts";
import type { SendPayload } from "./sendState.svelte.ts";

export type {
  ConfirmDialogState,
  FilterViewModel,
  NoticeBanner,
  PostHistoryViewModel,
  PrivateLogFilterMode,
  PrivateLogViewModel,
  TargetChipViewModel,
  TargetMeterViewModel,
};

const THEME_ICONS: Record<AppSettings["themePreference"], string> = {
  dark: "dark_mode",
  light: "light_mode",
  auto: "contrast",
};

const THEME_LABELS: Record<AppSettings["themePreference"], string> = {
  dark: "ダーク",
  light: "ライト",
  auto: "自動",
};

/**
 * `poto` アプリケーション全体の状態・派生データ・イベントハンドラ・ 初回セットアップ制御・OAuth/MiAuth
 * コールバック復帰・送信パイプラインを集約する状態クラス。
 */
export class AppState {
  settings = $state<AppSettings>(settingsService.loadSettings());
  activeView = $state<ActiveView>("compose");
  onboardingInitialStep = $state<OnboardingStepId>("ai");
  onboardingKey = $state<number>(0);
  settingsOpen = $state<boolean>(false);
  storagePersisted = $state<boolean>(false);
  draftReady = $state<boolean>(false);
  composerKey = $state<number>(0);
  initialDraftText = $state<string>("");
  initialDraftFiles = $state<File[]>([]);
  currentDraftText = $state<string>("");
  currentDraftFiles = $state<File[]>([]);
  isFiltering = $state<boolean>(false);
  isConvertingMedia = $state<boolean>(false);
  mediaConvertProgress = $state<ImageConvertProgress | null>(null);
  isDispatching = $state<boolean>(false);
  ngWordCaches = $state<Record<string, CachedNgWordList>>({});
  ngWordCheckResult = $state<NgWordCheckResult | null>(null);
  filterError = $state<string | null>(null);
  filterDecision = $state<FilterDecision | null>(null);
  pendingSubmission = $state<SendPayload | null>(null);
  editableRevisedText = $state<string>("");
  latestResults = $state<TargetPostResult[] | null>(null);
  retryContext = $state<RetryDispatchContext | null>(null);
  privateLogs = $state<PrivateLogRecord[]>([]);
  privateLogQuery = $state<string>("");
  privateLogFilter = $state<PrivateLogFilterMode>("all");
  postHistory = $state<PostHistoryRecord[]>([]);
  showAllHistory = $state<boolean>(false);
  setupGuideCollapsed = $state<boolean>(false);
  copiedLogId = $state<string | null>(null);
  copiedHistoryId = $state<string | null>(null);
  noticeBanner = $state<NoticeBanner | null>(null);
  confirmDialog = $state<ConfirmDialogState | null>(null);

  readonly isBusy = $derived(
    this.isFiltering || this.isConvertingMedia || this.isDispatching,
  );
  readonly isAiFilterEffectivelyEnabled = $derived(
    this.settings.enableAiFilter && this.settings.aiProvider !== "none",
  );
  readonly enabledTargets = $derived.by(() =>
    postDispatcherService.getEnabledTargets(this.settings.targets),
  );
  readonly failedRetryCount = $derived(
    this.retryContext?.failedTargetIds.length ?? 0,
  );
  readonly themeIcon = $derived(THEME_ICONS[this.settings.themePreference]);
  readonly themeLabel = $derived(THEME_LABELS[this.settings.themePreference]);
  readonly overLimitTargets = $derived.by(() =>
    postDispatcherService.getOverLimitTargets(
      this.settings.targets,
      this.currentDraftFiles.length,
    ),
  );
  readonly setupIssues = $derived.by<SetupIssue[]>(() =>
    settingsService.getSetupIssues(this.settings),
  );
  readonly canTuckOffManually = $derived(
    !this.isBusy && this.currentDraftText.trim().length > 0,
  );
  readonly privateLogCount = $derived(this.privateLogs.length);
  readonly hasActiveLogFilter = $derived(
    this.privateLogQuery.trim().length > 0 || this.privateLogFilter !== "all",
  );
  readonly targetMeters = $derived.by<TargetMeterViewModel[]>(() =>
    buildTargetMeters(
      this.enabledTargets,
      this.currentDraftText,
      this.currentDraftFiles.length,
    ),
  );
  readonly targetChips = $derived.by<TargetChipViewModel[]>(() =>
    buildTargetChips(
      this.settings.targets,
      this.currentDraftText,
      this.currentDraftFiles.length,
    ),
  );
  readonly filterView = $derived.by<FilterViewModel>(() =>
    buildFilterViewModel({
      originalText: this.pendingSubmission?.text ?? this.currentDraftText,
      fileCount:
        this.pendingSubmission?.files.length ?? this.currentDraftFiles.length,
      editableRevisedText: this.editableRevisedText,
      enabledTargets: this.enabledTargets,
      isFiltering: this.isFiltering,
      isBusy: this.isBusy,
      aiProvider: this.settings.aiProvider,
      filterError: this.filterError,
      filterDecision: this.filterDecision,
    }),
  );
  readonly privateLogItems = $derived.by<PrivateLogViewModel[]>(() =>
    buildPrivateLogItems(
      this.privateLogs,
      this.privateLogQuery,
      this.privateLogFilter,
      this.copiedLogId,
    ),
  );
  readonly hasHistory = $derived(this.postHistory.length > 0);
  readonly canToggleHistory = $derived(this.postHistory.length > 4);
  readonly visibleHistory = $derived.by<PostHistoryViewModel[]>(() =>
    buildVisibleHistory(
      this.postHistory,
      this.showAllHistory,
      this.copiedHistoryId,
    ),
  );

  private readonly draftSync = new DraftSyncController(storageService, 250);
  private copyTimerRef: { current: ReturnType<typeof setTimeout> | null } = {
    current: null,
  };
  private historyCopyTimerRef: {
    current: ReturnType<typeof setTimeout> | null;
  } = { current: null };
  private noticeAutoDismissTimer: ReturnType<typeof setTimeout> | null = null;
  private filterAbortController: AbortController | null = null;
  private mediaConvertAbortController: AbortController | null = null;

  private readonly dispatchHost: DispatchActionsHost = {
    getSettings: () => this.settings,
    isDispatching: () => this.isDispatching,
    isConvertingMedia: () => this.isConvertingMedia,
    setDispatching: (v) => (this.isDispatching = v),
    getLatestResults: () => this.latestResults,
    setLatestResults: (v) => (this.latestResults = v),
    getRetryContext: () => this.retryContext,
    setRetryContext: (v) => (this.retryContext = v),
    getFilterDecision: () => this.filterDecision,
    clearFilterState: () => {
      this.filterError = null;
      if (this.filterDecision?.status !== "pass") this.filterDecision = null;
    },
    clearPendingSubmission: () => (this.pendingSubmission = null),
    resetComposerAndDraft: () => this.resetComposerAndDraft(),
    refreshPostHistory: () => this.refreshPostHistory(),
    refreshPrivateLogs: () => this.refreshPrivateLogs(),
    setNotice: (banner) => this.setNotice(banner),
    setConfirmDialog: (d) => (this.confirmDialog = d),
    mediaHost: {
      setConverting: (v) => (this.isConvertingMedia = v),
      setProgress: (v) => (this.mediaConvertProgress = v),
      setAbortController: (v) => (this.mediaConvertAbortController = v),
      setNotice: (banner) => this.setNotice(banner),
    },
  };

  private readonly settingsHost: SettingsActionsHost = {
    getSettings: () => this.settings,
    isAiFilterEffectivelyEnabled: () => this.isAiFilterEffectivelyEnabled,
    setSettings: (v) => (this.settings = v),
    setNotice: (banner) => this.setNotice(banner),
    setConfirmDialog: (d) => (this.confirmDialog = d),
    closeSettings: () => (this.settingsOpen = false),
  };

  private readonly archiveHost: ArchiveActionsHost = {
    getPrivateLogs: () => this.privateLogs,
    getPostHistory: () => this.postHistory,
    refreshPrivateLogs: () => this.refreshPrivateLogs(),
    refreshPostHistory: () => this.refreshPostHistory(),
    setShowAllHistory: (v) => (this.showAllHistory = v),
    setNotice: (banner) => this.setNotice(banner),
    setConfirmDialog: (d) => (this.confirmDialog = d),
    setCopiedLogId: (v) => (this.copiedLogId = v),
    setCopiedHistoryId: (v) => (this.copiedHistoryId = v),
  };

  initialize = async (): Promise<void> => {
    await initializeAppState({
      getSettings: () => this.settings,
      saveSettings: (next) => (this.settings = next),
      setStoragePersisted: (v) => (this.storagePersisted = v),
      setNgWordCaches: (v) => (this.ngWordCaches = v),
      restoreDraft: (text, files) => {
        const restored = this.draftSync.hydrate(text, files);
        this.initialDraftText = restored.text;
        this.initialDraftFiles = restored.files;
        this.currentDraftText = restored.text;
        this.currentDraftFiles = restored.files;
      },
      setPrivateLogs: (v) => (this.privateLogs = v),
      setPostHistory: (v) => (this.postHistory = v),
      setNotice: (banner) => this.setNotice(banner),
      navigateToOnboarding: (step) => {
        this.onboardingInitialStep = step;
        this.onboardingKey += 1;
        this.activeView = "onboarding";
      },
      openSettingsFromCompose: () => {
        this.activeView = "compose";
        this.settingsOpen = true;
      },
      attachLifecycleListeners: () => {
        if (typeof document !== "undefined" && typeof window !== "undefined") {
          document.addEventListener(
            "visibilitychange",
            this.handleVisibilityChange,
          );
          window.addEventListener("pagehide", this.flushPendingDraftSave);
        }
      },
      setDraftReady: (v) => (this.draftReady = v),
    });
  };

  destroy = (): void => {
    this.flushPendingDraftSave();

    if (typeof document !== "undefined" && typeof window !== "undefined") {
      document.removeEventListener(
        "visibilitychange",
        this.handleVisibilityChange,
      );
      window.removeEventListener("pagehide", this.flushPendingDraftSave);
    }

    if (this.copyTimerRef.current !== null) {
      clearTimeout(this.copyTimerRef.current);
      this.copyTimerRef.current = null;
    }
    if (this.historyCopyTimerRef.current !== null) {
      clearTimeout(this.historyCopyTimerRef.current);
      this.historyCopyTimerRef.current = null;
    }
    if (this.noticeAutoDismissTimer !== null) {
      clearTimeout(this.noticeAutoDismissTimer);
      this.noticeAutoDismissTimer = null;
    }
    if (this.filterAbortController) {
      this.filterAbortController.abort();
      this.filterAbortController = null;
    }
    if (this.mediaConvertAbortController) {
      this.mediaConvertAbortController.abort();
      this.mediaConvertAbortController = null;
    }
    aiProviderRegistry.disposeAll();
    imageConverterService.dispose();
  };

  handleNgWordCachesUpdated = (
    nextCaches: Record<string, CachedNgWordList>,
  ): void => {
    this.ngWordCaches = { ...nextCaches };
  };

  handleChangeView = (view: ActiveView): void => {
    const latest = this.draftSync.getSnapshot();
    this.initialDraftText = latest.text;
    this.initialDraftFiles = latest.files;
    this.currentDraftText = latest.text;
    this.currentDraftFiles = latest.files;
    this.flushPendingDraftSave();
    runViewTransition(
      () => {
        this.activeView = view;
      },
      { reduceMotion: this.settings.reduceMotion },
    );
  };

  toggleSetupGuide = (): void => {
    this.setupGuideCollapsed = !this.setupGuideCollapsed;
  };

  handleToggleAiFilter = (): void => toggleAiFilterAction(this.settingsHost);
  handleCycleTheme = (): void => cycleThemeAction(this.settingsHost);
  handleToggleChip = (chip: TargetChipViewModel): void =>
    toggleTargetChipAction(this.settingsHost, chip);
  requestCloseSettings = (isDirty: boolean): void =>
    requestCloseSettingsAction(this.settingsHost, isDirty);

  openOnboarding = (step: OnboardingStepId = "ai"): void => {
    this.settingsOpen = false;
    this.onboardingInitialStep = step;
    this.onboardingKey += 1;
    runViewTransition(
      () => {
        this.activeView = "onboarding";
      },
      { reduceMotion: this.settings.reduceMotion },
    );
  };

  handleCompleteOnboarding = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    themeService.applyPreference(nextSettings.themePreference);
    runViewTransition(
      () => {
        this.activeView = "compose";
      },
      { reduceMotion: nextSettings.reduceMotion },
    );
    this.setNotice({
      tone: "success",
      text: "初回セットアップを保存しました。いつでも上部の「設定」から変更できます。",
    });
  };

  handlePersistSettingsSilently = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
  };

  openSettings = (): void => {
    this.settingsOpen = true;
  };

  closeSettings = (): void => {
    this.settingsOpen = false;
  };

  handleSaveSettings = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    themeService.applyPreference(nextSettings.themePreference);
    this.setNotice({
      tone: "success",
      text: "設定を保存しました。",
    });
  };

  private clearTransientFilterState = (): void => {
    this.pendingSubmission = null;
    this.ngWordCheckResult = null;
    this.filterError = null;
    this.filterDecision = null;
  };

  private clearDecisionState = (): void => {
    this.filterDecision = null;
    this.filterError = null;
  };

  handleDraftChange = (payload: SendPayload): void => {
    const synced = this.draftSync.scheduleSave(payload.text, payload.files);
    this.currentDraftText = synced.text;
    this.currentDraftFiles = synced.files;
    this.initialDraftText = synced.text;
    this.initialDraftFiles = synced.files;
    if (
      this.pendingSubmission ||
      this.ngWordCheckResult ||
      this.filterError ||
      this.filterDecision ||
      this.retryContext
    ) {
      this.clearTransientFilterState();
      this.retryContext = null;
    }
  };

  handleSendSubmit = async (payload: SendPayload): Promise<void> => {
    if (this.isBusy) return;
    this.setNotice(null);
    this.latestResults = null;
    this.retryContext = null;
    this.clearTransientFilterState();

    if (this.enabledTargets.length === 0) {
      this.setNotice({
        tone: "warning",
        text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにするか、設定から追加してください。",
      });
      return;
    }

    this.pendingSubmission = payload;
    if (this.settings.ngWords.enabled && payload.text.trim().length > 0) {
      const ngResult = ngWordService.checkText(
        payload.text,
        this.settings.ngWords,
        this.ngWordCaches,
      );
      if (ngResult.hit) {
        this.ngWordCheckResult = ngResult;
        return;
      }
    }
    await this.runAiFilterOrDispatch(payload);
  };

  handleContinueAfterNgWord = async (): Promise<void> => {
    if (this.isBusy || !this.pendingSubmission) return;
    const payload = this.pendingSubmission;
    this.ngWordCheckResult = null;
    await this.runAiFilterOrDispatch(payload);
  };

  handleTuckOffFromNgWord = async (): Promise<void> => {
    if (!this.pendingSubmission || !this.ngWordCheckResult) return;
    const wordsLabel = this.ngWordCheckResult.matchedWords.join("・");
    await savePrivateLogAndResetAction(this.dispatchHost, {
      text: this.pendingSubmission.text,
      reason: `ローカルNGワード辞書ヒット（${wordsLabel}）により非公開ログへ退避しました。`,
      status: "drop",
      fileNames: this.pendingSubmission.files.map((file) => file.name),
      successMessage: "NGワード検出文面を投稿せず、非公開ログへしまいました。",
      afterSuccess: () => {
        this.ngWordCheckResult = null;
        this.clearDecisionState();
      },
    });
  };

  handleDismissNgWordAlert = (): void => {
    this.pendingSubmission = null;
    this.ngWordCheckResult = null;
  };
  handleCancelMediaConvert = (): void => {
    this.mediaConvertAbortController?.abort();
  };
  handleCancelFilter = (): void => {
    this.filterAbortController?.abort();
  };
  handleDismissFilter = (): void => {
    this.pendingSubmission = null;
    this.clearDecisionState();
  };
  handleDismissNotice = (): void => {
    this.setNotice(null);
  };
  handleDismissLatestResults = (): void => {
    this.latestResults = null;
    this.retryContext = null;
  };

  handlePostOriginal = (): void => {
    if (!this.pendingSubmission) return;
    startDispatchWithLimitCheckAction(this.dispatchHost, {
      text: this.pendingSubmission.text,
      files: this.pendingSubmission.files,
      filterStatus: this.filterDecision?.status ?? "skipped",
      filterReason: this.filterDecision?.reason,
    });
  };

  handlePostRevised = (): void => {
    if (!this.pendingSubmission) return;
    startDispatchWithLimitCheckAction(this.dispatchHost, {
      text: this.editableRevisedText,
      files: this.pendingSubmission.files,
      filterStatus: "revise",
      filterReason: this.filterDecision?.reason,
    });
  };

  handlePostWithoutFilter = (): void => {
    if (!this.pendingSubmission) return;
    this.filterError = null;
    startDispatchWithLimitCheckAction(this.dispatchHost, {
      text: this.pendingSubmission.text,
      files: this.pendingSubmission.files,
      filterStatus: "skipped",
    });
  };

  handleTuckOffFromDecision = async (): Promise<void> => {
    if (!this.pendingSubmission) return;
    await savePrivateLogAndResetAction(this.dispatchHost, {
      text: this.pendingSubmission.text,
      reason:
        this.filterDecision?.reason ??
        "AIフィルタの判定により非公開ログへ退避しました。",
      status: "drop",
      fileNames: this.pendingSubmission.files.map((file) => file.name),
      successMessage: "SNSへは投稿せず、非公開ログへそっとしまいました。",
      afterSuccess: this.clearDecisionState,
    });
  };

  handleManualTuckOff = async (): Promise<void> => {
    if (!this.canTuckOffManually) return;
    await savePrivateLogAndResetAction(this.dispatchHost, {
      text: this.currentDraftText,
      reason: "手動で非公開ログへ退避しました。",
      status: "manual",
      fileNames: this.currentDraftFiles.map((file) => file.name),
      successMessage: "現在の下書きを非公開ログへしまいました。",
      afterSuccess: this.clearDecisionState,
    });
  };

  handleRetryFailedTargets = async (): Promise<void> => {
    await retryFailedTargetsAction(this.dispatchHost);
  };

  toggleShowAllHistory = (): void => {
    this.showAllHistory = !this.showAllHistory;
  };

  handleCopyHistoryText = async (id: string): Promise<void> => {
    const target = this.postHistory.find((item) => item.id === id);
    if (!target) return;
    await copyTextWithFeedback(target.text, id, {
      onSetId: (next) => {
        this.copiedHistoryId = next;
      },
      timerRef: this.historyCopyTimerRef,
      getCurrentId: () => this.copiedHistoryId,
    });
  };

  handleReuseHistoryText = (id: string): void => {
    const target = this.postHistory.find((item) => item.id === id);
    if (!target || !target.text) return;
    this.loadTextIntoComposerWithConfirm(
      target.text,
      "投稿履歴の本文を投稿欄へ読み込みました。",
    );
  };

  handleRequestClearPostHistory = (): void => {
    requestClearPostHistoryAction(this.archiveHost);
  };

  handleClearPrivateLogFilter = (): void => {
    this.privateLogQuery = "";
    this.privateLogFilter = "all";
  };

  handleChangePrivateLogFilter = (mode: PrivateLogFilterMode): void => {
    this.privateLogFilter = mode;
  };

  handleExportPrivateLogs = (): void => {
    storageService.exportPrivateLogsAsJsonl(this.privateLogs);
  };

  handleImportPrivateLogs = async (file: File): Promise<void> => {
    await importPrivateLogsAction(file, this.archiveHost);
  };

  handleRestorePrivateLogToComposer = (id: string): void => {
    const target = this.privateLogs.find((item) => item.id === id);
    if (!target) return;
    this.loadTextIntoComposerWithConfirm(
      target.text,
      "非公開ログの本文を投稿欄へ戻しました（元のログはそのまま残っています）。",
    );
  };

  handleCopyPrivateLog = async (id: string): Promise<void> => {
    const target = this.privateLogs.find((item) => item.id === id);
    if (!target) return;
    await copyTextWithFeedback(target.text, id, {
      onSetId: (next) => {
        this.copiedLogId = next;
      },
      timerRef: this.copyTimerRef,
      getCurrentId: () => this.copiedLogId,
    });
  };

  handleRemovePrivateLog = async (id: string): Promise<void> => {
    await removePrivateLogAction(id, this.archiveHost);
  };

  handleRequestClearPrivateLogs = (): void => {
    requestClearPrivateLogsAction(this.archiveHost);
  };

  handleConfirmDialog = (): void => {
    this.confirmDialog?.onConfirm();
  };

  handleCancelDialog = (): void => {
    this.confirmDialog = null;
  };

  private async runAiFilterOrDispatch(payload: SendPayload): Promise<void> {
    await runAiFilterOrDispatchFlow(payload, {
      getSettings: () => this.settings,
      isAiFilterEffectivelyEnabled: () => this.isAiFilterEffectivelyEnabled,
      setFiltering: (v) => (this.isFiltering = v),
      setFilterError: (v) => (this.filterError = v),
      setFilterDecision: (v) => (this.filterDecision = v),
      setEditableRevisedText: (v) => (this.editableRevisedText = v),
      clearPendingSubmission: () => (this.pendingSubmission = null),
      setAbortController: (v) => (this.filterAbortController = v),
      getAbortController: () => this.filterAbortController,
      setNotice: (banner) => this.setNotice(banner),
      dispatchWithLimitCheck: (text, files, filterStatus, filterReason) =>
        startDispatchWithLimitCheckAction(this.dispatchHost, {
          text,
          files,
          filterStatus,
          filterReason,
        }),
    });
  }

  private setNotice(banner: NoticeBanner | null): void {
    if (this.noticeAutoDismissTimer !== null) {
      clearTimeout(this.noticeAutoDismissTimer);
      this.noticeAutoDismissTimer = null;
    }
    this.noticeBanner = banner;
    if (banner && banner.tone !== "warning") {
      const durationMs = banner.onAction ? 8000 : 5000;
      this.noticeAutoDismissTimer = setTimeout(() => {
        if (this.noticeBanner === banner) {
          this.noticeBanner = null;
        }
        this.noticeAutoDismissTimer = null;
      }, durationMs);
    }
  }

  private loadTextIntoComposerWithConfirm(
    text: string,
    successMessage: string,
  ): void {
    const apply = (): void => {
      void this.draftSync.replace(text, []);
      this.initialDraftText = text;
      this.initialDraftFiles = [];
      this.currentDraftText = text;
      this.currentDraftFiles = [];
      this.pendingSubmission = null;
      this.filterDecision = null;
      this.filterError = null;
      this.retryContext = null;
      this.composerKey += 1;
      this.activeView = "compose";
      this.setNotice({ tone: "info", text: successMessage });
    };

    const hasExistingDraft =
      this.currentDraftText.trim().length > 0 ||
      this.currentDraftFiles.length > 0;
    if (hasExistingDraft) {
      this.confirmDialog = {
        title: "現在の下書きを上書きしますか？",
        message:
          "投稿欄に入力中のテキストまたは添付ファイルがあります。選択した文面で置き換えてもよろしいですか？",
        details: [],
        confirmLabel: "投稿欄へ読み込む",
        tone: "warning",
        onConfirm: () => {
          this.confirmDialog = null;
          apply();
        },
      };
      return;
    }
    apply();
  }

  private handleVisibilityChange = (): void => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      this.flushPendingDraftSave();
    }
  };

  private flushPendingDraftSave = (): void => {
    void this.draftSync.flush();
  };

  private async resetComposerAndDraft(): Promise<void> {
    this.draftSync.cancelPendingSave();
    this.initialDraftText = "";
    this.initialDraftFiles = [];
    this.currentDraftText = "";
    this.currentDraftFiles = [];
    this.composerKey += 1;
    await this.draftSync.clear();
  }

  private async refreshPrivateLogs(): Promise<void> {
    try {
      this.privateLogs = await storageService.loadPrivateLogs();
    } catch {
      // 読み込み失敗時は既存一覧を維持する
    }
  }

  private async refreshPostHistory(): Promise<void> {
    try {
      this.postHistory = await storageService.loadPostHistory();
    } catch {
      // 読み込み失敗時は既存履歴を維持する
    }
  }
}
