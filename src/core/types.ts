/** アプリケーションの主要表示画面種別 */
export type ActiveView = "compose" | "private_logs" | "onboarding";

/** 対応している投稿先SNSの種別 */
export type TargetType = "misskey" | "mastodon" | "x";

/** X（旧Twitter）の投稿連携方式 */
export type XAuthMode = "intent" | "oauth" | "relay";

/** UIカラーテーマ設定 */
export type ThemePreference = "auto" | "light" | "dark";

/** Gemini 4 Hydrogen の思考レベル設定 */
export type AiThinkingLevel = "low" | "medium" | "high";

/** 利用するAI文面フィルタのプロバイダ種別 */
export type AiProviderId =
  "browser-builtin" | "gemini" | "local-gemma" | "none";

/** AI文面フィルタの判定厳格度プリセット */
export type AiFilterStrictness = "relaxed" | "standard" | "strict";

/** 共有NGワード辞書の購読エントリ */
export interface NgWordSubscription {
  /** 購読エントリID */
  id: string;
  /** 表示名 */
  name: string;
  /** 辞書ファイルの取得先URL（rawテキストまたはJSON） */
  url: string;
  /** ライセンス表記（例: `"MIT"` / `"Unlicense"`） */
  license?: string;
  /** この購読リストを有効にするか */
  enabled: boolean;
  /** 既定プリセット由来かどうか */
  isPreset?: boolean;
}

/** LocalStorage へ保存するNGワードフィルタ設定 */
export interface NgWordSettings {
  /** 前段ローカルNGワードフィルタを有効にするか（既定: `true`） */
  enabled: boolean;
  /** 購読中の公開辞書リスト一覧 */
  subscriptions: NgWordSubscription[];
  /** ユーザー独自の追加NGワード一覧 */
  customWords: string[];
  /** 辞書ヒットから除外するホワイトリスト語一覧 */
  excludedWords: string[];
}

/** IndexedDB (`ng_word_lists` ストア) にキャッシュする公開辞書データ */
export interface CachedNgWordList {
  /** 購読エントリID（keyPath） */
  id: string;
  /** 取得元URL */
  url: string;
  /** 正規化前の辞書ワード配列 */
  words: string[];
  /** 最終取得日時（ISO 8601） */
  fetchedAt: string;
  /** 条件付きリクエスト用 ETag */
  etag?: string;
}

/** NGワード照合でヒットした個別箇所情報 */
export interface NgWordMatch {
  /** ヒットした辞書ワード（正規化済み） */
  word: string;
  /** 原文中で該当した部分文字列 */
  matchedText: string;
  /** 原文中の開始位置 */
  start: number;
  /** 原文中の終了位置（排他） */
  end: number;
  /** 該当ワードの由来リスト名一覧 */
  sources: string[];
}

/** NGワードハイライト表示用の分割セグメント */
export interface NgWordHighlightSegment {
  /** 表示テキスト断片 */
  text: string;
  /** NGワードに該当した箇所か */
  matched: boolean;
  /** 該当した辞書ワード */
  word?: string;
}

/** 前段ローカルNGワードフィルタの照合結果 */
export interface NgWordCheckResult {
  /** 1件以上ヒットしたか */
  hit: boolean;
  /** ヒット箇所一覧（原文位置昇順） */
  matches: NgWordMatch[];
  /** 重複除去済みのヒットワード一覧 */
  matchedWords: string[];
  /** 原文をハイライト用に分割したセグメント配列 */
  segments: NgWordHighlightSegment[];
}

/** 送信前の画像変換出力形式 */
export type ImageConvertFormat = "none" | "webp" | "avif";

/** 画像変換時の品質決定方式（`manual`: 固定品質 / `auto`: SSIM 基準自動品質探索） */
export type ImageConvertQualityMode = "manual" | "auto";

