/** AppState の画面表示用 ViewModel 型・通知バナー・確認ダイアログ・再送信コンテキスト定義 */
import type { StoredFilterStatus, TargetPostResult } from "./types";

/** 初回セットアップの各ステップ識別子（全6ステップ） */
export type OnboardingStepId =
  "ai" | "ngwords" | "misskey" | "mastodon" | "x" | "media";

/**
 * 汎用入力コンポーネント (`Send.svelte`) が親へ通知する入力データ。
 * SNS・AI・永続化の知識を一切持たない疎結合な契約として定義する。
 */
export interface SendPayload {
  /** 入力された本文テキスト */
  text: string;
  /** 添付された原本ファイル一覧（無変換） */
  files: File[];
}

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
  /** 短縮種別ラベル (`MK` / `MD` / `X` / `GRP`) */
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
export interface RetryDispatchContext {
  text: string;
  files: File[];
  failedTargetIds: string[];
  filterStatus: StoredFilterStatus;
  filterReason?: string;
}

/** 非公開ログの種別フィルタ区分 */
export type PrivateLogFilterMode = "all" | "drop" | "manual";
