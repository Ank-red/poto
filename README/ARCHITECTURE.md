# ARCHITECTURE — poto

> 本ドキュメントは `ank-architecture` により自動生成されます。手動追記は `<!-- manual:start -->` 〜 `<!-- manual:end -->` 内に記載してください。

## 1. 戦区サマリー & レイヤー別モジュール一覧

- 解析対象モジュール数: **47**
- 総行数: **14,142** 行
- 800 行超ファイル数: **0**
- doc 未記載の公開要素数: **0**

| レイヤー     | ファイル                                  | 行数 | 要約                                                                                                |
| :----------- | :---------------------------------------- | ---: | :-------------------------------------------------------------------------------------------------- |
| `src`        | `src/app.d.ts`                            |    7 | —                                                                                                   |
| `src/core`   | `src/core/aiBrowserProvider.ts`           |  418 | —                                                                                                   |
| `src/core`   | `src/core/aiGeminiFilter.ts`              |   51 | —                                                                                                   |
| `src/core`   | `src/core/aiGeminiProvider.ts`            |  268 | `@google/genai` SDK (`gemini-4-helium`) を用いるクラウド AI フィルタプロバイダ実装                  |
| `src/core`   | `src/core/aiLocalGemma.worker.ts`         |  249 | —                                                                                                   |
| `src/core`   | `src/core/aiLocalGemmaProvider.ts`        |  550 | —                                                                                                   |
| `src/core`   | `src/core/aiPromptBuilder.ts`             |  288 | —                                                                                                   |
| `src/core`   | `src/core/aiProviderRegistry.ts`          |  128 | —                                                                                                   |
| `src/core`   | `src/core/aiTypes.ts`                     |   84 | —                                                                                                   |
| `src/core`   | `src/core/appArchiveActions.ts`           |  210 | 非公開ログ・投稿履歴のコピー・JSONL インポート/エクスポート・削除・Undo アクションヘルパー          |
| `src/core`   | `src/core/appAuthFlow.ts`                 |  264 | MiAuth / Mastodon OAuth 2.0 PKCE コールバック復帰フローを処理するヘルパー                           |
| `src/core`   | `src/core/appBootstrap.ts`                |  111 | 起動時の永続化データ復元・OAuth 復帰・未取得 NG ワード辞書プリセット同期ヘルパー                    |
| `src/core`   | `src/core/appDispatchActions.ts`          |  351 | 送信・再送信・画像変換・NGワード／AI判定からの非公開ログ退避フローヘルパー                          |
| `src/core`   | `src/core/appFilterFlow.ts`               |   97 | 送信前の AI 文面フィルタ評価・キャンセル・結果反映フローヘルパー                                    |
| `src/core`   | `src/core/appMediaDispatch.ts`            |   76 | 送信・再送信パイプライン共通の画像変換バッチ実行ヘルパー                                            |
| `src/core`   | `src/core/appSettingsActions.ts`          |   98 | AppState における AI フィルタ・テーマ・ターゲットチップ・設定破棄確認アクションヘルパー             |
| `src/core`   | `src/core/appVmHelpers.ts`                |  370 | AppState 向けのターゲットチップ・フィルタ結果・非公開ログ・投稿履歴 ViewModel 生成ヘルパー          |
| `src/core`   | `src/core/appVmTypes.ts`                  |  172 | AppState の画面表示用 ViewModel 型・通知バナー・確認ダイアログ・再送信コンテキスト定義              |
| `src/core`   | `src/core/filterAhoCorasick.ts`           |  290 | 1語あたりの最大許可文字数（正規化前後ともこの上限を超える長大パターンは無視）                       |
| `src/core`   | `src/core/filterNgWordHelpers.ts`         |  170 | NG ワード辞書サービスのハッシュ計算・タイムアウト付きストリーム読込・ASCII 境界判定ヘルパー         |
| `src/core`   | `src/core/filterNgWordService.ts`         |  668 | 前段ローカル NG ワード辞書フィルタの照合・公開リスト同期・カスタム購読管理サービス                  |
| `src/core`   | `src/core/mediaAutoQualitySearch.ts`      |  212 | —                                                                                                   |
| `src/core`   | `src/core/mediaConverter.ts`              |  755 | —                                                                                                   |
| `src/core`   | `src/core/mediaConverter.worker.ts`       |  205 | —                                                                                                   |
| `src/core`   | `src/core/mediaQualityMetrics.ts`         |  323 | SSIM 算出用の RGBA ピクセルバッファ表現（`ImageData` と互換）                                       |
| `src/core`   | `src/core/mediaTypes.ts`                  |  130 | —                                                                                                   |
| `src/core`   | `src/core/pendingAuthSession.ts`          |  100 | OAuth / MiAuth リダイレクト待機中の sessionStorage セッション情報を安全に保存・消費するヘルパー     |
| `src/core`   | `src/core/storageDraftSync.ts`            |  167 | 下書き永続化バックエンドの最小インターフェース（テスト容易性確保）                                  |
| `src/core`   | `src/core/storageService.ts`              |  741 | —                                                                                                   |
| `src/core`   | `src/core/storageSettings.ts`             |  567 | LocalStorage 上のアプリ設定・投稿先ターゲット定義・設定完了診断を管理するサービス                   |
| `src/core`   | `src/core/storageSettingsNormalize.ts`    |  296 | アプリ設定・投稿先ターゲット・NGワード／画像変換設定の型ガードおよび正規化ヘルパー群                |
| `src/core`   | `src/core/targetDispatcher.ts`            |  260 | —                                                                                                   |
| `src/core`   | `src/core/targetHttp.ts`                  |   68 | SNS ターゲットアダプタ共通の HTTP JSON 安全読込・エラー整形・投稿入力検証ヘルパー                   |
| `src/core`   | `src/core/targetMastodon.ts`              |  683 | Mastodon API 通信・動的アプリ登録 OAuth 2.0 PKCE・HTTP 202 メディアポーリングを提供する投稿アダプタ |
| `src/core`   | `src/core/targetMisskey.ts`               |  478 | Misskey API 通信・MiAuth 認可・AVIF 無変換アップロードを提供する投稿アダプタ                        |
| `src/core`   | `src/core/targetX.ts`                     |  274 | —                                                                                                   |
| `src/core`   | `src/core/themeService.ts`                |   94 | —                                                                                                   |
| `src/core`   | `src/core/types.ts`                       |  447 | アプリ全体で共有するドメイン型・設定スキーマ・投稿結果インターフェース定義                          |
| `src/core`   | `src/core/uiDialogFocus.ts`               |   96 | —                                                                                                   |
| `src`        | `src/main.ts`                             |   17 | —                                                                                                   |
| `src/states` | `src/states/appState.svelte.ts`           |  796 | poto アプリケーション全体の状態・派生データ・各フロー委譲を集約する Svelte 5 Runes 状態クラス       |
| `src/states` | `src/states/featureConfigState.svelte.ts` |  405 | —                                                                                                   |
| `src/states` | `src/states/onboardingState.svelte.ts`    |  752 | 初回セットアップウィザードのステップ進行・接続テスト・OAuth/MiAuth 遷移を管理する状態クラス         |
| `src/states` | `src/states/sendState.svelte.ts`          |  511 | —                                                                                                   |
| `src/states` | `src/states/settingsState.svelte.ts`      |  709 | 設定モーダルの編集ドラフト・未保存検知・接続テスト・OAuth/MiAuth 開始を管理する状態クラス           |
| `root`       | `svelte.config.js`                        |   12 | —                                                                                                   |
| `root`       | `vite.config.ts`                          |  124 | —                                                                                                   |