/** LocalStorage へ保存する画像変換オプション設定 */
export interface ImageConvertSettings {
  /** 変換先フォーマット（`none`: 無変換 / `webp`: WebP / `avif`: AVIF） */
  format: ImageConvertFormat;
  /** 品質決定モード（`manual`: 手動品質 / `auto`: `ab-av1` 相当 SSIM 自動探索） */
  qualityMode: ImageConvertQualityMode;
  /** 自動品質探索時の目標 SSIM（0.75〜0.99、既定: `0.95`） */
  targetSsim: number;
  /** 自動品質探索時の最大ファイルサイズ上限（KB、`0` で上限なし） */
  maxFileSizeKb: number;
  /** WebP 変換時にロスレス（無劣化）圧縮を行うか */
  webpLossless: boolean;
  /** WebP 非ロスレス時の品質（1〜100） */
  webpQuality: number;
  /** AVIF 変換時の品質（1〜100） */
  avifQuality: number;
  /** AVIF 変換時の速度プリセット（0: 最高圧縮/低速 〜 10: 最速） */
  avifSpeed: number;
}

/** Misskey ノートの公開範囲 */
export type MisskeyVisibility = "public" | "home" | "followers";

/** Mastodon ステータスの公開範囲 */
export type MastodonVisibility = "public" | "unlisted" | "private" | "direct";

