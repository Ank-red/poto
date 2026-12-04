/** アプリケーションの主要表示画面種別 */
export type ActiveView = "compose" | "private_logs";

/** 対応している投稿先SNSの種別 */
export type TargetType = "misskey" | "x";

/** 投稿先ターゲットの設定情報 */
export interface PostTarget {
  /** ターゲット識別子 */
  id: string;
  /** UI上に表示するターゲット名（例: "Misskey.io", "X"） */
  name: string;
  /** SNS種別 */
  type: TargetType;
  /** MisskeyインスタンスURL または X中継プロキシURL */
  endpoint?: string;
  /** Misskey APIトークン または X中継用Bearerトークン */
  token?: string;
  /** 1投稿あたりの最大文字数 */
  maxTextLength: number;
  /** 1投稿あたりの最大添付ファイル数 */
  maxFiles: number;
  /** 投稿対象として有効かどうか */
  enabled: boolean;
}

/** 各SNSアダプタへ渡す投稿データ */
export interface PostPayload {
  /** 投稿本文 */
  text: string;
  /** 添付ファイル一覧（上限切り詰め済み・無変換） */
  files: File[];
}

/** 単一ターゲットへの投稿実行結果 */
export interface TargetPostResult {
  /** 対象ターゲットID */
  targetId: string;
  /** 対象ターゲット表示名 */
  targetName: string;
  /** 対象ターゲット種別 */
  targetType: TargetType;
  /** 投稿が成功したかどうか */
  ok: boolean;
  /** 作成された投稿ID（取得できた場合） */
  postId?: string;
  /** 作成された投稿URL（取得できた場合） */
  postUrl?: string;
  /** 実際にアップロードした添付ファイル件数 */
  uploadedFileCount: number;
  /** 上限切り詰めが発生した場合の元の添付件数 */
  truncatedFromCount?: number;
  /** 失敗時のエラーメッセージ */
  error?: string;
}

/** SNSごとの投稿クライアントが実装する共通インターフェース */
export interface TargetAdapter {
  /** このアダプタが担当するターゲット種別 */
  readonly type: TargetType;
  /**
   * 指定ターゲットへテキストおよび添付ファイルを投稿する
   * @param target 投稿先設定
   * @param payload 投稿本文と添付ファイル
   */
  post(target: PostTarget, payload: PostPayload): Promise<TargetPostResult>;
}

/** Misskey の `/api/meta` から取得したインスタンス上限情報 */
export interface MisskeyMeta {
  /** インスタンス名 */
  name: string;
  /** 1ノートあたりの最大文字数 */
  maxNoteTextLength: number;
  /** Misskeyバージョン文字列（取得できた場合） */
  version?: string;
}

/** AI文面フィルタの判定ステータス */
export type FilterStatus = "pass" | "revise" | "drop";

/** 投稿履歴へ記録するフィルタ判定ステータス（スキップ含む） */
export type StoredFilterStatus = FilterStatus | "skipped";

/** AI文面フィルタの構造化判定結果 */
export interface FilterDecision {
  /** 判定区分（通過 / 修正提案 / 非公開退避） */
  status: FilterStatus;
  /** 日本語1文の判定理由 */
  reason: string;
  /** `status === "revise"` のときに提示される修正案 */
  revisedText?: string;
}

/** AI文面フィルタへ渡すリクエスト引数 */
export interface FilterRequest {
  /** Gemini APIキー */
  apiKey: string;
  /** 判定対象の投稿本文 */
  text: string;
  /** 添付メディア件数（文脈判定の補助情報） */
  fileCount: number;
  /** ユーザー任意の追加判定方針 */
  customPrompt?: string;
}

/** IndexedDB の `drafts` ストアに格納する添付ファイル表現 */
export interface StoredDraftAttachment {
  /** 元のファイル名 */
  name: string;
  /** 元のMIMEタイプ（例: `image/avif`） */
  type: string;
  /** 最終更新タイムスタンプ */
  lastModified: number;
  /** 再エンコードなしの元バイナリ（File / Blob） */
  blob: Blob;
}

/** IndexedDB から復元した下書きデータ */
export interface RestoredDraft {
  /** 復元した本文 */
  text: string;
  /** 復元した添付ファイル配列 */
  files: File[];
  /** 最終保存日時（ISO 8601） */
  updatedAt: string;
}

/** IndexedDB の `private_logs` ストアに保存する非公開ログレコード */
export interface PrivateLogRecord {
  /** レコードID */
  id: string;
  /** 退避した本文 */
  text: string;
  /** 退避理由（AIの判定理由または手動退避理由） */
  reason: string;
  /** 退避経路（AIのdrop判定 / 手動退避） */
  status: "drop" | "manual";
  /** 退避時点で添付されていたファイル名一覧 */
  fileNames: string[];
  /** 保存日時（ISO 8601） */
  createdAt: string;
}

/** IndexedDB の `post_history` ストアに保存する投稿履歴レコード */
export interface PostHistoryRecord {
  /** レコードID */
  id: string;
  /** 送信した本文 */
  text: string;
  /** 送信時に添付していたファイル名一覧 */
  fileNames: string[];
  /** 送信時のAIフィルタ判定ステータス */
  filterStatus: StoredFilterStatus;
  /** 送信時のAIフィルタ判定理由 */
  filterReason?: string;
  /** 各投稿先ごとの成否・URL・エラー詳細 */
  results: TargetPostResult[];
  /** 送信日時（ISO 8601） */
  createdAt: string;
}

/** LocalStorage へ永続化するアプリ設定一式 */
export interface AppSettings {
  /** Gemini APIキー */
  geminiApiKey: string;
  /** AIフィルタリング用のカスタムプロンプト */
  customPrompt: string;
  /** 送信前AIフィルタを有効にするかどうか */
  enableAiFilter: boolean;
  /** 投稿先ターゲット一覧 */
  targets: PostTarget[];
}

/** 添付枚数上限超過時の確認ダイアログ表示内容 */
export interface FileLimitConfirmContent {
  /** ダイアログ見出し */
  title: string;
  /** 確認メッセージ本文 */
  message: string;
  /** ターゲットごとの切り詰め内訳 */
  details: string[];
}