## 2. モジュール依存関係図

モジュール数が 30 件を超えているため、レイヤー単位に集約して表示しています。

```mermaid
flowchart LR
  n_root["root (2)"]
  n_src["src (2)"]
  n_src_core["src/core (38)"]
  n_src_states["src/states (5)"]
  n_src --> n_src_core
  n_src_states --> n_src_core
```

## 3. 公開型・Discriminated Union・Rust 型カタログ

| 種別        | 型名                             | ファイル                                  | 説明                                                                                        |
| :---------- | :------------------------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------ |
| `interface` | `BrowserAiDownloadProgressEvent` | `src/core/aiBrowserProvider.ts`           | ブラウザ組み込み AI のダウンロード進捗イベント（Chrome Prompt API 準拠）                    |
| `interface` | `BrowserAiMonitor`               | `src/core/aiBrowserProvider.ts`           | ブラウザ組み込み AI のダウンロード監視オブジェクト                                          |
| `interface` | `BrowserAiSession`               | `src/core/aiBrowserProvider.ts`           | ブラウザ組み込み AI のセッションインスタンス抽象                                            |
| `interface` | `BrowserLanguageModelHandle`     | `src/core/aiBrowserProvider.ts`           | ブラウザ組み込み AI API (`LanguageModel` 等) の統一ラッパー                                 |
| `type`      | `BrowserLanguageModelDetector`   | `src/core/aiBrowserProvider.ts`           | 将来 Firefox 等の互換ブラウザ AI API を追加検出するためのディテクタ型                       |
| `interface` | `WebGpuAdapterLike`              | `src/core/aiLocalGemmaProvider.ts`        | WebGPU アダプタの最小インターフェース（テスト用モック注入互換）                             |
| `interface` | `LocalGemmaCapabilityEnv`        | `src/core/aiLocalGemmaProvider.ts`        | 端末スペック・WebGPU 機能検出の入力環境（テスト用モック注入互換）                           |
| `interface` | `LocalGemmaCapabilityResult`     | `src/core/aiLocalGemmaProvider.ts`        | WebGPU / 端末スペック機能検出の結果                                                         |
| `type`      | `AiProviderAvailabilityStatus`   | `src/core/aiTypes.ts`                     | プロバイダの現在利用可否ステータス                                                          |
| `interface` | `AiProviderAvailability`         | `src/core/aiTypes.ts`                     | AIプロバイダごとの利用可否・推奨情報                                                        |
| `interface` | `AiPrepareProgress`              | `src/core/aiTypes.ts`                     | モデルダウンロード・初期化時の進捗通知                                                      |
| `interface` | `AiEvaluateRequest`              | `src/core/aiTypes.ts`                     | 各 AI プロバイダの `evaluate` へ渡す共通リクエスト                                          |
| `interface` | `AiFilterProvider`               | `src/core/aiTypes.ts`                     | すべての AI フィルタプロバイダが実装する共通インターフェース                                |
| `interface` | `ArchiveActionsHost`             | `src/core/appArchiveActions.ts`           | ログ・履歴操作に必要な `AppState` 側の操作インタフェース                                    |
| `interface` | `AuthRedirectHost`               | `src/core/appAuthFlow.ts`                 | OAuth コールバック完了時の復帰先・通知・設定更新コールバック群                              |
| `interface` | `BootstrapHost`                  | `src/core/appBootstrap.ts`                | 起動初期化に必要な `AppState` 側の操作インタフェース                                        |
| `interface` | `DispatchActionsHost`            | `src/core/appDispatchActions.ts`          | 送信パイプライン実行に必要な `AppState` 側の操作インタフェース                              |
| `interface` | `FilterFlowHost`                 | `src/core/appFilterFlow.ts`               | AI フィルタ実行に必要な `AppState` 側の操作インタフェース                                   |
| `interface` | `MediaPrepareHost`               | `src/core/appMediaDispatch.ts`            | 画像変換の状態更新コールバック群                                                            |
| `interface` | `SettingsActionsHost`            | `src/core/appSettingsActions.ts`          | 設定変更アクションに必要な最小ホスト                                                        |
| `type`      | `OnboardingStepId`               | `src/core/appVmTypes.ts`                  | 初回セットアップの各ステップ識別子（全6ステップ）                                           |
| `interface` | `SendPayload`                    | `src/core/appVmTypes.ts`                  | 汎用入力コンポーネント (`Send.svelte`) が親へ通知する入力データ。                           |
| `interface` | `NoticeBanner`                   | `src/core/appVmTypes.ts`                  | 画面上部に表示する通知バナー情報                                                            |
| `interface` | `ConfirmDialogState`             | `src/core/appVmTypes.ts`                  | 確認ダイアログ (`ConfirmDialog.svelte`) の表示状態                                          |
| `interface` | `TargetChipViewModel`            | `src/core/appVmTypes.ts`                  | ターゲットバー表示用の加工済みチップ情報（グループまたは単体アカウント）                    |
| `interface` | `TargetMeterViewModel`           | `src/core/appVmTypes.ts`                  | 投稿画面に表示する有効ターゲット別メーター情報                                              |
| `interface` | `FilterViewModel`                | `src/core/appVmTypes.ts`                  | AI判定結果カード表示用の加工済み情報                                                        |
| `interface` | `PrivateLogViewModel`            | `src/core/appVmTypes.ts`                  | 非公開ログ一覧表示用の加工済みアイテム                                                      |
| `interface` | `PostHistoryViewModel`           | `src/core/appVmTypes.ts`                  | 投稿履歴一覧表示用の加工済みアイテム                                                        |
| `interface` | `RetryDispatchContext`           | `src/core/appVmTypes.ts`                  | 部分失敗時の失敗ターゲット再送信コンテキスト                                                |
| `type`      | `PrivateLogFilterMode`           | `src/core/appVmTypes.ts`                  | 非公開ログの種別フィルタ区分                                                                |
| `interface` | `NormalizedWithMap`              | `src/core/filterAhoCorasick.ts`           | 原文テキストと NFKC＋小文字化済みテキスト間の UTF-16 インデックス対応表                     |
| `interface` | `AhoCorasickMatch`               | `src/core/filterAhoCorasick.ts`           | Aho-Corasick 照合結果（正規化テキスト基準の位置）                                           |
| `interface` | `AhoCorasickOriginalMatch`       | `src/core/filterAhoCorasick.ts`           | Aho-Corasick 照合結果（原文テキスト基準の位置）                                             |
| `interface` | `NgWordSyncItemResult`           | `src/core/filterNgWordService.ts`         | 辞書同期（1購読分）の実行結果                                                               |
| `interface` | `NgWordCacheRepository`          | `src/core/filterNgWordService.ts`         | IndexedDB キャッシュ永続化のための最小インターフェース（テスト容易性確保）                  |
| `interface` | `AutoQualityEncodeParams`        | `src/core/mediaAutoQualitySearch.ts`      | 自動品質探索からエンコーダへ渡されるパラメータ                                              |
| `interface` | `AutoQualitySearchOptions`       | `src/core/mediaAutoQualitySearch.ts`      | 2 段階自動品質探索の実行引数                                                                |
| `interface` | `AutoQualitySearchResult`        | `src/core/mediaAutoQualitySearch.ts`      | 2 段階自動品質探索の実行結果                                                                |
| `interface` | `EncodedImageOutput`             | `src/core/mediaConverter.ts`              | エンコード済み画像出力                                                                      |
| `type`      | `SingleImageEncoder`             | `src/core/mediaConverter.ts`              | カスタムエンコーダ注入インターフェース（テスト用）                                          |
| `interface` | `RgbaImageBuffer`                | `src/core/mediaQualityMetrics.ts`         | SSIM 算出用の RGBA ピクセルバッファ表現（`ImageData` と互換）                               |
| `interface` | `SsimChannelWeights`             | `src/core/mediaQualityMetrics.ts`         | YCbCr 各チャンネルの重み設定                                                                |
| `interface` | `WeightedSsimResult`             | `src/core/mediaQualityMetrics.ts`         | 重み付き YCbCr SSIM 算出結果                                                                |
| `type`      | `ImageConvertSkipReason`         | `src/core/mediaTypes.ts`                  | 画像変換のスキップ（無変換保護）理由                                                        |
| `interface` | `ImageFormatOptionMeta`          | `src/core/mediaTypes.ts`                  | 画像形式ごとの UI 表示ラベル・説明文言・傾向メタデータ                                      |
| `interface` | `ImageConvertProgress`           | `src/core/mediaTypes.ts`                  | 変換進捗コールバックへ渡す進捗情報                                                          |
| `interface` | `PreparedMediaItem`              | `src/core/mediaTypes.ts`                  | 1回の WASM エンコード結果を複数 SNS ターゲット間で再利用するための中間表現。                |
| `interface` | `PendingMiAuthSession`           | `src/core/pendingAuthSession.ts`          | sessionStorage に一時保存する Misskey MiAuth 待機情報                                       |
| `interface` | `PendingMastodonOAuthSession`    | `src/core/pendingAuthSession.ts`          | sessionStorage に一時保存する Mastodon OAuth 2.0 PKCE 待機情報                              |
| `interface` | `DraftPersistenceStore`          | `src/core/storageDraftSync.ts`            | 下書き永続化バックエンドの最小インターフェース（テスト容易性確保）                          |
| `interface` | `DraftSnapshot`                  | `src/core/storageDraftSync.ts`            | 保持中の下書きスナップショット                                                              |
| `interface` | `MastodonServiceOptions`         | `src/core/targetMastodon.ts`              | `MastodonTargetService` の動作オプション（主に 202 ポーリング間隔の調整用）                 |
| `interface` | `ShareCapableNavigator`          | `src/core/targetX.ts`                     | 共有シート呼び出しに必要な `navigator` の最小インターフェース                               |
| `type`      | `XShareOutcome`                  | `src/core/targetX.ts`                     | X への共有を試みた結果                                                                      |
| `type`      | `ActiveView`                     | `src/core/types.ts`                       | アプリケーションの主要表示画面種別                                                          |
| `type`      | `TargetType`                     | `src/core/types.ts`                       | 対応している投稿先SNSの種別                                                                 |
| `type`      | `ThemePreference`                | `src/core/types.ts`                       | UIカラーテーマ設定                                                                          |
| `type`      | `AiThinkingLevel`                | `src/core/types.ts`                       | Gemini 4 Helium (`gemini-4-helium`) の思考レベル設定                                        |
| `type`      | `AiProviderId`                   | `src/core/types.ts`                       | 利用するAI文面フィルタのプロバイダ種別                                                      |
| `type`      | `AiFilterStrictness`             | `src/core/types.ts`                       | AI文面フィルタの判定厳格度プリセット                                                        |
| `interface` | `NgWordSubscription`             | `src/core/types.ts`                       | 共有NGワード辞書の購読エントリ                                                              |
| `interface` | `NgWordSettings`                 | `src/core/types.ts`                       | LocalStorage へ保存するNGワードフィルタ設定                                                 |
| `interface` | `CachedNgWordList`               | `src/core/types.ts`                       | IndexedDB (`ng_word_lists` ストア) にキャッシュする公開辞書データ                           |
| `interface` | `NgWordMatch`                    | `src/core/types.ts`                       | NGワード照合でヒットした個別箇所情報                                                        |
| `interface` | `NgWordHighlightSegment`         | `src/core/types.ts`                       | NGワードハイライト表示用の分割セグメント                                                    |
| `interface` | `NgWordCheckResult`              | `src/core/types.ts`                       | 前段ローカルNGワードフィルタの照合結果                                                      |
| `type`      | `ImageConvertFormat`             | `src/core/types.ts`                       | 送信前の画像変換出力形式                                                                    |
| `type`      | `ImageConvertQualityMode`        | `src/core/types.ts`                       | 画像変換時の品質決定方式（`manual`: 固定品質 / `auto`: SSIM 基準自動品質探索）              |
| `interface` | `ImageConvertSettings`           | `src/core/types.ts`                       | LocalStorage へ保存する画像変換オプション設定                                               |
| `type`      | `MisskeyVisibility`              | `src/core/types.ts`                       | Misskey ノートの公開範囲                                                                    |
| `type`      | `MastodonVisibility`             | `src/core/types.ts`                       | Mastodon ステータスの公開範囲                                                               |
| `interface` | `PostTarget`                     | `src/core/types.ts`                       | 投稿先ターゲットの設定情報                                                                  |
| `interface` | `PostPayload`                    | `src/core/types.ts`                       | 各SNSアダプタへ渡す投稿データ                                                               |
| `interface` | `TargetPostResult`               | `src/core/types.ts`                       | 単一ターゲットへの投稿実行結果                                                              |
| `interface` | `TargetAdapter`                  | `src/core/types.ts`                       | SNSごとの投稿クライアントが実装する共通インターフェース                                     |
| `interface` | `MisskeyMeta`                    | `src/core/types.ts`                       | Misskey の `/api/meta` から取得したインスタンス上限情報                                     |
| `interface` | `MisskeyMiAuthResult`            | `src/core/types.ts`                       | Misskey MiAuth のセッション確認結果                                                         |
| `interface` | `TargetVerifyResult`             | `src/core/types.ts`                       | 各 SNS ターゲットの URL・トークン接続確認結果（ジェネリック共通型）                         |
| `type`      | `MisskeyVerifyResult`            | `src/core/types.ts`                       | Misskey の URL・トークン接続確認結果                                                        |
| `interface` | `MastodonInstanceInfo`           | `src/core/types.ts`                       | Mastodon の `/api/v2/instance`（または `/api/v1/instance`）から取得したインスタンス上限情報 |
| `interface` | `MastodonAppRegistration`        | `src/core/types.ts`                       | Mastodon 動的アプリ登録 (`POST /api/v1/apps`) のレスポンス結果                              |
| `interface` | `MastodonTokenResponse`          | `src/core/types.ts`                       | Mastodon OAuth 2.0 トークン交換結果                                                         |
| `type`      | `MastodonVerifyResult`           | `src/core/types.ts`                       | Mastodon の URL・トークン接続確認結果                                                       |
| `type`      | `FilterStatus`                   | `src/core/types.ts`                       | AI文面フィルタの判定ステータス                                                              |
| `type`      | `StoredFilterStatus`             | `src/core/types.ts`                       | 投稿履歴へ記録するフィルタ判定ステータス（スキップ含む）                                    |
| `interface` | `FilterDecision`                 | `src/core/types.ts`                       | AI文面フィルタの構造化判定結果                                                              |
| `interface` | `FilterRequest`                  | `src/core/types.ts`                       | AI文面フィルタへ渡すリクエスト引数                                                          |
| `interface` | `StoredDraftAttachment`          | `src/core/types.ts`                       | IndexedDB の `drafts` ストアに格納する添付ファイル表現                                      |
| `interface` | `RestoredDraft`                  | `src/core/types.ts`                       | IndexedDB から復元した下書きデータ                                                          |
| `interface` | `PrivateLogRecord`               | `src/core/types.ts`                       | IndexedDB の `private_logs` ストアに保存する非公開ログレコード                              |
| `interface` | `PostHistoryRecord`              | `src/core/types.ts`                       | IndexedDB の `post_history` ストアに保存する投稿履歴レコード                                |
| `interface` | `ImportPrivateLogsResult`        | `src/core/types.ts`                       | 非公開ログの JSONL インポート処理結果                                                       |
| `interface` | `AppSettings`                    | `src/core/types.ts`                       | LocalStorage へ永続化するアプリ設定一式                                                     |
| `interface` | `StorageUsageEstimate`           | `src/core/types.ts`                       | `navigator.storage.estimate()` によるブラウザストレージ使用量診断結果                       |
| `interface` | `SetupIssue`                     | `src/core/types.ts`                       | メイン画面に表示する未設定項目・構成不備の案内情報                                          |
| `interface` | `FileLimitConfirmContent`        | `src/core/types.ts`                       | 添付枚数上限超過時の確認ダイアログ表示内容                                                  |
| `interface` | `ProviderPrepareStatus`          | `src/states/featureConfigState.svelte.ts` | ダウンロード対応プロバイダの進捗表示状態                                                    |
| `interface` | `CheckStatus`                    | `src/states/onboardingState.svelte.ts`    | 接続テスト・検証処理の表示状態                                                              |
| `interface` | `OnboardingStepDef`              | `src/states/onboardingState.svelte.ts`    | ウィザードステップ定義メタ情報                                                              |
| `interface` | `SendProps`                      | `src/states/sendState.svelte.ts`          | 汎用入力コンポーネント (`Send.svelte`) が受け取る Props 定義。                              |
| `interface` | `AttachmentItem`                 | `src/states/sendState.svelte.ts`          | 添付プレビュー表示用のアイテム情報                                                          |
| `interface` | `SendStateOptions`               | `src/states/sendState.svelte.ts`          | `SendState` 初期化・同期オプション                                                          |

