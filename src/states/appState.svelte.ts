import { geminiFilterService } from "../core/ai/geminiFilter";
import { settingsService } from "../core/storage/settingsService";
import { storageService } from "../core/storage/storageService";
import { postDispatcherService } from "../core/targets/dispatcher";
import { misskeyTargetService } from "../core/targets/misskey";
import { xTargetService } from "../core/targets/x";
import type {
  ActiveView,
  AppSettings,
  FilterDecision,
  PostHistoryRecord,
  PrivateLogRecord,
  SetupIssue,
  StoredFilterStatus,
  TargetPostResult,
  XOAuthSessionStatus,
} from "../core/types";
import {
  PENDING_MIAUTH_KEY,
  type OnboardingStep,
  type PendingMiAuthSession,
} from "./onboardingState.svelte.ts";
import type { SendPayload } from "./sendState.svelte.ts";

/** 画面上部に表示する通知バナー情報 */
export interface NoticeBanner {
  /** 通知の重要度トーン */
  tone: "info" | "warning" | "success";
  /** 表示メッセージ */
  text: string;
}

/** 確認ダイアログ (`ConfirmDialog.svelte`) の表示状態 */
export interface ConfirmDialogState {
  /** ダイアログ見出し */
  title: string;
  /** 確認メッセージ本文 */
  message: string;
  /** 補足リスト項目 */
  details: string[];
  /** 実行ボタンラベル */
  confirmLabel: string;
  /** 実行ボタンの視覚トーン */
  tone: "default" | "warning" | "danger";
  /** 承認時に実行する処理 */
  onConfirm: () => void;
}

/** ターゲットバー表示用の加工済みチップ情報 */
export interface TargetChipViewModel {
  /** ターゲットID */
  id: string;
  /** 表示名 */
  name: string;
  /** 短縮種別ラベル (`MK` / `X`) */
  typeLabel: string;
  /** 補助メタ文字列（最大枚数・方式・超過警告など） */
  metaLabel: string;
  /** ON/OFF状態 */
  enabled: boolean;
  /** 上限超過や未設定などの警告状態 */
  hasWarning: boolean;
}

/** AI判定結果カード表示用の加工済み情報 */
export interface FilterViewModel {
  /** 表示モード */
  mode: "hidden" | "loading" | "error" | "pass" | "revise" | "drop";
  /** バッジ文字列 */
  pillLabel: string;
  /** 見出し文字列 */
  headline: string;
  /** 説明・理由・エラー本文 */
  description: string;
  /** 比較対象となる元の本文 */
  originalText: string;
  /** 修正案で投稿ボタンを押せるか */
  canPostRevised: boolean;
}

/** 非公開ログ一覧表示用の加工済みアイテム */
export interface PrivateLogViewModel {
  /** ログID */
  id: string;
  /** 本文 */
  text: string;
  /** 退避理由 */
  reason: string;
  /** AIカット由来かどうか */
  isDrop: boolean;
  /** ステータス表示文字列 */
  statusLabel: string;
  /** 整形済み日時文字列 */
  formattedDate: string;
  /** ISO形式の日時文字列 */
  createdAt: string;
  /** 添付されていたファイル名の結合表示 */
  filesSummary: string;
  /** コピー直後フィードバック中かどうか */
  isCopied: boolean;
}

/** 投稿履歴一覧表示用の加工済みアイテム */
export interface PostHistoryViewModel {
  /** 履歴ID */
  id: string;
  /** 整形済み日時文字列 */
  formattedDate: string;
  /** ISO形式の日時文字列 */
  createdAt: string;
  /** 表示本文（空本文時はメディア件数表記） */
  previewText: string;
  /** 本文が空かどうか */
  isEmptyText: boolean;
  /** ターゲット別成否一覧 */
  results: TargetPostResult[];
}

function formatFullDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatShortDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function cleanCurrentUrlQuery(): void {
  if (typeof window === "undefined") {
    return;
  }
  const cleanUrl = `${window.location.pathname}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);
}

/**
 * `poto` アプリケーション全体の状態・派生データ・イベントハンドラ・
 * 初回セットアップ制御・OAuth/MiAuth コールバック復帰・送信パイプラインを集約する状態クラス。
 */
export class AppState {
  /** アプリ設定（LocalStorage同期） */
  settings = $state<AppSettings>(settingsService.loadSettings());

  /** 現在表示中の画面 */
  activeView = $state<ActiveView>("compose");

  /** オンボーディング画面を開いたときの初期ステップ */
  onboardingInitialStep = $state<OnboardingStep>(1);

  /** オンボーディング画面の再マウント用キー */
  onboardingKey = $state<number>(0);

  /** 設定モーダルの開閉状態 */
  settingsOpen = $state<boolean>(false);

  /** `navigator.storage.persist()` による永続化保護の有無 */
  storagePersisted = $state<boolean>(false);

  /** Cloudflare Workers 側の X OAuth セッション状態 */
  xOAuthSession = $state<XOAuthSessionStatus>({
    configured: false,
    connected: false,
  });

  /** IndexedDB からの初期下書き読み込みが完了したか */
  draftReady = $state<boolean>(false);

  /** `Send.svelte` をクリーンに再マウントするための世代キー */
  composerKey = $state<number>(0);

  /** `Send.svelte` へ渡す初期復元本文 */
  initialDraftText = $state<string>("");

  /** `Send.svelte` へ渡す初期復元添付ファイル一覧 */
  initialDraftFiles = $state<File[]>([]);

  /** 編集中テキストの最新値（上限判定・手動退避用） */
  currentDraftText = $state<string>("");

  /** 編集中添付ファイルの最新値（上限判定・手動退避用） */
  currentDraftFiles = $state<File[]>([]);

  /** AI文面フィルタ実行中フラグ */
  isFiltering = $state<boolean>(false);

  /** SNS並列送信実行中フラグ */
  isDispatching = $state<boolean>(false);

  /** AIフィルタ実行エラーメッセージ */
  filterError = $state<string | null>(null);

  /** AIフィルタの直近判定結果 */
  filterDecision = $state<FilterDecision | null>(null);

  /** 判定保留中の投稿データ */
  pendingSubmission = $state<SendPayload | null>(null);

  /** `revise` 提案時にユーザーが編集できる修正案テキスト */
  editableRevisedText = $state<string>("");

  /** 直近の並列投稿結果一覧 */
  latestResults = $state<TargetPostResult[] | null>(null);

  /** IndexedDB から読み込んだ非公開ログ一覧 */
  privateLogs = $state<PrivateLogRecord[]>([]);

  /** IndexedDB から読み込んだ投稿履歴一覧 */
  postHistory = $state<PostHistoryRecord[]>([]);

  /** 投稿履歴を全件展開するかどうか */
  showAllHistory = $state<boolean>(false);

  /** コピー直後フィードバック中の非公開ログID */
  copiedLogId = $state<string | null>(null);

  /** 画面上部へ表示する通知バナー */
  noticeBanner = $state<NoticeBanner | null>(null);

  /** 表示中の確認ダイアログ状態 */
  confirmDialog = $state<ConfirmDialogState | null>(null);

  /** フィルタリングまたは送信処理が進行中かどうか */
  readonly isBusy = $derived(this.isFiltering || this.isDispatching);

  /** 有効な投稿先ターゲット一覧 */
  readonly enabledTargets = $derived.by(() =>
    postDispatcherService.getEnabledTargets(this.settings.targets),
  );

  /** 現在の添付件数が上限を超過している有効ターゲット一覧 */
  readonly overLimitTargets = $derived.by(() =>
    postDispatcherService.getOverLimitTargets(
      this.settings.targets,
      this.currentDraftFiles.length,
    ),
  );

  /** メイン画面に表示する未設定項目・構成不備の一覧 */
  readonly setupIssues = $derived.by<SetupIssue[]>(() =>
    settingsService.getSetupIssues(this.settings, this.xOAuthSession.connected),
  );

  /** 手動で非公開ログへ退避できるか */
  readonly canTuckOffManually = $derived(
    !this.isBusy && this.currentDraftText.trim().length > 0,
  );

  /** 非公開ログの件数 */
  readonly privateLogCount = $derived(this.privateLogs.length);

  /** ターゲットバーへ渡す表示用チップ一覧 */
  readonly targetChips = $derived.by<TargetChipViewModel[]>(() =>
    this.settings.targets.map((target) => {
      const fileOver =
        target.enabled && this.currentDraftFiles.length > target.maxFiles;
      const textOver =
        target.enabled && this.currentDraftText.length > target.maxTextLength;
      const incomplete =
        target.enabled &&
        !settingsService.isTargetReady(target, this.xOAuthSession.connected);

      const modeHint =
        target.type === "x"
          ? settingsService.resolveXMode(target) === "intent"
            ? "・Web"
            : settingsService.resolveXMode(target) === "oauth"
              ? "・OAuth"
              : "・中継"
          : "";

      const suffix = fileOver
        ? "・枚数超過"
        : textOver
          ? "・文字数超過"
          : incomplete
            ? "・未設定"
            : "";

      return {
        id: target.id,
        name: target.name,
        typeLabel: target.type === "misskey" ? "MK" : "X",
        metaLabel: `最大${target.maxFiles}枚${modeHint}${suffix}`,
        enabled: target.enabled,
        hasWarning: fileOver || textOver || incomplete,
      };
    }),
  );

  /** AI判定結果UIへ渡す加工済み表示モデル */
  readonly filterView = $derived.by<FilterViewModel>(() => {
    const originalText = this.pendingSubmission?.text ?? this.currentDraftText;
    const fileCount =
      this.pendingSubmission?.files.length ?? this.currentDraftFiles.length;

    if (this.isFiltering) {
      return {
        mode: "loading",
        pillLabel: "ANALYZING",
        headline: "AIフィルタ（gemini-4-hydrogen）で文面を確認中…",
        description: "公開してよい内容か、表現を和らげるべきか判定しています。",
        originalText,
        canPostRevised: false,
      };
    }

    if (this.filterError) {
      return {
        mode: "error",
        pillLabel: "FILTER ERROR",
        headline: "AIフィルタを実行できませんでした",
        description: this.filterError,
        originalText,
        canPostRevised: false,
      };
    }

    if (!this.filterDecision) {
      return {
        mode: "hidden",
        pillLabel: "",
        headline: "",
        description: "",
        originalText,
        canPostRevised: false,
      };
    }

    if (this.filterDecision.status === "pass") {
      return {
        mode: "pass",
        pillLabel: "PASS",
        headline: "このまま投稿できます",
        description: this.filterDecision.reason,
        originalText,
        canPostRevised: false,
      };
    }

    if (this.filterDecision.status === "revise") {
      return {
        mode: "revise",
        pillLabel: "REVISE",
        headline: "表現を少し和らげる提案があります",
        description: this.filterDecision.reason,
        originalText,
        canPostRevised:
          !this.isBusy &&
          (this.editableRevisedText.trim().length > 0 || fileCount > 0),
      };
    }

    return {
      mode: "drop",
      pillLabel: "TUCK OFF",
      headline: "今回は非公開ログへしまっておくのがおすすめです",
      description: this.filterDecision.reason,
      originalText,
      canPostRevised: false,
    };
  });

  /** 非公開ログ画面へ渡す表示用レコード一覧 */
  readonly privateLogItems = $derived.by<PrivateLogViewModel[]>(() =>
    this.privateLogs.map((record) => ({
      id: record.id,
      text: record.text,
      reason: record.reason,
      isDrop: record.status === "drop",
      statusLabel: record.status === "drop" ? "AI DROP" : "TUCK OFF",
      formattedDate: formatFullDateTime(record.createdAt),
      createdAt: record.createdAt,
      filesSummary: record.fileNames.join(", "),
      isCopied: this.copiedLogId === record.id,
    })),
  );

  /** 投稿履歴セクションを表示するかどうか */
  readonly hasHistory = $derived(this.postHistory.length > 0);

  /** 投稿履歴の開閉ボタンを表示するかどうか */
  readonly canToggleHistory = $derived(this.postHistory.length > 4);

  /** 画面表示用に整形した投稿履歴一覧 */
  readonly visibleHistory = $derived.by<PostHistoryViewModel[]>(() => {
    const slice = this.showAllHistory
      ? this.postHistory
      : this.postHistory.slice(0, 4);

    return slice.map((item) => ({
      id: item.id,
      formattedDate: formatShortDateTime(item.createdAt),
      createdAt: item.createdAt,
      previewText:
        item.text || `（本文なし / メディア ${item.fileNames.length}件）`,
      isEmptyText: item.text.length === 0,
      results: item.results,
    }));
  });

  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * 起動時の初期化を行う。永続ストレージ要求、OAuth/MiAuth 復帰処理、
   * 下書き・ログ・履歴の読み込み、および未セットアップ時のオンボーディング遷移を行う。
   */
  initialize = async (): Promise<void> => {
    this.storagePersisted = await storageService.requestPersistentStorage();

    const [draftResult, logsResult, historyResult, xSessionResult] =
      await Promise.allSettled([
        storageService.loadDraft(),
        storageService.loadPrivateLogs(),
        storageService.loadPostHistory(),
        xTargetService.fetchOAuthSession(),
      ]);

    if (xSessionResult.status === "fulfilled") {
      this.xOAuthSession = xSessionResult.value;
    }

    if (draftResult.status === "fulfilled" && draftResult.value) {
      this.initialDraftText = draftResult.value.text;
      this.initialDraftFiles = draftResult.value.files;
      this.currentDraftText = draftResult.value.text;
      this.currentDraftFiles = draftResult.value.files;
      this.noticeBanner = {
        tone: "info",
        text: "前回の入力中下書きを IndexedDB から復元しました。",
      };
    }

    if (logsResult.status === "fulfilled") {
      this.privateLogs = logsResult.value;
    }

    if (historyResult.status === "fulfilled") {
      this.postHistory = historyResult.value;
    }

    const handledRedirect = await this.handleOAuthRedirects();

    if (!handledRedirect && !this.settings.setupCompleted) {
      this.onboardingInitialStep = 1;
      this.onboardingKey += 1;
      this.activeView = "onboarding";
    }

    this.draftReady = true;
  };

  /** ルート破棄時に保留中のタイマーをクリーンアップする。 */
  destroy = (): void => {
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
      this.draftSaveTimer = null;
    }
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
  };

  /** Cloudflare Workers の X OAuth セッション状態を再取得する。 */
  refreshXOAuthSession = async (): Promise<XOAuthSessionStatus> => {
    const next = await xTargetService.fetchOAuthSession();
    this.xOAuthSession = next;
    return next;
  };

  /**
   * 画面タブ（投稿 / 非公開ログ / 初回セットアップ）を切り替える。
   * @param view 遷移先の画面種別
   */
  handleChangeView = (view: ActiveView): void => {
    this.activeView = view;
  };

  /** 初回セットアップ画面を任意のタイミングで再表示する。 */
  openOnboarding = (step: OnboardingStep = 1): void => {
    this.settingsOpen = false;
    this.onboardingInitialStep = step;
    this.onboardingKey += 1;
    this.activeView = "onboarding";
  };

  /** 初回セットアップ完了時に設定を保存して通常の投稿画面へ遷移する。 */
  handleCompleteOnboarding = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    this.activeView = "compose";
    this.noticeBanner = {
      tone: "success",
      text: "初回セットアップを保存しました。いつでも上部の「設定」から変更できます。",
    };
  };

  /** OAuth リダイレクト前など、通知を出さずに設定ドラフトを静かに保存する。 */
  handlePersistSettingsSilently = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
  };

  /** 設定モーダルを開く。 */
  openSettings = (): void => {
    this.settingsOpen = true;
    void this.refreshXOAuthSession();
  };

  /** 設定モーダルを閉じる。 */
  closeSettings = (): void => {
    this.settingsOpen = false;
  };

  /**
   * 投稿先ターゲットのON/OFFを切り替え、LocalStorageへ即座に保存する。
   * @param id 対象ターゲットID
   */
  handleToggleTarget = (id: string): void => {
    const nextSettings: AppSettings = {
      ...this.settings,
      targets: this.settings.targets.map((target) =>
        target.id === id ? { ...target, enabled: !target.enabled } : target,
      ),
    };
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
  };

  /**
   * 設定モーダルから保存された設定を反映・永続化する。
   * @param nextSettings 正規化済み設定
   */
  handleSaveSettings = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    this.noticeBanner = {
      tone: "success",
      text: "設定を保存しました。",
    };
  };

  /**
   * `Send.svelte` からの入力変更を受け、現在値更新とデバウンス自動保存を行う。
   * @param payload 最新の本文および添付ファイル一覧
   */
  handleDraftChange = (payload: SendPayload): void => {
    this.currentDraftText = payload.text;
    this.currentDraftFiles = payload.files;
    this.scheduleDraftSave(payload);

    // 入力内容が変化したら、古い判定パネルはクリアして再判定を促す
    if (this.pendingSubmission || this.filterError || this.filterDecision) {
      this.pendingSubmission = null;
      this.filterError = null;
      this.filterDecision = null;
    }
  };

  /**
   * `Send.svelte` の送信イベントを受け、事前チェック → AIフィルタ → 上限確認 → 並列送信を開始する。
   * @param payload 送信された本文および添付ファイル一覧
   */
  handleSendSubmit = async (payload: SendPayload): Promise<void> => {
    if (this.isBusy) {
      return;
    }

    this.noticeBanner = null;
    this.latestResults = null;

    if (this.enabledTargets.length === 0) {
      this.noticeBanner = {
        tone: "warning",
        text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにするか、設定から追加してください。",
      };
      return;
    }

    this.pendingSubmission = payload;

    // テキストがあり、AIフィルタ有効時のみ gemini-4-hydrogen を呼び出す
    if (this.settings.enableAiFilter && payload.text.trim().length > 0) {
      this.isFiltering = true;
      this.filterError = null;
      this.filterDecision = null;

      try {
        const decision = await geminiFilterService.evaluate({
          apiKey: this.settings.geminiApiKey,
          text: payload.text,
          fileCount: payload.files.length,
          customPrompt: this.settings.customPrompt,
        });

        this.filterDecision = decision;

        if (decision.status === "revise") {
          this.editableRevisedText = decision.revisedText ?? payload.text;
        } else if (decision.status === "pass") {
          this.startDispatchWithLimitCheck(
            payload.text,
            payload.files,
            "pass",
            decision.reason,
          );
        }
      } catch (error: unknown) {
        this.filterError =
          error instanceof Error
            ? error.message
            : "AIフィルタの実行に失敗しました。";
      } finally {
        this.isFiltering = false;
      }
      return;
    }

    this.filterDecision = null;
    this.filterError = null;
    this.startDispatchWithLimitCheck(payload.text, payload.files, "skipped");
  };

  /** `revise` / `drop` 画面から元の文面のまま投稿を実行する。 */
  handlePostOriginal = (): void => {
    if (!this.pendingSubmission) {
      return;
    }
    this.startDispatchWithLimitCheck(
      this.pendingSubmission.text,
      this.pendingSubmission.files,
      this.filterDecision?.status ?? "skipped",
      this.filterDecision?.reason,
    );
  };

  /** `revise` 画面で編集済みの修正案テキストで投稿を実行する。 */
  handlePostRevised = (): void => {
    if (!this.pendingSubmission) {
      return;
    }
    this.startDispatchWithLimitCheck(
      this.editableRevisedText,
      this.pendingSubmission.files,
      "revise",
      this.filterDecision?.reason,
    );
  };

  /** AIフィルタエラー時にフィルタをスキップして投稿を実行する。 */
  handlePostWithoutFilter = (): void => {
    if (!this.pendingSubmission) {
      return;
    }
    this.filterError = null;
    this.startDispatchWithLimitCheck(
      this.pendingSubmission.text,
      this.pendingSubmission.files,
      "skipped",
    );
  };

  /** `drop` 判定された文面をSNSへ送らず `private_logs` へ退避し、下書きをクリアする。 */
  handleTuckOffFromDecision = async (): Promise<void> => {
    if (!this.pendingSubmission) {
      return;
    }

    await storageService.savePrivateLog({
      text: this.pendingSubmission.text,
      reason:
        this.filterDecision?.reason ??
        "AIフィルタの判定により非公開ログへ退避しました。",
      status: "drop",
      fileNames: this.pendingSubmission.files.map((file) => file.name),
    });

    await this.refreshPrivateLogs();
    await this.resetComposerAndDraft();

    this.pendingSubmission = null;
    this.filterDecision = null;
    this.filterError = null;
    this.noticeBanner = {
      tone: "info",
      text: "SNSへは投稿せず、非公開ログへそっとしまいました。",
    };
  };

  /** 投稿せず現在の下書きを手動で `private_logs` へ退避する。 */
  handleManualTuckOff = async (): Promise<void> => {
    if (!this.canTuckOffManually) {
      return;
    }

    await storageService.savePrivateLog({
      text: this.currentDraftText,
      reason: "手動で非公開ログへ退避しました。",
      status: "manual",
      fileNames: this.currentDraftFiles.map((file) => file.name),
    });

    await this.refreshPrivateLogs();
    await this.resetComposerAndDraft();

    this.pendingSubmission = null;
    this.filterDecision = null;
    this.filterError = null;
    this.noticeBanner = {
      tone: "info",
      text: "現在の下書きを非公開ログへしまいました。",
    };
  };

  /** 判定パネルを閉じて編集画面へ戻る。 */
  handleDismissFilter = (): void => {
    this.pendingSubmission = null;
    this.filterDecision = null;
    this.filterError = null;
  };

  /** 上部通知バナーを閉じる。 */
  handleDismissNotice = (): void => {
    this.noticeBanner = null;
  };

  /** 最新送信結果バナーを閉じる。 */
  handleDismissLatestResults = (): void => {
    this.latestResults = null;
  };

  /** 投稿履歴の折りたたみ・全件表示を切り替える。 */
  toggleShowAllHistory = (): void => {
    this.showAllHistory = !this.showAllHistory;
  };

  /** 非公開ログ一覧を JSONL 形式でエクスポートする。 */
  handleExportPrivateLogs = (): void => {
    storageService.exportPrivateLogsAsJsonl(this.privateLogs);
  };

  /**
   * 指定IDの非公開ログ本文をクリップボードへコピーする。
   * @param id コピー対象のログID
   */
  handleCopyPrivateLog = async (id: string): Promise<void> => {
    const target = this.privateLogs.find((item) => item.id === id);
    if (!target || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }

    try {
      await navigator.clipboard.writeText(target.text);
      this.copiedLogId = id;
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        if (this.copiedLogId === id) {
          this.copiedLogId = null;
        }
        this.copyResetTimer = null;
      }, 1600);
    } catch {
      // クリップボード権限拒否時はUI操作を妨げず無視する
    }
  };

  /**
   * 指定IDの非公開ログを1件削除する。
   * @param id 削除対象のログID
   */
  handleRemovePrivateLog = async (id: string): Promise<void> => {
    await storageService.removePrivateLog(id);
    await this.refreshPrivateLogs();
  };

  /** 非公開ログの全件削除前に確認ダイアログを表示する。 */
  handleRequestClearPrivateLogs = (): void => {
    this.confirmDialog = {
      title: "非公開ログをすべて削除しますか？",
      message: `保存されている ${this.privateLogs.length} 件の非公開ログを削除します。必要に応じて先に JSONL エクスポートを行ってください。`,
      details: [],
      confirmLabel: "すべて削除する",
      tone: "danger",
      onConfirm: () => {
        this.confirmDialog = null;
        void (async () => {
          await storageService.clearPrivateLogs();
          await this.refreshPrivateLogs();
          this.noticeBanner = {
            tone: "info",
            text: "非公開ログをすべて削除しました。",
          };
        })();
      },
    };
  };

  /** 確認ダイアログの承認ハンドラを実行する。 */
  handleConfirmDialog = (): void => {
    this.confirmDialog?.onConfirm();
  };

  /** 確認ダイアログをキャンセルして閉じる。 */
  handleCancelDialog = (): void => {
    this.confirmDialog = null;
  };

  private async handleOAuthRedirects(): Promise<boolean> {
    if (typeof window === "undefined") {
      return false;
    }

    const params = new URLSearchParams(window.location.search);

    if (params.get("miauth") === "1") {
      return this.completeMiAuthRedirect(params);
    }

    if (params.get("x_oauth") === "ok" || params.has("x_oauth_error")) {
      return this.completeXOAuthRedirect(params);
    }

    return false;
  }

  private async completeMiAuthRedirect(
    params: URLSearchParams,
  ): Promise<boolean> {
    const rawPending = sessionStorage.getItem(PENDING_MIAUTH_KEY);
    sessionStorage.removeItem(PENDING_MIAUTH_KEY);
    cleanCurrentUrlQuery();

    if (!rawPending) {
      this.noticeBanner = {
        tone: "warning",
        text: "Misskey MiAuth のセッション情報が見つかりませんでした。もう一度お試しください。",
      };
      return false;
    }

    let pending: PendingMiAuthSession;
    try {
      pending = JSON.parse(rawPending) as PendingMiAuthSession;
    } catch {
      return false;
    }

    const sessionId = params.get("session") || pending.sessionId;

    try {
      const result = await misskeyTargetService.checkMiAuth(
        pending.endpoint,
        sessionId,
      );

      if (!result.ok || !result.token) {
        this.noticeBanner = {
          tone: "warning",
          text: "Misskey の認可が完了していませんでした（キャンセルされた可能性があります）。",
        };
      } else {
        const meta = await misskeyTargetService
          .fetchMeta(pending.endpoint)
          .catch(() => null);

        const nextSettings: AppSettings = {
          ...this.settings,
          targets: this.settings.targets.map((target) => {
            if (target.id !== pending.targetId) {
              return target;
            }
            return {
              ...target,
              endpoint: pending.endpoint,
              token: result.token,
              accountHandle: result.username ?? target.accountHandle,
              name:
                meta && (target.name === "Misskey" || target.name.trim() === "")
                  ? meta.name
                  : target.name,
              maxTextLength: meta?.maxNoteTextLength ?? target.maxTextLength,
              enabled: true,
            };
          }),
        };

        this.settings = nextSettings;
        settingsService.saveSettings(nextSettings);

        const userLabel = result.username ? `@${result.username}` : "Misskey";
        this.noticeBanner = {
          tone: "success",
          text: `${userLabel} の MiAuth 連携が完了しました！`,
        };
      }
    } catch (error: unknown) {
      this.noticeBanner = {
        tone: "warning",
        text:
          error instanceof Error
            ? `MiAuth 連携エラー: ${error.message}`
            : "Misskey MiAuth 連携の確認に失敗しました。",
      };
    }

    if (pending.returnTo === "onboarding") {
      this.onboardingInitialStep = 2;
      this.onboardingKey += 1;
      this.activeView = "onboarding";
      return true;
    }

    if (pending.returnTo === "settings") {
      this.activeView = "compose";
      this.settingsOpen = true;
      return true;
    }

    return false;
  }

  private async completeXOAuthRedirect(
    params: URLSearchParams,
  ): Promise<boolean> {
    const status = params.get("x_oauth");
    const errorMsg = params.get("x_oauth_error");
    const targetId = params.get("targetId") ?? "";
    const username = params.get("username") ?? "";
    const returnTo = params.get("returnTo") ?? "compose";

    cleanCurrentUrlQuery();
    await this.refreshXOAuthSession();

    if (errorMsg) {
      this.noticeBanner = {
        tone: "warning",
        text: errorMsg,
      };
    } else if (status === "ok") {
      const resolvedUsername = username || this.xOAuthSession.username || "";
      const nextSettings: AppSettings = {
        ...this.settings,
        targets: this.settings.targets.map((target) => {
          const isMatch = targetId
            ? target.id === targetId
            : target.type === "x";
          if (!isMatch) {
            return target;
          }
          return {
            ...target,
            xMode: "oauth",
            accountHandle: resolvedUsername || target.accountHandle,
            enabled: true,
          };
        }),
      };

      this.settings = nextSettings;
      settingsService.saveSettings(nextSettings);

      const handleLabel = resolvedUsername ? `@${resolvedUsername}` : "X";
      this.noticeBanner = {
        tone: "success",
        text: `${handleLabel} との X OAuth 2.0 連携が完了しました！`,
      };
    }

    if (returnTo === "onboarding") {
      this.onboardingInitialStep = 3;
      this.onboardingKey += 1;
      this.activeView = "onboarding";
      return true;
    }

    if (returnTo === "settings") {
      this.activeView = "compose";
      this.settingsOpen = true;
      return true;
    }

    return false;
  }

  private scheduleDraftSave(payload: SendPayload): void {
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
    }

    this.draftSaveTimer = setTimeout(() => {
      this.draftSaveTimer = null;
      void storageService.saveDraft(payload.text, payload.files).catch(() => {
        // 下書き保存失敗は入力操作を妨げない
      });
    }, 250);
  }

  private async resetComposerAndDraft(): Promise<void> {
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
      this.draftSaveTimer = null;
    }

    this.initialDraftText = "";
    this.initialDraftFiles = [];
    this.currentDraftText = "";
    this.currentDraftFiles = [];
    this.composerKey += 1;

    try {
      await storageService.clearDraft();
    } catch {
      // IndexedDB 削除失敗時も入力欄リセットは継続する
    }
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

  private startDispatchWithLimitCheck(
    text: string,
    files: File[],
    filterStatus: StoredFilterStatus,
    filterReason?: string,
  ): void {
    const activeTargets = postDispatcherService.getEnabledTargets(
      this.settings.targets,
    );
    if (activeTargets.length === 0) {
      this.noticeBanner = {
        tone: "warning",
        text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにしてください。",
      };
      return;
    }

    const overTargets = postDispatcherService.getOverLimitTargets(
      this.settings.targets,
      files.length,
    );
    if (overTargets.length > 0) {
      const content = postDispatcherService.buildFileLimitConfirmContent(
        overTargets,
        files.length,
      );
      this.confirmDialog = {
        title: content.title,
        message: content.message,
        details: content.details,
        confirmLabel: "上限枚数で投稿する",
        tone: "warning",
        onConfirm: () => {
          this.confirmDialog = null;
          void this.executeDispatch(text, files, filterStatus, filterReason);
        },
      };
      return;
    }

    void this.executeDispatch(text, files, filterStatus, filterReason);
  }

  private async executeDispatch(
    text: string,
    files: File[],
    filterStatus: StoredFilterStatus,
    filterReason?: string,
  ): Promise<void> {
    if (this.isDispatching) {
      return;
    }

    this.isDispatching = true;
    this.noticeBanner = null;

    try {
      const results = await postDispatcherService.dispatch(
        this.settings.targets,
        { text, files },
      );
      this.latestResults = results;

      await storageService.savePostHistory({
        text,
        fileNames: files.map((file) => file.name),
        filterStatus,
        filterReason,
        results,
      });
      await this.refreshPostHistory();

      const succeededCount = results.filter((item) => item.ok).length;
      const failedCount = results.length - succeededCount;

      if (succeededCount > 0) {
        await this.resetComposerAndDraft();
        this.pendingSubmission = null;
        this.filterError = null;
        if (this.filterDecision?.status !== "pass") {
          this.filterDecision = null;
        }

        this.noticeBanner =
          failedCount === 0
            ? {
                tone: "success",
                text: `${succeededCount} 件の投稿先へ送信しました。`,
              }
            : {
                tone: "warning",
                text: `${succeededCount} 件成功・${failedCount} 件失敗しました。詳細は下の結果を確認してください。`,
              };
      } else {
        this.noticeBanner = {
          tone: "warning",
          text: "すべての投稿先への送信に失敗しました。下書きはそのまま保持されています。",
        };
      }
    } catch (error: unknown) {
      this.noticeBanner = {
        tone: "warning",
        text:
          error instanceof Error
            ? error.message
            : "投稿ディスパッチ中に予期しないエラーが発生しました。",
      };
    } finally {
      this.isDispatching = false;
    }
  }
}
