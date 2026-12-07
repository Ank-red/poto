import type {
  AiFilterStrictness,
  AiProviderId,
  AiThinkingLevel,
  FilterDecision,
} from "../types";

export type { AiFilterStrictness, AiProviderId };

/** プロバイダの現在利用可否ステータス */
export type AiProviderAvailabilityStatus =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

/** AIプロバイダごとの利用可否・推奨情報 */
export interface AiProviderAvailability {
  /** 利用可否ステータス */
  status: AiProviderAvailabilityStatus;
  /** 利用可否の補足または非対応理由（日本語） */
  reason?: string;
  /** ダウンロード開始にユーザー操作（クリック等）が必要か */
  requiresUserGesture?: boolean;
  /** 実行時に API キー設定が必要か */
  requiresApiKey?: boolean;
  /** 推定モデルダウンロードサイズ（MB・参考値） */
  estimatedSizeMb?: number;
  /** 検出されたランタイム／モデル表示ラベル */
  modelLabel?: string;
  /** モデルがローカルキャッシュ済み（準備完了）か */
  ready?: boolean;
}

/** モデルダウンロード・初期化時の進捗通知 */
export interface AiPrepareProgress {
  /** 進捗率（0〜100） */
  progress: number;
  /** ユーザー向け進捗メッセージ */
  statusText: string;
  /** 読み込み済みバイト数（取得可能な場合） */
  loaded?: number;
  /** 総バイト数（取得可能な場合） */
  total?: number;
  /** 現在処理中のファイル名（取得可能な場合） */
  file?: string;
}

/** 各 AI プロバイダの `evaluate` へ渡す共通リクエスト */
export interface AiEvaluateRequest {
  /** 判定対象の投稿本文 */
  text: string;
  /** 添付メディア件数（文脈判定の補助情報） */
  fileCount: number;
  /** ユーザー任意の追加判定方針 */
  customPrompt?: string;
  /** 判定厳格度プリセット（緩め / 標準 / 厳しめ） */
  strictness?: AiFilterStrictness;
  /** Gemini 等の推論レベル設定 */
  thinkingLevel?: AiThinkingLevel;
  /** クラウド API プロバイダ用の API キー */
  apiKey?: string;
  /** リクエスト中断用の AbortSignal */
  signal?: AbortSignal;
}

/** すべての AI フィルタプロバイダが実装する共通インターフェース */
export interface AiFilterProvider {
  /** プロバイダ識別子 */
  readonly id: AiProviderId;
  /** UI 表示名 */
  readonly label: string;
  /** UI 向け簡潔説明 */
  readonly description: string;
  /** 現在の端末・ブラウザ環境における利用可否を確認する */
  checkAvailability(): Promise<AiProviderAvailability>;
  /** モデルのダウンロード・初期化を実行する（対応プロバイダのみ実装） */
  prepare?(
    onProgress?: (progress: AiPrepareProgress) => void,
    signal?: AbortSignal,
  ): Promise<void>;
  /** 投稿予定テキストを評価し、`pass` / `revise` / `drop` を返す */
  evaluate(request: AiEvaluateRequest): Promise<FilterDecision>;
  /** 確保中のセッションや Worker リソースを解放する */
  dispose?(): void;
}