## 4. 公開関数・Tauri コマンド仕様一覧

| 種別       | シグネチャ                                                                                                                                                                                         | ファイル                               | 説明                                                                                                                           |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `function` | `export function detectBrowserLanguageModel( targetGlobal: unknown = globalThis, detectors: readonly BrowserLanguageModelDetector[] = BROWSER_AI_DETECTORS, ): BrowserLanguageModelHandle \| null` | `src/core/aiBrowserProvider.ts`        | 実行環境のグローバルオブジェクトから利用可能なブラウザ組み込み LanguageModel API を機能検出する。                              |
| `function` | `export function normalizeBrowserAvailability( rawStatus: string, ): "available" \| "downloadable" \| "downloading" \| "unavailable"`                                                              | `src/core/aiBrowserProvider.ts`        | ブラウザ API ごとの可用性文字列を共通ステータスへ正規化する                                                                    |
| `function` | `export function sanitizeGeminiErrorMessage(message: string): string`                                                                                                                              | `src/core/aiGeminiProvider.ts`         | Gemini API エラーメッセージから API キー（`AIza...` / `key=...` / ヘッダ値等）をマスクし、                                     |
| `function` | `export function describeGeminiResponseIssue(response:`                                                                                                                                            | `src/core/aiGeminiProvider.ts`         | `promptFeedback.blockReason` や `candidates[0].finishReason` を検査し、                                                        |
| `function` | `export async function checkLocalGemmaCapability( env: LocalGemmaCapabilityEnv = readRuntimeCapabilityEnv(), ): Promise<LocalGemmaCapabilityResult>`                                               | `src/core/aiLocalGemmaProvider.ts`     | 現在の端末がローカル LLM (Gemma 4 E2B WebGPU) の実行要件を満たしているか厳格に判定する。                                       |
| `function` | `export function buildFilterSystemPrompt(options?:`                                                                                                                                                | `src/core/aiPromptBuilder.ts`          | 厳格度プリセットおよびカスタム方針を統合したシステムプロンプトを生成する。                                                     |
| `function` | `export function escapePromptDelimiterText(text: string): string`                                                                                                                                  | `src/core/aiPromptBuilder.ts`          | ユーザー入力テキスト内の区切り線（`---`）およびプロンプト境界タグをエスケープ・無害化し、                                      |
| `function` | `export function buildFilterUserPrompt(text: string, fileCount: number): string`                                                                                                                   | `src/core/aiPromptBuilder.ts`          | 判定対象本文と添付件数からユーザープロンプト文字列を構築する。                                                                 |
| `function` | `export function extractJsonObjectString(rawText: string): string`                                                                                                                                 | `src/core/aiPromptBuilder.ts`          | モデル出力文字列から JSON オブジェクト断片を安全に抽出する。                                                                   |
| `function` | `export function parseFilterDecisionJson( rawJson: string, originalText: string, ): FilterDecision`                                                                                                | `src/core/aiPromptBuilder.ts`          | モデルの構造化 JSON 文字列を検証・正規化して `FilterDecision` を返す。                                                         |
| `function` | `export function isFilterAbortError(error: unknown): boolean`                                                                                                                                      | `src/core/aiPromptBuilder.ts`          | AbortController によるユーザー中断エラーかどうかを判定する                                                                     |
| `function` | `export async function copyTextWithFeedback( text: string, id: string, onSetId: (next: string \| null) => void, timerRef:`                                                                         | `src/core/appArchiveActions.ts`        | 指定テキストをクリップボードへコピーし、一定時間フィードバック状態を維持する。                                                 |
| `function` | `export function requestClearPostHistoryAction(host: ArchiveActionsHost): void`                                                                                                                    | `src/core/appArchiveActions.ts`        | 投稿履歴の全件削除確認ダイアログを表示する                                                                                     |
| `function` | `export async function importPrivateLogsAction( file: File, host: ArchiveActionsHost, ): Promise<void>`                                                                                            | `src/core/appArchiveActions.ts`        | JSONL ファイルから非公開ログを重複スキップ付きで取り込む                                                                       |
| `function` | `export async function removePrivateLogAction( id: string, host: ArchiveActionsHost, ): Promise<void>`                                                                                             | `src/core/appArchiveActions.ts`        | 非公開ログを 1 件削除し、通知バナーから「元に戻す」操作を提供する                                                              |
| `function` | `export function requestClearPrivateLogsAction(host: ArchiveActionsHost): void`                                                                                                                    | `src/core/appArchiveActions.ts`        | 非公開ログの全件削除確認ダイアログを表示する                                                                                   |
| `function` | `export async function handleOAuthRedirectFlow( host: AuthRedirectHost, ): Promise<boolean>`                                                                                                       | `src/core/appAuthFlow.ts`              | URL クエリを確認し、MiAuth または Mastodon OAuth コールバックであれば処理を実行する。                                          |
| `function` | `export async function initializeAppState(host: BootstrapHost): Promise<void>`                                                                                                                     | `src/core/appBootstrap.ts`             | アプリ起動時の永続ストレージ要求・IndexedDB 読み込み・OAuth/MiAuth 復帰を実行する。                                            |
| `function` | `export function startDispatchWithLimitCheckAction( host: DispatchActionsHost, text: string, files: File[], filterStatus: StoredFilterStatus,`                                                     | `src/core/appDispatchActions.ts`       | 枚数上限超過を確認した上で並列送信を実行する                                                                                   |
| `function` | `export async function retryFailedTargetsAction( host: DispatchActionsHost, ): Promise<void>`                                                                                                      | `src/core/appDispatchActions.ts`       | 一部失敗した投稿先のみを対象に再送信を実行する                                                                                 |
| `function` | `export async function savePrivateLogAndResetAction( host: DispatchActionsHost, params:`                                                                                                           | `src/core/appDispatchActions.ts`       | 退避対象文面を `private_logs` ストアへ保存し、下書きをリセットする                                                             |
| `function` | `export async function runAiFilterOrDispatchFlow( payload: SendPayload, host: FilterFlowHost, ): Promise<void>`                                                                                    | `src/core/appFilterFlow.ts`            | AI フィルタが実効 ON かつ本文ありの場合に判定を実行し、`pass` ならそのまま送信へ進む。                                         |
| `function` | `export async function prepareMediaBatchForDispatch( files: File[], convertSettings: ImageConvertSettings, cancelMessage: string, host: MediaPrepareHost,`                                         | `src/core/appMediaDispatch.ts`         | 添付ファイルの変換が必要な場合のみ Web Worker + WASM バッチ変換を実行する。                                                    |
| `function` | `export function toggleAiFilterAction(host: SettingsActionsHost): void`                                                                                                                            | `src/core/appSettingsActions.ts`       | ヘッダーからの AI 文面フィルタ ON/OFF 切替                                                                                     |
| `function` | `export function cycleThemeAction(host: SettingsActionsHost): void`                                                                                                                                | `src/core/appSettingsActions.ts`       | ヘッダーからのテーマ循環切替                                                                                                   |
| `function` | `export function toggleTargetChipAction( host: SettingsActionsHost, chip: TargetChipViewModel, ): void`                                                                                            | `src/core/appSettingsActions.ts`       | ターゲットバーのチップ（単体／グループ）ON/OFF 切替                                                                            |
| `function` | `export function requestCloseSettingsAction( host: SettingsActionsHost, isDirty: boolean, ): void`                                                                                                 | `src/core/appSettingsActions.ts`       | 未保存変更がある場合に確認ダイアログを表示して設定モーダルを閉じる                                                             |
| `function` | `export function cleanCurrentUrlQuery(): void`                                                                                                                                                     | `src/core/appVmHelpers.ts`             | 現在 URL のクエリパラメータを履歴から除去する                                                                                  |
| `function` | `export function buildTargetMeters( enabledTargets: readonly PostTarget[], draftText: string, fileCount: number, ): TargetMeterViewModel[]`                                                        | `src/core/appVmHelpers.ts`             | 有効ターゲット別の文字数・添付枚数メーター配列を構築する                                                                       |
| `function` | `export function buildTargetChips( targets: readonly PostTarget[], draftText: string, fileCount: number, ): TargetChipViewModel[]`                                                                 | `src/core/appVmHelpers.ts`             | ターゲットバー表示用のチップ一覧（グループ集約＋単体）を構築する                                                               |
| `function` | `export function buildFilterViewModel(params:`                                                                                                                                                     | `src/core/appVmHelpers.ts`             | AI 判定結果カードの ViewModel を構築する                                                                                       |
| `function` | `export function buildPrivateLogItems( logs: readonly PrivateLogRecord[], queryRaw: string, filterMode: PrivateLogFilterMode, copiedLogId: string \| null,`                                        | `src/core/appVmHelpers.ts`             | 非公開ログ一覧の検索・種別絞り込み済み ViewModel を構築する                                                                    |
| `function` | `export function buildVisibleHistory( history: readonly PostHistoryRecord[], showAll: boolean, copiedHistoryId: string \| null, ): PostHistoryViewModel[]`                                         | `src/core/appVmHelpers.ts`             | 投稿履歴の表示用 ViewModel 配列を構築する                                                                                      |
| `function` | `export function normalizeNgWordText(input: string): string`                                                                                                                                       | `src/core/filterAhoCorasick.ts`        | 照合用の正規化（Unicode NFKC 正規化＋小文字化）を適用する。                                                                    |
| `function` | `export function buildNormalizedIndexMap(original: string): NormalizedWithMap`                                                                                                                     | `src/core/filterAhoCorasick.ts`        | 原文を NFKC + 小文字化しつつ、正規化後の各文字位置が原文のどの範囲に対応するか記録する。                                       |
| `function` | `export function computeDictionaryFingerprint( settings: NgWordSettings, cachedLists: Readonly<Record<string, CachedNgWordList>>, ): string`                                                       | `src/core/filterNgWordHelpers.ts`      | 現在の NG ワード設定とキャッシュ状態から、オートマトン再利用判定用のフィンガープリントを生成する。                             |
| `function` | `export function createFetchTimeoutSignal(timeoutMs: number):`                                                                                                                                     | `src/core/filterNgWordHelpers.ts`      | 辞書フェッチ用のタイムアウト付き `AbortSignal` を生成する。                                                                    |
| `function` | `export async function readResponseTextWithLimit( response: Response, maxBytes: number, ): Promise<string>`                                                                                        | `src/core/filterNgWordHelpers.ts`      | レスポンスボディをバイト数上限付きで UTF-8 テキストとして安全に読み込む。                                                      |
| `function` | `export function isAsciiBoundaryValid( normalizedText: string, start: number, end: number, ): boolean`                                                                                             | `src/core/filterNgWordHelpers.ts`      | ASCII 英数字の NG ワードが前後の英数字と連結していない（単語境界を満たす）かを判定する。                                       |
| `function` | `export function sanitizeWordList(words: readonly string[]): string[]`                                                                                                                             | `src/core/filterNgWordService.ts`      | 単語リストの項目をトリム・空要素除去・文字数上限(128文字)・語数上限(50,000語)・重複排除して整える。                            |
| `function` | `export function parseNgWordListContent(rawContent: string): string[]`                                                                                                                             | `src/core/filterNgWordService.ts`      | 公開辞書テキスト（1行1語・コメント `#` 付き・JSON 配列・`{ words: [] }`・カンマ区切り等）から                                  |
| `function` | `export function parsePastedNgWords(pastedText: string): string[]`                                                                                                                                 | `src/core/filterNgWordService.ts`      | テキスト貼り付け入力（改行・カンマ・スペース区切り）を単語配列へ変換する。                                                     |
| `function` | `export function createDefaultNgWordSettings(): NgWordSettings`                                                                                                                                    | `src/core/filterNgWordService.ts`      | デフォルトの NG ワード設定（既定プリセット全 ON）を生成する。                                                                  |
| `function` | `export async function searchAutoQualityEncode( options: AutoQualitySearchOptions, ): Promise<AutoQualitySearchResult>`                                                                            | `src/core/mediaAutoQualitySearch.ts`   | `ab-av1` に着想を得た 2 段階方式の自動品質／最大サイズ探索を実行する。                                                         |
| `function` | `export function isAnimatedGifBytes(bytes: Uint8Array): boolean`                                                                                                                                   | `src/core/mediaConverter.ts`           | バイナリデータがアニメーション GIF（2フレーム以上）かどうかを GIF87a/89a 仕様に従って判定する。                                |
| `function` | `export function detectImageSkipReason( file:`                                                                                                                                                     | `src/core/mediaConverter.ts`           | 対象ファイルを無変換保護すべきか判定する純粋関数。                                                                             |
| `function` | `export function formatDateStampForFileName(date: Date): string`                                                                                                                                   | `src/core/mediaConverter.ts`           | 日時を `YYYYMMDD_HHmmss` 形式（ローカル時刻）へ整形する                                                                        |
| `function` | `export function buildTargetMediaFileName( targetType: TargetType, extension: string, timestamp: Date, index: number,`                                                                             | `src/core/mediaConverter.ts`           | SNS ターゲット種別・日時・連番・拡張子から標準出力ファイル名を生成する。                                                       |
| `function` | `export function targetRequiresAvifFallback(target: PostTarget): boolean`                                                                                                                          | `src/core/mediaConverter.ts`           | 指定ターゲットが AVIF アップロード非対応かどうかを判定する。                                                                   |
| `function` | `export function isImageConvertAbortError(error: unknown): boolean`                                                                                                                                | `src/core/mediaConverter.ts`           | 画像変換のユーザーキャンセル（AbortError）かどうかを判定する                                                                   |
| `function` | `export function computeWeightedSsim( reference: RgbaImageBuffer, distorted: RgbaImageBuffer, weights: SsimChannelWeights = DEFAULT_SSIM_WEIGHTS, ): WeightedSsimResult`                           | `src/core/mediaQualityMetrics.ts`      | 2枚の同解像度 RGBA 画像について、BT.601 YCbCr 空間上の 8×8 ブロック単位 MSSIM と                                               |
| `function` | `export function downscaleRgbaImage( source: RgbaImageBuffer, maxEdge: number = DEFAULT_PROXY_MAX_EDGE, ): RgbaImageBuffer`                                                                        | `src/core/mediaQualityMetrics.ts`      | 品質探索用に、長辺が `maxEdge`（既定 1024px）を超える RGBA 画像をアスペクト比維持で縮小する。                                  |
| `function` | `export function isSvgFile(file:`                                                                                                                                                                  | `src/core/mediaTypes.ts`               | ファイルが SVG 画像かどうかを判定する                                                                                          |
| `function` | `export function validateImageDimensions(width: number, height: number): void`                                                                                                                     | `src/core/mediaTypes.ts`               | デコード後の画像解像度が安全な上限範囲内かを検証する（Decompression Bomb / OOM 対策）。                                        |
| `function` | `export function createAuthSessionId(): string`                                                                                                                                                    | `src/core/pendingAuthSession.ts`       | 認可フロー用のランダムセッション UUID を生成する。                                                                             |
| `function` | `export function savePendingAuthSession<T>( key: string, payload: T, serviceLabel: string, ): void`                                                                                                | `src/core/pendingAuthSession.ts`       | 認可待機セッションを `sessionStorage` へ保存する。                                                                             |
| `function` | `export function consumePendingAuthSession<T>( key: string, ):`                                                                                                                                    | `src/core/pendingAuthSession.ts`       | 認可待機セッションを `sessionStorage` から読み出して即座に削除する（ワンタイム消費）。                                         |
| `function` | `export function formatStorageBytes(bytes: number): string`                                                                                                                                        | `src/core/storageService.ts`           | バイト数を人間が読みやすい単位（B / KB / MB / GB）へ整形する                                                                   |
| `function` | `export function isProtectedBrowserCacheKey(key: string): boolean`                                                                                                                                 | `src/core/storageService.ts`           | オフライン起動に必要な Workbox プリキャッシュなど、削除から保護すべきキャッシュキーかどうかを判定する。                        |
| `function` | `export function isRecord(value: unknown): value is Record<string, unknown>`                                                                                                                       | `src/core/storageSettingsNormalize.ts` | 値が非 null のレコードオブジェクトかを判定する                                                                                 |
| `function` | `export function sanitizePositiveInt( value: unknown, fallback: number, max?: number, ): number`                                                                                                   | `src/core/storageSettingsNormalize.ts` | 1 以上の有限整数へ正規化し、上限が指定されていればクランプする                                                                 |
| `function` | `export function isThemePreference(value: unknown): value is ThemePreference`                                                                                                                      | `src/core/storageSettingsNormalize.ts` | テーマ設定文字列の型ガード                                                                                                     |
| `function` | `export function isAiThinkingLevel(value: unknown): value is AiThinkingLevel`                                                                                                                      | `src/core/storageSettingsNormalize.ts` | Gemini 推論レベル文字列の型ガード                                                                                              |
| `function` | `export function isAiProviderId(value: unknown): value is AiProviderId`                                                                                                                            | `src/core/storageSettingsNormalize.ts` | AI プロバイダ識別子の型ガード                                                                                                  |
| `function` | `export function isAiFilterStrictness( value: unknown, ): value is AiFilterStrictness`                                                                                                             | `src/core/storageSettingsNormalize.ts` | AI フィルタ厳格度プリセットの型ガード                                                                                          |
| `function` | `export function createDefaultImageConvertSettings(): ImageConvertSettings`                                                                                                                        | `src/core/storageSettingsNormalize.ts` | 画像変換設定の既定値を返す                                                                                                     |
| `function` | `export function normalizeNgWordSettings(raw: unknown): NgWordSettings`                                                                                                                            | `src/core/storageSettingsNormalize.ts` | NG ワードフィルタ設定を正規化する                                                                                              |
| `function` | `export function normalizeImageConvertSettings( raw: unknown, ): ImageConvertSettings`                                                                                                             | `src/core/storageSettingsNormalize.ts` | 画像変換設定を安全な範囲へ正規化する                                                                                           |
| `function` | `export function isMisskeyVisibility( value: unknown, ): value is MisskeyVisibility`                                                                                                               | `src/core/storageSettingsNormalize.ts` | Misskey 公開範囲の型ガード                                                                                                     |
| `function` | `export function isMastodonVisibility( value: unknown, ): value is MastodonVisibility`                                                                                                             | `src/core/storageSettingsNormalize.ts` | Mastodon 公開範囲の型ガード                                                                                                    |
| `function` | `export function defaultTargetName(type: TargetType): string`                                                                                                                                      | `src/core/storageSettingsNormalize.ts` | ターゲット種別ごとの既定表示名を返す                                                                                           |
| `function` | `export function defaultMaxTextLength(type: TargetType): number`                                                                                                                                   | `src/core/storageSettingsNormalize.ts` | ターゲット種別ごとの既定最大文字数を返す                                                                                       |
| `function` | `export function defaultMaxFiles(type: TargetType): number`                                                                                                                                        | `src/core/storageSettingsNormalize.ts` | ターゲット種別ごとの既定最大添付ファイル数を返す                                                                               |
| `function` | `export function sanitizeMimeTypes(value: unknown): string[] \| undefined`                                                                                                                         | `src/core/storageSettingsNormalize.ts` | 対応 MIME タイプ配列を重複排除・長さ制限して正規化する                                                                         |
| `function` | `export async function readJsonSafe<T>(response: Response): Promise<T \| null>`                                                                                                                    | `src/core/targetHttp.ts`               | Response ボディを安全に JSON として読み込む。JSON 以外の応答時は `null` を返す。                                               |
| `function` | `export function extractTargetErrorMessage( detail: string \| undefined, status: number, fallback: string, ): string`                                                                              | `src/core/targetHttp.ts`               | HTTP ステータスとエラー詳細文字列からユーザー向けのエラーメッセージを整形する。                                                |
| `function` | `export function validateTargetPostPayload( target: PostTarget, payload: PostPayload, ): string \| null`                                                                                           | `src/core/targetHttp.ts`               | 投稿先ターゲットとペイロードの共通前提条件（文字数上限・空投稿）を検証する。                                                   |
| `function` | `export function createTargetFailureResult( baseResult: Pick<TargetPostResult, "targetId" \| "targetName" \| "targetType">, errorMessage: string, ): TargetPostResult`                             | `src/core/targetHttp.ts`               | 投稿失敗時の `TargetPostResult` を生成する。                                                                                   |
| `function` | `export function resolveValidatedMiAuthSessionId( params: URLSearchParams, pending:`                                                                                                               | `src/core/targetMisskey.ts`            | Misskey MiAuth コールバックの `session` クエリと `sessionStorage` に保存した `pending.sessionId` を照合する。                  |
| `function` | `export function countXWeightedLength(text: string): number`                                                                                                                                       | `src/core/targetX.ts`                  | X（旧Twitter）の加重文字数仕様（CJK・全角・絵文字は 2 ウェイト、URL は長さに関わらず 23 文字換算）で                           |
| `function` | `export function buildXIntentUrl(text: string): string`                                                                                                                                            | `src/core/targetX.ts`                  | 本文を引き渡した X の投稿画面（公式 Web 画面、スマホでは公式アプリ）の URL を組み立てる。                                      |
| `function` | `export async function shareToX( payload:`                                                                                                                                                         | `src/core/targetX.ts`                  | 端末の共有シート（Web Share API）で本文と画像を X へ渡す。                                                                     |
| `function` | `export function activateModalFocus(dialogEl: HTMLElement): () => void`                                                                                                                            | `src/core/uiDialogFocus.ts`            | モーダルダイアログ開放時のアクセシビリティ制御（開時フォーカス移動・Tab フォーカストラップ・閉時フォーカス復帰）を有効化する。 |

## 5. 品質メトリクス

### 800 行超ファイル警告

- なし（全モジュールが 800 行以下です）

### doc 未記載の公開要素

- なし（全公開要素に doc コメントが記載されています）

<!-- manual:start -->
<!-- ここにリポジトリ固有の設計メモや運用図を追記できます（再生成時に保持されます） -->
<!-- manual:end -->