/** 投稿先ターゲットの設定情報 */
export interface PostTarget {
  /** ターゲット識別子 */
  id: string;
  /** UI上に表示するターゲット名（例: "Misskey.io", "X"） */
  name: string;
  /** SNS種別 */
  type: TargetType;
  /** アカウントをまとめる任意のグループ名（空欄時は単体表示） */
  group?: string;
  /** Xターゲット時の連携方式（`intent`: 無料Web Intent / `oauth`: Workers OAuth / `relay`: 外部中継URL） */
  xMode?: XAuthMode;
  /** Misskeyターゲット時のノート公開範囲（既定: `public`） */
  misskeyVisibility?: MisskeyVisibility;
  /** Misskeyターゲット時に連合なし（ローカル限定）で投稿するか */
  misskeyLocalOnly?: boolean;
  /** Mastodonターゲット時の公開範囲（既定: `public`） */
  mastodonVisibility?: MastodonVisibility;
  /** Mastodonインスタンスが対応するメディア MIME タイプ一覧（取得済み時） */
  mastodonSupportedMimeTypes?: string[];
  /** Misskey/MastodonインスタンスURL または X外部中継プロキシURL */
  endpoint?: string;
  /** Misskey/Mastodon APIトークン または X外部中継用Bearerトークン */
  token?: string;
  /** OAuth / MiAuth 連携時に取得したユーザー名（表示用） */
  accountHandle?: string;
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
  /** 添付ファイル一覧（上限切り詰め済み・原本保持） */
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
  /** 作成された投稿URLまたは Web Intent URL（取得できた場合） */
  postUrl?: string;
  /** 実際にアップロードした添付ファイル件数 */
  uploadedFileCount: number;
  /** 上限切り詰めが発生した場合の元の添付件数 */
  truncatedFromCount?: number;
  /** 補足案内メッセージ（Web Intent 時の画像手動添付案内など） */
  note?: string;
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

/** Misskey MiAuth のセッション確認結果 */
export interface MisskeyMiAuthResult {
  /** 認可が完了してトークンを取得できたか */
  ok: boolean;
  /** 発行されたアクセストークン */
  token?: string;
  /** 連携したMisskeyユーザー名 */
  username?: string;
  /** 連携したMisskey表示名 */
  name?: string;
}

/** Misskey の URL・トークン接続確認結果 */
export interface MisskeyVerifyResult {
  /** `/api/meta` から取得したメタ情報 */
  meta: MisskeyMeta;
  /** トークン検証ステータス */
  tokenStatus: "none" | "valid" | "valid_no_read_account" | "invalid";
  /** 認証に成功した場合のMisskeyユーザー名 */
  username?: string;
  /** UI表示用の結果サマリーメッセージ */
  message: string;
}

/** Mastodon の `/api/v2/instance`（または `/api/v1/instance`）から取得したインスタンス上限情報 */
export interface MastodonInstanceInfo {
  /** インスタンス名 */
  title: string;
  /** 1投稿あたりの最大文字数 */
  maxTextLength: number;
  /** 1投稿あたりの最大添付ファイル数 */
  maxFiles: number;
  /** 対応メディア MIME タイプ一覧 */
  supportedMimeTypes: string[];
  /** Mastodon バージョン文字列（取得できた場合） */
  version?: string;
}

/** Mastodon 動的アプリ登録 (`POST /api/v1/apps`) のレスポンス結果 */
export interface MastodonAppRegistration {
  /** 発行された OAuth クライアントID */
  clientId: string;
  /** 発行された OAuth クライアントシークレット（返却された場合） */
  clientSecret?: string;
}

/** Mastodon OAuth 2.0 トークン交換結果 */
export interface MastodonTokenResponse {
  /** 発行されたアクセストークン */
  accessToken: string;
  /** トークン種別（通常 `"Bearer"`） */
  tokenType: string;
  /** 付与されたスコープ一覧 */
  scope?: string;
}

/** Mastodon の URL・トークン接続確認結果 */
export interface MastodonVerifyResult {
  /** インスタンスメタ情報 */
  instance: MastodonInstanceInfo;
  /** トークン検証ステータス */
  tokenStatus: "none" | "valid" | "valid_no_read_account" | "invalid";
  /** 認証に成功した場合のユーザー名 */
  username?: string;
  /** インスタンス内のアカウント識別子 */
  acct?: string;
  /** UI表示用の結果サマリーメッセージ */
  message: string;
}

/** Cloudflare Workers 上の X OAuth 2.0 セッション状態 */
export interface XOAuthSessionStatus {
  /** Worker 側に `X_CLIENT_ID` が設定されているか */
  configured: boolean;
  /** 現在のブラウザが X OAuth ログイン済みか */
  connected: boolean;
  /** ログイン済みの X ユーザー名 */
  username?: string;
  /** ログイン済みの X 表示名 */
  name?: string;
  /** セッションに紐づいた投稿先ターゲットID */
  targetId?: string;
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
  /** AIフィルタの判定厳格度プリセット（既定: `standard`） */
  strictness?: AiFilterStrictness;
  /** Gemini 4 Hydrogen の推論レベル（既定: `low`） */
  thinkingLevel?: AiThinkingLevel;
  /** リクエスト中断用の AbortSignal */
  signal?: AbortSignal;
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

/** 非公開ログの JSONL インポート処理結果 */
export interface ImportPrivateLogsResult {
  /** 新規に取り込んだ件数 */
  importedCount: number;
  /** 既存IDと重複していたためスキップした件数 */
  skippedCount: number;
  /** 形式不正のため無視した行数 */
  invalidLines: number;
}

/** LocalStorage へ永続化するアプリ設定一式 */
export interface AppSettings {
  /** 選択中のAIフィルタプロバイダ（`browser-builtin` / `gemini` / `local-gemma` / `none`） */
  aiProvider: AiProviderId;
  /** AIフィルタの判定厳格度プリセット（緩め / 標準 / 厳しめ） */
  aiFilterStrictness: AiFilterStrictness;
  /** Gemini APIキー */
  geminiApiKey: string;
  /** AIフィルタリング用のカスタムプロンプト */
  customPrompt: string;
  /** 送信前AIフィルタを有効にするかどうか */
  enableAiFilter: boolean;
  /** AIフィルタの推論レベル設定（既定: `low`） */
  aiThinkingLevel: AiThinkingLevel;
  /** 前段ローカルNGワード辞書設定 */
  ngWords: NgWordSettings;
  /** 送信前の画像変換オプション設定 */
  imageConvert: ImageConvertSettings;
  /** UIカラーテーマ設定（システム自動 / ライト / ダーク） */
  themePreference: ThemePreference;
  /** ウィザード等の画面遷移アニメーションを抑える（無効化する）か */
  reduceMotion: boolean;
  /** 初回セットアップ（オンボーディング）を完了またはスキップ済みか */
  setupCompleted: boolean;
  /** 投稿先ターゲット一覧 */
  targets: PostTarget[];
}

/** `navigator.storage.estimate()` によるブラウザストレージ使用量診断結果 */
export interface StorageUsageEstimate {
  /** `navigator.storage.estimate()` が利用可能かどうか */
  supported: boolean;
  /** 現在の推定使用量（バイト） */
  usageBytes?: number;
  /** ブラウザが割り当て可能な推定クォータ（バイト） */
  quotaBytes?: number;
  /** IndexedDB の推定使用量（取得可能な環境のみ） */
  indexedDbBytes?: number;
  /** Cache Storage の推定使用量（取得可能な環境のみ） */
  cachesBytes?: number;
}

/** メイン画面に表示する未設定項目・構成不備の案内情報 */
export interface SetupIssue {
  /** 識別キー */
  id: string;
  /** ユーザーへ提示する具体的な案内文 */
  message: string;
  /** 重要度 */
  severity: "warning" | "info";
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
