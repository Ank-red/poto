import { isFilterAbortError } from "../core/ai/promptBuilder";
import { aiProviderRegistry } from "../core/ai/providerRegistry";
import { ngWordService } from "../core/filter/ngWordService";
import {
  imageConverterService,
  isImageConvertAbortError,
} from "../core/media/imageConverter";
import type { ImageConvertProgress } from "../core/media/types";
import { settingsService } from "../core/storage/settingsService";
import { storageService } from "../core/storage/storageService";
import { postDispatcherService } from "../core/targets/dispatcher";
import { mastodonTargetService } from "../core/targets/mastodon";
import { misskeyTargetService } from "../core/targets/misskey";
import { countXWeightedLength, xTargetService } from "../core/targets/x";
import { themeService } from "../core/theme/themeService";
import type {
  ActiveView,
  AiProviderId,
  AppSettings,
  CachedNgWordList,
  FilterDecision,
  NgWordCheckResult,
  PostHistoryRecord,
  PostTarget,
  PrivateLogRecord,
  SetupIssue,
  StoredFilterStatus,
  TargetPostResult,
  XOAuthSessionStatus,
} from "../core/types";
import {
  PENDING_MASTODON_OAUTH_KEY,
  PENDING_MIAUTH_KEY,
  type OnboardingStepId,
  type PendingMastodonOAuthSession,
  type PendingMiAuthSession,
} from "./onboardingState.svelte.ts";
import type { SendPayload } from "./sendState.svelte.ts";

/** 画面上部に表示する通知バナー情報 */
export interface NoticeBanner {
  /** 通知の重要度トーン */
  tone: "info" | "warning" | "success";
  /** 表示メッセージ */
  text: string;
  /** 任意のインライン操作ボタンラベル（削除のUndo等） */
  actionLabel?: string;
  /** インライン操作ボタン押下時のコールバック */
  onAction?: () => void;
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

/** ターゲットバー表示用の加工済みチップ情報（グループまたは単体アカウント） */
export interface TargetChipViewModel {
  /** 一意ID（単体時はターゲットID、グループ時は `group:<名前>`） */
  id: string;
  /** 単体ターゲットかグループまとめか */
  kind: "target" | "group";
  /** 表示名（単体時はターゲット名、グループ時はグループ名） */
  name: string;
  /** グループチップ時のグループ名 */
  groupName?: string;
  /** 短縮種別ラベル (`MK` / `X` / `GRP`) */
  typeLabel: string;
  /** 種別タグを表示するか（表示名と重複する場合は非表示） */
  showTypeLabel: boolean;
  /** 補助メタ文字列（最大枚数・件数・方式・超過警告など） */
  metaLabel: string;
  /** ホバー・スクリーンリーダー向けの補足説明（グループ内メンバー一覧等） */
  tooltip: string;
  /** ON/OFF状態（グループ時は全メンバーONで `true`） */
  enabled: boolean;
  /** グループの一部メンバーのみONの状態 */
  partial: boolean;
  /** 上限超過や未設定などの警告状態 */
  hasWarning: boolean;
}

/** 投稿画面に表示する有効ターゲット別メーター情報 */
export interface TargetMeterViewModel {
  /** ターゲットID */
  id: string;
  /** ターゲット表示名 */
  name: string;
  /** 所属グループ名（未所属時は空文字） */
  groupName: string;
  /** 現在の文字数 */
  textLength: number;
  /** ターゲットの最大文字数 */
  maxTextLength: number;
  /** 文字数超過しているか */
  textOver: boolean;
  /** 現在の添付件数 */
  fileCount: number;
  /** ターゲットの最大添付件数 */
  maxFiles: number;
  /** 添付枚数超過しているか */
  fileOver: boolean;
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
  /** 修正案の現在文字数 */
  revisedLength: number;
  /** 修正案が有効ターゲットの文字数上限を超えているか */
  revisedOverLimitLabel: string;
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
  /** 元の本文（再利用・コピー用） */
  rawText: string;
  /** 表示本文（空本文時はメディア件数表記） */
  previewText: string;
  /** 本文が空かどうか */
  isEmptyText: boolean;
  /** フィルタ判定ステータス */
  filterStatus: StoredFilterStatus;
  /** フィルタ判定ラベル (`PASS` / `REVISE` / `DROP` / `SKIP`) */
  filterStatusLabel: string;
  /** コピー直後フィードバック中かどうか */
  isCopied: boolean;
  /** ターゲット別成否一覧 */
  results: TargetPostResult[];
}

/** 部分失敗時の失敗ターゲット再送信コンテキスト */
interface RetryDispatchContext {
  text: string;
  files: File[];
  failedTargetIds: string[];
  filterStatus: StoredFilterStatus;
  filterReason?: string;
}

/** 非公開ログの種別フィルタ区分 */
export type PrivateLogFilterMode = "all" | "drop" | "manual";

function countTargetTextLength(target: PostTarget, text: string): number {
  return target.type === "x" ? countXWeightedLength(text) : text.length;
}

function formatFilterStatusLabel(status: StoredFilterStatus): string {
  if (status === "pass") return "PASS";
  if (status === "revise") return "REVISE";
  if (status === "drop") return "DROP";
  return "SKIP";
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
  onboardingInitialStep = $state<OnboardingStepId>("ai");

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

  /** 送信前画像変換（WASM+Worker）実行中フラグ */
  isConvertingMedia = $state<boolean>(false);

  /** 送信前画像変換のリアルタイム進捗情報 */
  mediaConvertProgress = $state<ImageConvertProgress | null>(null);

  /** SNS並列送信実行中フラグ */
  isDispatching = $state<boolean>(false);

  /** IndexedDB から読み込んだ共有NGワード辞書キャッシュ（`id -> CachedNgWordList`） */
  ngWordCaches = $state<Record<string, CachedNgWordList>>({});

  /** 前段ローカルNGワード辞書でヒットした際の確認UI表示データ */
  ngWordCheckResult = $state<NgWordCheckResult | null>(null);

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

  /** 一部失敗時の再送信コンテキスト */
  retryContext = $state<RetryDispatchContext | null>(null);

  /** IndexedDB から読み込んだ非公開ログ一覧 */
  privateLogs = $state<PrivateLogRecord[]>([]);

  /** 非公開ログ検索キーワード */
  privateLogQuery = $state<string>("");

  /** 非公開ログ種別フィルタ */
  privateLogFilter = $state<PrivateLogFilterMode>("all");

  /** IndexedDB から読み込んだ投稿履歴一覧 */
  postHistory = $state<PostHistoryRecord[]>([]);

  /** 投稿履歴を全件展開するかどうか */
  showAllHistory = $state<boolean>(false);

  /** 未設定ガイドバナーの折りたたみ状態 */
  setupGuideCollapsed = $state<boolean>(false);

  /** コピー直後フィードバック中の非公開ログID */
  copiedLogId = $state<string | null>(null);

  /** コピー直後フィードバック中の投稿履歴ID */
  copiedHistoryId = $state<string | null>(null);

  /** 画面上部へ表示する通知バナー */
  noticeBanner = $state<NoticeBanner | null>(null);

  /** 表示中の確認ダイアログ状態 */
  confirmDialog = $state<ConfirmDialogState | null>(null);

  /** フィルタリング・画像変換・送信処理のいずれかが進行中かどうか */
  readonly isBusy = $derived(
    this.isFiltering || this.isConvertingMedia || this.isDispatching,
  );

  /** 現在の設定で送信前 AI フィルタが実効 ON かどうか */
  readonly isAiFilterEffectivelyEnabled = $derived(
    this.settings.enableAiFilter && this.settings.aiProvider !== "none",
  );

  /** 有効な投稿先ターゲット一覧 */
  readonly enabledTargets = $derived.by(() =>
    postDispatcherService.getEnabledTargets(this.settings.targets),
  );

  /** 再送信可能な失敗ターゲット件数 */
  readonly failedRetryCount = $derived(
    this.retryContext?.failedTargetIds.length ?? 0,
  );

  /** ヘッダーのテーマ切替ボタン用アイコン名 */
  readonly themeIcon = $derived(
    this.settings.themePreference === "dark"
      ? "dark_mode"
      : this.settings.themePreference === "light"
        ? "light_mode"
        : "contrast",
  );

  /** ヘッダーのテーマ切替ボタン用ラベル */
  readonly themeLabel = $derived(
    this.settings.themePreference === "dark"
      ? "ダーク"
      : this.settings.themePreference === "light"
        ? "ライト"
        : "自動",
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

  /** 非公開ログの総件数 */
  readonly privateLogCount = $derived(this.privateLogs.length);

  /** 非公開ログで検索または種別フィルタが適用中かどうか */
  readonly hasActiveLogFilter = $derived(
    this.privateLogQuery.trim().length > 0 || this.privateLogFilter !== "all",
  );

  /** 有効ターゲット別の文字数・枚数ステータス一覧（ComposeView表示用） */
  readonly targetMeters = $derived.by<TargetMeterViewModel[]>(() =>
    this.enabledTargets.map((target) => {
      const textLength = countTargetTextLength(target, this.currentDraftText);
      return {
        id: target.id,
        name: target.name,
        groupName: settingsService.resolveGroupName(target),
        textLength,
        maxTextLength: target.maxTextLength,
        textOver: textLength > target.maxTextLength,
        fileCount: this.currentDraftFiles.length,
        maxFiles: target.maxFiles,
        fileOver: this.currentDraftFiles.length > target.maxFiles,
      };
    }),
  );

  /**
   * ターゲットバーへ渡す表示用チップ一覧。
   * グループ化されたアカウントはグループ単位の1チップへ集約し、
   * グループ未設定のアカウントのみ単体チップとして元の並び順で出力する。
   */
  readonly targetChips = $derived.by<TargetChipViewModel[]>(() => {
    const chips: TargetChipViewModel[] = [];
    const emittedGroups = new Set<string>();

    for (const target of this.settings.targets) {
      const groupName = settingsService.resolveGroupName(target);

      if (groupName) {
        if (emittedGroups.has(groupName)) {
          continue;
        }
        emittedGroups.add(groupName);

        const members = this.settings.targets.filter(
          (item) => settingsService.resolveGroupName(item) === groupName,
        );
        const enabledMembers = members.filter((item) => item.enabled);
        const allEnabled = enabledMembers.length === members.length;
        const partial =
          enabledMembers.length > 0 && enabledMembers.length < members.length;

        const fileOver = enabledMembers.some(
          (item) => this.currentDraftFiles.length > item.maxFiles,
        );
        const textOver = enabledMembers.some(
          (item) =>
            countTargetTextLength(item, this.currentDraftText) >
            item.maxTextLength,
        );
        const incomplete = enabledMembers.some(
          (item) =>
            !settingsService.isTargetReady(item, this.xOAuthSession.connected),
        );

        const warnings: string[] = [];
        if (fileOver) warnings.push("枚数超過");
        if (textOver) warnings.push("文字数超過");
        if (incomplete) warnings.push("未設定");

        const parts = [`${members.length}件`];
        if (partial) {
          parts.push(`${enabledMembers.length}件ON`);
        }
        if (warnings.length > 0) {
          parts.push(...warnings);
        }

        const memberList = members.map((item) => item.name).join(" / ");
        chips.push({
          id: `group:${groupName}`,
          kind: "group",
          name: groupName,
          groupName,
          typeLabel: "GRP",
          showTypeLabel: true,
          metaLabel: parts.join("・"),
          tooltip: `グループ「${groupName}」: ${memberList}（クリックで一括ON/OFF）`,
          enabled: allEnabled,
          partial,
          hasWarning: fileOver || textOver || incomplete,
        });
        continue;
      }

      const fileOver =
        target.enabled && this.currentDraftFiles.length > target.maxFiles;
      const textOver =
        target.enabled &&
        countTargetTextLength(target, this.currentDraftText) >
          target.maxTextLength;
      const incomplete =
        target.enabled &&
        !settingsService.isTargetReady(target, this.xOAuthSession.connected);

      const modeHint =
        target.type === "x"
          ? settingsService.resolveXMode(target) === "intent"
            ? "Web"
            : settingsService.resolveXMode(target) === "oauth"
              ? "OAuth"
              : "中継"
          : "";

      const parts = [`最大${target.maxFiles}枚`];
      if (modeHint) parts.push(modeHint);
      if (fileOver) parts.push("枚数超過");
      if (textOver) parts.push("文字数超過");
      if (incomplete) parts.push("未設定");

      const typeLabel =
        target.type === "misskey"
          ? "MK"
          : target.type === "mastodon"
            ? "MD"
            : "X";
      const showTypeLabel =
        target.name.trim().toUpperCase() !== typeLabel.toUpperCase();

      chips.push({
        id: target.id,
        kind: "target",
        name: target.name,
        typeLabel,
        showTypeLabel,
        metaLabel: parts.join("・"),
        tooltip: `${target.name}（最大${target.maxTextLength}文字 / 最大${target.maxFiles}枚）`,
        enabled: target.enabled,
        partial: false,
        hasWarning: fileOver || textOver || incomplete,
      });
    }

    return chips;
  });

  /** AI判定結果UIへ渡す加工済み表示モデル */
  readonly filterView = $derived.by<FilterViewModel>(() => {
    const originalText = this.pendingSubmission?.text ?? this.currentDraftText;
    const fileCount =
      this.pendingSubmission?.files.length ?? this.currentDraftFiles.length;
    const revisedLength = this.editableRevisedText.length;
    const revisedOverTargets = this.enabledTargets.filter(
      (target) =>
        countTargetTextLength(target, this.editableRevisedText) >
        target.maxTextLength,
    );
    const revisedOverLimitLabel =
      revisedOverTargets.length > 0
        ? `${revisedOverTargets.map((t) => `${t.name}(上限${t.maxTextLength})`).join("・")} を超過`
        : "";

    if (this.isFiltering) {
      const providerHeadline =
        this.settings.aiProvider === "browser-builtin"
          ? "ブラウザ組み込み AI で文面を確認中…"
          : this.settings.aiProvider === "local-gemma"
            ? "ローカル LLM（Gemma 4 E2B）で文面を確認中…"
            : "AIフィルタ（gemini-4-hydrogen）で文面を確認中…";
      return {
        mode: "loading",
        pillLabel: "ANALYZING",
        headline: providerHeadline,
        description: "公開してよい内容か、表現を和らげるべきか判定しています。",
        originalText,
        revisedLength,
        revisedOverLimitLabel: "",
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
        revisedLength,
        revisedOverLimitLabel: "",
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
        revisedLength,
        revisedOverLimitLabel: "",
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
        revisedLength,
        revisedOverLimitLabel: "",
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
        revisedLength,
        revisedOverLimitLabel,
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
      revisedLength,
      revisedOverLimitLabel: "",
      canPostRevised: false,
    };
  });

  /** 非公開ログ画面へ渡す検索・絞り込み済みの表示用レコード一覧 */
  readonly privateLogItems = $derived.by<PrivateLogViewModel[]>(() => {
    const query = this.privateLogQuery.trim().toLowerCase();

    return this.privateLogs
      .filter((record) => {
        if (
          this.privateLogFilter !== "all" &&
          record.status !== this.privateLogFilter
        ) {
          return false;
        }
        if (!query) {
          return true;
        }
        const haystack = [
          record.text,
          record.reason,
          record.fileNames.join(" "),
        ]
          .join("\n")
          .toLowerCase();
        return haystack.includes(query);
      })
      .map((record) => ({
        id: record.id,
        text: record.text,
        reason: record.reason,
        isDrop: record.status === "drop",
        statusLabel: record.status === "drop" ? "AI DROP" : "TUCK OFF",
        formattedDate: formatFullDateTime(record.createdAt),
        createdAt: record.createdAt,
        filesSummary: record.fileNames.join(", "),
        isCopied: this.copiedLogId === record.id,
      }));
  });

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
      rawText: item.text,
      previewText:
        item.text || `（本文なし / メディア ${item.fileNames.length}件）`,
      isEmptyText: item.text.length === 0,
      filterStatus: item.filterStatus,
      filterStatusLabel: formatFilterStatusLabel(item.filterStatus),
      isCopied: this.copiedHistoryId === item.id,
      results: item.results,
    }));
  });

  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingDraftPayload: SendPayload | null = null;
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private historyCopyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private noticeAutoDismissTimer: ReturnType<typeof setTimeout> | null = null;
  private filterAbortController: AbortController | null = null;
  private mediaConvertAbortController: AbortController | null = null;

  /**
   * 起動時の初期化を行う。永続ストレージ要求、OAuth/MiAuth 復帰処理、
   * 下書き・ログ・履歴・NGワード辞書キャッシュの読み込み、および未セットアップ時のオンボーディング遷移を行う。
   */
  initialize = async (): Promise<void> => {
    this.storagePersisted = await storageService.requestPersistentStorage();

    const [
      draftResult,
      logsResult,
      historyResult,
      xSessionResult,
      ngCacheResult,
    ] = await Promise.allSettled([
      storageService.loadDraft(),
      storageService.loadPrivateLogs(),
      storageService.loadPostHistory(),
      xTargetService.fetchOAuthSession(),
      storageService.loadNgWordLists(),
    ]);

    if (xSessionResult.status === "fulfilled") {
      this.xOAuthSession = xSessionResult.value;
    }

    if (ngCacheResult.status === "fulfilled") {
      const map: Record<string, CachedNgWordList> = {};
      for (const item of ngCacheResult.value) {
        map[item.id] = item;
      }
      this.ngWordCaches = map;
      this.syncMissingNgWordPresetsInBackground();
    }

    if (draftResult.status === "fulfilled" && draftResult.value) {
      this.initialDraftText = draftResult.value.text;
      this.initialDraftFiles = draftResult.value.files;
      this.currentDraftText = draftResult.value.text;
      this.currentDraftFiles = draftResult.value.files;
      this.setNotice({
        tone: "info",
        text: "前回の入力中下書きを IndexedDB から復元しました。",
      });
    }

    if (logsResult.status === "fulfilled") {
      this.privateLogs = logsResult.value;
    }

    if (historyResult.status === "fulfilled") {
      this.postHistory = historyResult.value;
    }

    const handledRedirect = await this.handleOAuthRedirects();

    if (!handledRedirect && !this.settings.setupCompleted) {
      this.onboardingInitialStep = "ai";
      this.onboardingKey += 1;
      this.activeView = "onboarding";
    }

    if (typeof document !== "undefined" && typeof window !== "undefined") {
      document.addEventListener(
        "visibilitychange",
        this.handleVisibilityChange,
      );
      window.addEventListener("pagehide", this.flushPendingDraftSave);
    }

    this.draftReady = true;
  };

  /** ルート破棄時に保留中のタイマー・リスナー・進行中通信をクリーンアップする。 */
  destroy = (): void => {
    this.flushPendingDraftSave();

    if (typeof document !== "undefined" && typeof window !== "undefined") {
      document.removeEventListener(
        "visibilitychange",
        this.handleVisibilityChange,
      );
      window.removeEventListener("pagehide", this.flushPendingDraftSave);
    }

    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
      this.draftSaveTimer = null;
    }
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    if (this.historyCopyResetTimer !== null) {
      clearTimeout(this.historyCopyResetTimer);
      this.historyCopyResetTimer = null;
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

  /** 設定モーダルやウィザードで更新された NG ワードキャッシュを即座に反映する。 */
  handleNgWordCachesUpdated = (
    nextCaches: Record<string, CachedNgWordList>,
  ): void => {
    this.ngWordCaches = { ...nextCaches };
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

  /** 未設定ガイドバナーの折りたたみ状態を切り替える。 */
  toggleSetupGuide = (): void => {
    this.setupGuideCollapsed = !this.setupGuideCollapsed;
  };

  /** ヘッダーからワンタップで AI フィルタの ON/OFF を切り替える。 */
  handleToggleAiFilter = (): void => {
    const nextEnabled = !this.isAiFilterEffectivelyEnabled;
    const nextProvider: AiProviderId =
      nextEnabled && this.settings.aiProvider === "none"
        ? "gemini"
        : this.settings.aiProvider;
    const nextSettings: AppSettings = {
      ...this.settings,
      enableAiFilter: nextEnabled,
      aiProvider: nextProvider,
    };
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    this.setNotice({
      tone: "info",
      text: nextEnabled
        ? "AI文面フィルタを ON にしました。"
        : "AI文面フィルタを OFF にしました（AIフィルタなしで送信されます）。",
    });
  };

  /** ヘッダーからライト／ダーク／自動テーマを循環切替する。 */
  handleCycleTheme = (): void => {
    const nextTheme = themeService.getNextPreference(
      this.settings.themePreference,
    );
    const nextSettings: AppSettings = {
      ...this.settings,
      themePreference: nextTheme,
    };
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    themeService.applyPreference(nextTheme);
  };

  /** 初回セットアップ画面を任意のタイミングで再表示する。 */
  openOnboarding = (step: OnboardingStepId = "ai"): void => {
    this.settingsOpen = false;
    this.onboardingInitialStep = step;
    this.onboardingKey += 1;
    this.activeView = "onboarding";
  };

  /** 初回セットアップ完了時に設定を保存して通常の投稿画面へ遷移する。 */
  handleCompleteOnboarding = (nextSettings: AppSettings): void => {
    this.settings = nextSettings;
    settingsService.saveSettings(nextSettings);
    themeService.applyPreference(nextSettings.themePreference);
    this.activeView = "compose";
    this.setNotice({
      tone: "success",
      text: "初回セットアップを保存しました。いつでも上部の「設定」から変更できます。",
    });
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
   * 設定モーダルの閉じる要求を処理する。未保存の変更がある場合は破棄確認ダイアログを表示する。
   * @param isDirty 編集中の未保存変更があるか
   */
  requestCloseSettings = (isDirty: boolean): void => {
    if (!isDirty) {
      this.closeSettings();
      return;
    }

    this.confirmDialog = {
      title: "未保存の設定変更を破棄しますか？",
      message:
        "設定モーダル内に保存されていない変更があります。このまま閉じると編集内容は失われます。",
      details: [],
      confirmLabel: "変更を破棄して閉じる",
      tone: "warning",
      onConfirm: () => {
        this.confirmDialog = null;
        this.closeSettings();
      },
    };
  };

  /**
   * ターゲットバーのチップ（単体アカウントまたはグループ）の ON/OFF を切り替え、LocalStorageへ即座に保存する。
   * @param chip クリックされたチップ情報
   */
  handleToggleChip = (chip: TargetChipViewModel): void => {
    const nextTargets =
      chip.kind === "group" && chip.groupName
        ? settingsService.toggleGroupTargets(
            this.settings.targets,
            chip.groupName,
          )
        : this.settings.targets.map((target) =>
            target.id === chip.id
              ? { ...target, enabled: !target.enabled }
              : target,
          );

    const nextSettings: AppSettings = {
      ...this.settings,
      targets: nextTargets,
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
    themeService.applyPreference(nextSettings.themePreference);
    this.setNotice({
      tone: "success",
      text: "設定を保存しました。",
    });
  };

  /**
   * `Send.svelte` からの入力変更を受け、現在値更新とデバウンス自動保存を行う。
   * @param payload 最新の本文および添付ファイル一覧
   */
  handleDraftChange = (payload: SendPayload): void => {
    this.currentDraftText = payload.text;
    this.currentDraftFiles = payload.files;
    this.scheduleDraftSave(payload);

    // 入力内容が変化したら、古い判定パネル・NGワード警告・前回の再送信コンテキストをクリアし新下書き消失を防止する
    if (
      this.pendingSubmission ||
      this.ngWordCheckResult ||
      this.filterError ||
      this.filterDecision ||
      this.retryContext
    ) {
      this.pendingSubmission = null;
      this.ngWordCheckResult = null;
      this.filterError = null;
      this.filterDecision = null;
      this.retryContext = null;
    }
  };

  /**
   * `Send.svelte` の送信イベントを受け、
   * 前段ローカルNGワード辞書（同期・オフライン）→ AIフィルタ → 上限確認 → 画像変換 → 並列送信を実行する。
   * @param payload 送信された本文および添付ファイル一覧
   */
  handleSendSubmit = async (payload: SendPayload): Promise<void> => {
    if (this.isBusy) {
      return;
    }

    this.setNotice(null);
    this.latestResults = null;
    this.retryContext = null;
    this.ngWordCheckResult = null;
    this.filterDecision = null;
    this.filterError = null;

    if (this.enabledTargets.length === 0) {
      this.setNotice({
        tone: "warning",
        text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにするか、設定から追加してください。",
      });
      return;
    }

    this.pendingSubmission = payload;

    // 1. 最前段: ローカル共有 NG ワード辞書フィルタ（同期・オフライン・0ms）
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

    // 2. AI フィルタ判定（またはスキップして上限確認・画像変換・送信へ）
    await this.runAiFilterOrDispatch(payload);
  };

  /** NG ワード確認パネルから「このまま続行」を選んだ際に AI 判定／送信パイプラインを再開する。 */
  handleContinueAfterNgWord = async (): Promise<void> => {
    if (this.isBusy || !this.pendingSubmission) {
      return;
    }
    const payload = this.pendingSubmission;
    this.ngWordCheckResult = null;
    await this.runAiFilterOrDispatch(payload);
  };

  /** NG ワード確認パネルから「非公開ログへ退避」を選んだ際に `private_logs` へ保存して終了する。 */
  handleTuckOffFromNgWord = async (): Promise<void> => {
    if (!this.pendingSubmission || !this.ngWordCheckResult) {
      return;
    }

    const wordsLabel = this.ngWordCheckResult.matchedWords.join("・");
    try {
      await storageService.savePrivateLog({
        text: this.pendingSubmission.text,
        reason: `ローカルNGワード辞書ヒット（${wordsLabel}）により非公開ログへ退避しました。`,
        status: "drop",
        fileNames: this.pendingSubmission.files.map((file) => file.name),
      });

      await this.refreshPrivateLogs();
      await this.resetComposerAndDraft();

      this.pendingSubmission = null;
      this.ngWordCheckResult = null;
      this.filterDecision = null;
      this.filterError = null;
      this.retryContext = null;
      this.setNotice({
        tone: "info",
        text: "NGワード検出文面を投稿せず、非公開ログへしまいました。",
      });
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `非公開ログの保存に失敗しました: ${error.message}`
            : "非公開ログの保存に失敗しました。",
      });
    }
  };

  /** NG ワード確認パネルを閉じて編集画面へ戻る。 */
  handleDismissNgWordAlert = (): void => {
    this.pendingSubmission = null;
    this.ngWordCheckResult = null;
  };

  /** 進行中の送信前画像変換（WASM+Worker）をキャンセルする。 */
  handleCancelMediaConvert = (): void => {
    this.mediaConvertAbortController?.abort();
  };

  private async runAiFilterOrDispatch(payload: SendPayload): Promise<void> {
    if (this.isAiFilterEffectivelyEnabled && payload.text.trim().length > 0) {
      this.isFiltering = true;
      this.filterError = null;
      this.filterDecision = null;

      const controller = new AbortController();
      this.filterAbortController = controller;

      try {
        const provider = aiProviderRegistry.get(this.settings.aiProvider);
        const decision = await provider.evaluate({
          apiKey: this.settings.geminiApiKey,
          text: payload.text,
          fileCount: payload.files.length,
          customPrompt: this.settings.customPrompt,
          strictness: this.settings.aiFilterStrictness,
          thinkingLevel: this.settings.aiThinkingLevel,
          signal: controller.signal,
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
        if (isFilterAbortError(error)) {
          this.pendingSubmission = null;
          this.filterDecision = null;
          this.filterError = null;
          this.setNotice({
            tone: "info",
            text: "AIフィルタの判定をキャンセルしました。",
          });
        } else {
          this.filterError =
            error instanceof Error
              ? error.message
              : "AIフィルタの実行に失敗しました。";
        }
      } finally {
        if (this.filterAbortController === controller) {
          this.filterAbortController = null;
        }
        this.isFiltering = false;
      }
      return;
    }

    this.filterDecision = null;
    this.filterError = null;
    this.startDispatchWithLimitCheck(payload.text, payload.files, "skipped");
  }

  /** 実行中の AI フィルタリクエストを中断する。 */
  handleCancelFilter = (): void => {
    this.filterAbortController?.abort();
  };

  /** `revise` / `drop` / `pass` 画面から元の文面のまま投稿を実行する。 */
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

    try {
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
      this.retryContext = null;
      this.setNotice({
        tone: "info",
        text: "SNSへは投稿せず、非公開ログへそっとしまいました。",
      });
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `非公開ログの保存に失敗しました: ${error.message}`
            : "非公開ログの保存に失敗しました。",
      });
    }
  };

  /** 投稿せず現在の下書きを手動で `private_logs` へ退避する。 */
  handleManualTuckOff = async (): Promise<void> => {
    if (!this.canTuckOffManually) {
      return;
    }

    try {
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
      this.retryContext = null;
      this.setNotice({
        tone: "info",
        text: "現在の下書きを非公開ログへしまいました。",
      });
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `非公開ログの保存に失敗しました: ${error.message}`
            : "非公開ログの保存に失敗しました。",
      });
    }
  };

  /** 判定パネルを閉じて編集画面へ戻る。 */
  handleDismissFilter = (): void => {
    this.pendingSubmission = null;
    this.filterDecision = null;
    this.filterError = null;
  };

  /** 上部通知バナーを閉じる。 */
  handleDismissNotice = (): void => {
    this.setNotice(null);
  };

  /** 最新送信結果バナーを閉じる。 */
  handleDismissLatestResults = (): void => {
    this.latestResults = null;
    this.retryContext = null;
  };

  /**
   * 一部失敗した投稿先のみを対象に、保持中の本文・原本ファイルで再送信を実行する。
   */
  handleRetryFailedTargets = async (): Promise<void> => {
    if (this.isDispatching || !this.retryContext) {
      return;
    }

    const context = this.retryContext;
    const retryTargets: PostTarget[] = context.failedTargetIds
      .map((id) => this.settings.targets.find((target) => target.id === id))
      .filter((target): target is PostTarget => Boolean(target));

    if (retryTargets.length === 0) {
      this.retryContext = null;
      this.setNotice({
        tone: "warning",
        text: "再送信対象の投稿先が見つかりませんでした（設定から削除された可能性があります）。",
      });
      return;
    }

    this.setNotice(null);

    const convertSettings = this.settings.imageConvert;
    let preparedMedia = null;
    if (context.files.length > 0 && convertSettings.format !== "none") {
      this.isConvertingMedia = true;
      this.mediaConvertProgress = {
        currentIndex: 1,
        totalCount: context.files.length,
        fileName: context.files[0].name,
        percent: 0,
      };
      const controller = new AbortController();
      this.mediaConvertAbortController = controller;

      try {
        preparedMedia = await imageConverterService.prepareBatch(
          context.files,
          convertSettings,
          {
            onProgress: (progress) => {
              this.mediaConvertProgress = progress;
            },
            signal: controller.signal,
          },
        );
      } catch (error: unknown) {
        if (isImageConvertAbortError(error)) {
          this.setNotice({
            tone: "info",
            text: "画像変換をキャンセルしました（再送信は行われていません）。",
          });
        } else {
          this.setNotice({
            tone: "warning",
            text:
              error instanceof Error
                ? `画像変換に失敗しました: ${error.message}`
                : "画像変換中にエラーが発生しました。",
          });
        }
        return;
      } finally {
        if (this.mediaConvertAbortController === controller) {
          this.mediaConvertAbortController = null;
        }
        this.isConvertingMedia = false;
        this.mediaConvertProgress = null;
      }
    }

    this.isDispatching = true;

    try {
      const retryResults = preparedMedia
        ? await postDispatcherService.dispatchSelectedPrepared(
            retryTargets,
            context.text,
            preparedMedia,
            convertSettings,
          )
        : await postDispatcherService.dispatchSelected(retryTargets, {
            text: context.text,
            files: context.files,
          });

      // 既存の最新結果へ再送信結果を取り込む
      const retryMap = new Map(
        retryResults.map((result) => [result.targetId, result]),
      );
      const mergedResults = this.latestResults
        ? this.latestResults.map((item) => retryMap.get(item.targetId) ?? item)
        : retryResults;
      this.latestResults = mergedResults;

      await storageService.savePostHistory({
        text: context.text,
        fileNames: context.files.map((file) => file.name),
        filterStatus: context.filterStatus,
        filterReason: context.filterReason,
        results: retryResults,
      });
      await this.refreshPostHistory();

      const stillFailedIds = mergedResults
        .filter((item) => !item.ok)
        .map((item) => item.targetId);

      if (stillFailedIds.length === 0) {
        this.retryContext = null;
        await this.resetComposerAndDraft();
        this.pendingSubmission = null;
        this.filterError = null;
        this.setNotice({
          tone: "success",
          text: "失敗していた投稿先への再送信がすべて完了しました。",
        });
      } else {
        this.retryContext = {
          ...context,
          failedTargetIds: stillFailedIds,
        };
        const retriedOkCount = retryResults.filter((item) => item.ok).length;
        this.setNotice({
          tone: "warning",
          text:
            retriedOkCount > 0
              ? `${retriedOkCount} 件の再送信に成功しましたが、残り ${stillFailedIds.length} 件が失敗しています。下書きは保持されています。`
              : `${stillFailedIds.length} 件の再送信に失敗しました。下書きはそのまま保持されています。`,
        });
      }
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? error.message
            : "再送信中に予期しないエラーが発生しました。",
      });
    } finally {
      this.isDispatching = false;
    }
  };

  /** 投稿履歴の折りたたみ・全件表示を切り替える。 */
  toggleShowAllHistory = (): void => {
    this.showAllHistory = !this.showAllHistory;
  };

  /**
   * 投稿履歴の本文をクリップボードへコピーする。
   * @param id コピー対象の履歴ID
   */
  handleCopyHistoryText = async (id: string): Promise<void> => {
    const target = this.postHistory.find((item) => item.id === id);
    if (
      !target ||
      !target.text ||
      typeof navigator === "undefined" ||
      !navigator.clipboard
    ) {
      return;
    }

    try {
      await navigator.clipboard.writeText(target.text);
      this.copiedHistoryId = id;
      if (this.historyCopyResetTimer !== null) {
        clearTimeout(this.historyCopyResetTimer);
      }
      this.historyCopyResetTimer = setTimeout(() => {
        if (this.copiedHistoryId === id) {
          this.copiedHistoryId = null;
        }
        this.historyCopyResetTimer = null;
      }, 1600);
    } catch {
      // クリップボード権限拒否時は無視する
    }
  };

  /**
   * 投稿履歴の本文を投稿欄へ再利用（読み込み）する。
   * 現在の下書きが存在する場合は上書き確認ダイアログを表示する。
   * @param id 再利用対象の履歴ID
   */
  handleReuseHistoryText = (id: string): void => {
    const target = this.postHistory.find((item) => item.id === id);
    if (!target || !target.text) {
      return;
    }
    this.loadTextIntoComposerWithConfirm(
      target.text,
      "投稿履歴の本文を投稿欄へ読み込みました。",
    );
  };

  /** 投稿履歴の全件削除前に確認ダイアログを表示する。 */
  handleRequestClearPostHistory = (): void => {
    this.confirmDialog = {
      title: "投稿履歴をすべて削除しますか？",
      message: `保存されている ${this.postHistory.length} 件の投稿履歴を削除します（SNS上に投稿済みの内容は消えません）。`,
      details: [],
      confirmLabel: "履歴を削除する",
      tone: "danger",
      onConfirm: () => {
        this.confirmDialog = null;
        void (async () => {
          try {
            await storageService.clearPostHistory();
            await this.refreshPostHistory();
            this.showAllHistory = false;
            this.setNotice({
              tone: "info",
              text: "投稿履歴をすべて削除しました。",
            });
          } catch (error: unknown) {
            this.setNotice({
              tone: "warning",
              text:
                error instanceof Error
                  ? `投稿履歴の削除に失敗しました: ${error.message}`
                  : "投稿履歴の削除に失敗しました。",
            });
          }
        })();
      },
    };
  };

  /** 非公開ログの検索・絞り込み条件をクリアする。 */
  handleClearPrivateLogFilter = (): void => {
    this.privateLogQuery = "";
    this.privateLogFilter = "all";
  };

  /** 非公開ログの種別フィルタを切り替える。 */
  handleChangePrivateLogFilter = (mode: PrivateLogFilterMode): void => {
    this.privateLogFilter = mode;
  };

  /** 非公開ログ一覧を JSONL 形式でエクスポートする。 */
  handleExportPrivateLogs = (): void => {
    storageService.exportPrivateLogsAsJsonl(this.privateLogs);
  };

  /**
   * JSONL ファイルから非公開ログを取り込み、重複スキップ付きで IndexedDB へ追加する。
   * @param file 選択された `.jsonl` ファイル
   */
  handleImportPrivateLogs = async (file: File): Promise<void> => {
    try {
      const content = await file.text();
      const result = await storageService.importPrivateLogsFromJsonl(content);
      await this.refreshPrivateLogs();

      if (result.importedCount === 0 && result.skippedCount === 0) {
        this.setNotice({
          tone: "warning",
          text:
            result.invalidLines > 0
              ? `取り込める有効なログが見つかりませんでした（形式不正 ${result.invalidLines} 行）。`
              : "ファイル内に取り込める非公開ログがありませんでした。",
        });
        return;
      }

      const details: string[] = [`${result.importedCount} 件を取り込み`];
      if (result.skippedCount > 0) {
        details.push(`重複 ${result.skippedCount} 件スキップ`);
      }
      if (result.invalidLines > 0) {
        details.push(`形式不正 ${result.invalidLines} 行無視`);
      }
      this.setNotice({
        tone: "success",
        text: `JSONL インポート完了（${details.join("・")}）。`,
      });
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `JSONL インポートに失敗しました: ${error.message}`
            : "JSONL ファイルの読み込みに失敗しました。",
      });
    }
  };

  /**
   * 非公開ログの本文を投稿欄へ戻し、再編集・再投稿できるようにする。
   * @param id 対象ログID
   */
  handleRestorePrivateLogToComposer = (id: string): void => {
    const target = this.privateLogs.find((item) => item.id === id);
    if (!target) {
      return;
    }
    this.loadTextIntoComposerWithConfirm(
      target.text,
      "非公開ログの本文を投稿欄へ戻しました（元のログはそのまま残っています）。",
    );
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
   * 指定IDの非公開ログを1件削除し、通知バナーから「元に戻す」操作を提供する。
   * @param id 削除対象のログID
   */
  handleRemovePrivateLog = async (id: string): Promise<void> => {
    const target = this.privateLogs.find((item) => item.id === id);
    if (!target) {
      return;
    }

    const backup: PrivateLogRecord = {
      ...target,
      fileNames: [...target.fileNames],
    };

    try {
      await storageService.removePrivateLog(id);
      await this.refreshPrivateLogs();
      this.setNotice({
        tone: "info",
        text: "非公開ログを 1 件削除しました。",
        actionLabel: "元に戻す",
        onAction: () => {
          this.setNotice(null);
          void (async () => {
            try {
              await storageService.restorePrivateLog(backup);
              await this.refreshPrivateLogs();
              this.setNotice({
                tone: "success",
                text: "削除した非公開ログを元に戻しました。",
              });
            } catch {
              this.setNotice({
                tone: "warning",
                text: "非公開ログの復元に失敗しました。",
              });
            }
          })();
        },
      });
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `非公開ログの削除に失敗しました: ${error.message}`
            : "非公開ログの削除に失敗しました。",
      });
    }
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
          try {
            await storageService.clearPrivateLogs();
            await this.refreshPrivateLogs();
            this.setNotice({
              tone: "info",
              text: "非公開ログをすべて削除しました。",
            });
          } catch (error: unknown) {
            this.setNotice({
              tone: "warning",
              text:
                error instanceof Error
                  ? `非公開ログの削除に失敗しました: ${error.message}`
                  : "非公開ログの削除に失敗しました。",
            });
          }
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

    if (params.get("mastodon_oauth") === "1") {
      return this.completeMastodonOAuthRedirect(params);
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
      this.setNotice({
        tone: "warning",
        text: "Misskey MiAuth のセッション情報が見つかりませんでした。もう一度お試しください。",
      });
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
        this.setNotice({
          tone: "warning",
          text: "Misskey の認可が完了していませんでした（キャンセルされた可能性があります）。",
        });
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
        this.setNotice({
          tone: "success",
          text: `${userLabel} の MiAuth 連携が完了しました！`,
        });
      }
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `MiAuth 連携エラー: ${error.message}`
            : "Misskey MiAuth 連携の確認に失敗しました。",
      });
    }

    if (pending.returnTo === "onboarding") {
      this.onboardingInitialStep = "misskey";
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

  private async completeMastodonOAuthRedirect(
    params: URLSearchParams,
  ): Promise<boolean> {
    const rawPending = sessionStorage.getItem(PENDING_MASTODON_OAUTH_KEY);
    sessionStorage.removeItem(PENDING_MASTODON_OAUTH_KEY);
    cleanCurrentUrlQuery();

    if (!rawPending) {
      this.setNotice({
        tone: "warning",
        text: "Mastodon OAuth のセッション情報が見つかりませんでした。もう一度お試しください。",
      });
      return false;
    }

    let pending: PendingMastodonOAuthSession;
    try {
      pending = JSON.parse(rawPending) as PendingMastodonOAuthSession;
    } catch {
      return false;
    }

    const oauthError = params.get("error");
    const code = params.get("code") ?? "";
    const state = params.get("state") ?? "";

    if (oauthError) {
      const description = params.get("error_description") || oauthError;
      this.setNotice({
        tone: "warning",
        text: `Mastodon の認可がキャンセルまたは拒否されました (${description})`,
      });
    } else if (!code || !state || state !== pending.state) {
      this.setNotice({
        tone: "warning",
        text: "Mastodon OAuth の状態検証に失敗しました。もう一度連携をお試しください。",
      });
    } else {
      try {
        const tokenRes = await mastodonTargetService.exchangeCodeForToken(
          pending.endpoint,
          {
            clientId: pending.clientId,
            clientSecret: pending.clientSecret,
            code,
            redirectUri: pending.redirectUri,
            codeVerifier: pending.codeVerifier,
          },
        );

        const verified = await mastodonTargetService
          .verifyConnection(pending.endpoint, tokenRes.accessToken)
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
              token: tokenRes.accessToken,
              accountHandle: verified?.username ?? target.accountHandle,
              name:
                verified &&
                (target.name === "Mastodon" || target.name.trim() === "")
                  ? verified.instance.title
                  : target.name,
              maxTextLength:
                verified?.instance.maxTextLength ?? target.maxTextLength,
              maxFiles: verified
                ? Math.min(verified.instance.maxFiles, 20)
                : target.maxFiles,
              mastodonSupportedMimeTypes:
                verified?.instance.supportedMimeTypes ??
                target.mastodonSupportedMimeTypes,
              enabled: true,
            };
          }),
        };

        this.settings = nextSettings;
        settingsService.saveSettings(nextSettings);

        const userLabel = verified?.username
          ? `@${verified.username}`
          : "Mastodon";
        this.setNotice({
          tone: "success",
          text: `${userLabel} との Mastodon OAuth 2.0 連携が完了しました！`,
        });
      } catch (error: unknown) {
        this.setNotice({
          tone: "warning",
          text:
            error instanceof Error
              ? `Mastodon OAuth 連携エラー: ${error.message}`
              : "Mastodon OAuth 連携の確認に失敗しました。",
        });
      }
    }

    if (pending.returnTo === "onboarding") {
      this.onboardingInitialStep = "mastodon";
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
      this.setNotice({
        tone: "warning",
        text: errorMsg,
      });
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
      this.setNotice({
        tone: "success",
        text: `${handleLabel} との X OAuth 2.0 連携が完了しました！`,
      });
    }

    if (returnTo === "onboarding") {
      this.onboardingInitialStep = "x";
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
      if (this.draftSaveTimer !== null) {
        clearTimeout(this.draftSaveTimer);
        this.draftSaveTimer = null;
      }
      this.pendingDraftPayload = null;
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
      void storageService.saveDraft(text, []).catch(() => {
        // 下書き保存失敗時は入力操作を妨げない
      });
      this.setNotice({
        tone: "info",
        text: successMessage,
      });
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
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
      this.draftSaveTimer = null;
    }
    if (!this.pendingDraftPayload) {
      return;
    }
    const payload = this.pendingDraftPayload;
    this.pendingDraftPayload = null;
    void storageService.saveDraft(payload.text, payload.files).catch(() => {
      // 下書き保存失敗は画面遷移を妨げない
    });
  };

  private scheduleDraftSave(payload: SendPayload): void {
    this.pendingDraftPayload = payload;
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
    }

    this.draftSaveTimer = setTimeout(() => {
      this.draftSaveTimer = null;
      this.pendingDraftPayload = null;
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
    this.pendingDraftPayload = null;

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
      this.setNotice({
        tone: "warning",
        text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにしてください。",
      });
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

  private syncMissingNgWordPresetsInBackground(): void {
    if (!this.settings.ngWords.enabled) {
      return;
    }
    const missingIds = this.settings.ngWords.subscriptions
      .filter((sub) => sub.enabled && !this.ngWordCaches[sub.id])
      .map((sub) => sub.id);
    if (missingIds.length === 0) {
      return;
    }

    void ngWordService
      .syncSubscriptions(this.settings.ngWords, storageService, missingIds)
      .then(({ caches }) => {
        this.ngWordCaches = caches;
      })
      .catch(() => {
        // 初回オフライン時は静かにスキップし、次回または手動最新化時に取得する
      });
  }

  private async executeDispatch(
    text: string,
    files: File[],
    filterStatus: StoredFilterStatus,
    filterReason?: string,
  ): Promise<void> {
    if (this.isDispatching || this.isConvertingMedia) {
      return;
    }

    this.setNotice(null);

    const convertSettings = this.settings.imageConvert;
    let preparedMedia = null;
    if (files.length > 0 && convertSettings.format !== "none") {
      this.isConvertingMedia = true;
      this.mediaConvertProgress = {
        currentIndex: 1,
        totalCount: files.length,
        fileName: files[0].name,
        percent: 0,
      };
      const controller = new AbortController();
      this.mediaConvertAbortController = controller;

      try {
        preparedMedia = await imageConverterService.prepareBatch(
          files,
          convertSettings,
          {
            onProgress: (progress) => {
              this.mediaConvertProgress = progress;
            },
            signal: controller.signal,
          },
        );
      } catch (error: unknown) {
        if (isImageConvertAbortError(error)) {
          this.setNotice({
            tone: "info",
            text: "画像変換をキャンセルしました（投稿は送信されていません）。",
          });
        } else {
          this.setNotice({
            tone: "warning",
            text:
              error instanceof Error
                ? `画像変換に失敗しました: ${error.message}`
                : "画像変換中にエラーが発生しました。",
          });
        }
        return;
      } finally {
        if (this.mediaConvertAbortController === controller) {
          this.mediaConvertAbortController = null;
        }
        this.isConvertingMedia = false;
        this.mediaConvertProgress = null;
      }
    }

    this.isDispatching = true;

    try {
      const results = preparedMedia
        ? await postDispatcherService.dispatchPrepared(
            this.settings.targets,
            text,
            preparedMedia,
            convertSettings,
          )
        : await postDispatcherService.dispatch(this.settings.targets, {
            text,
            files,
          });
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
      const failedTargetIds = results
        .filter((item) => !item.ok)
        .map((item) => item.targetId);
      const failedCount = failedTargetIds.length;

      if (failedCount === 0 && succeededCount > 0) {
        this.retryContext = null;
        await this.resetComposerAndDraft();
        this.pendingSubmission = null;
        this.filterError = null;
        if (this.filterDecision?.status !== "pass") {
          this.filterDecision = null;
        }

        this.setNotice({
          tone: "success",
          text: `${succeededCount} 件の投稿先へ送信しました。`,
        });
      } else if (succeededCount > 0 && failedCount > 0) {
        // 一部失敗時は下書きと添付原本を保護し、失敗ターゲットのみ再送信できるようにする
        this.retryContext = {
          text,
          files: [...files],
          failedTargetIds,
          filterStatus,
          filterReason,
        };
        this.pendingSubmission = null;
        this.filterError = null;
        if (this.filterDecision?.status !== "pass") {
          this.filterDecision = null;
        }
        this.setNotice({
          tone: "warning",
          text: `${succeededCount} 件成功・${failedCount} 件失敗しました。下書きは保持されており、下の「再送信」から失敗分だけやり直せます。`,
        });
      } else {
        this.retryContext = {
          text,
          files: [...files],
          failedTargetIds,
          filterStatus,
          filterReason,
        };
        this.setNotice({
          tone: "warning",
          text: "すべての投稿先への送信に失敗しました。下書きはそのまま保持されています。",
        });
      }
    } catch (error: unknown) {
      this.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? error.message
            : "投稿ディスパッチ中に予期しないエラーが発生しました。",
      });
    } finally {
      this.isDispatching = false;
    }
  }
}
