# poto コーディング規約

本プロジェクトにおけるコード品質・一貫性・保守性を維持し、UI デザインと裏方ロジックの編集を互いに妨げないための規約を定める。

## 適用する共通規約

- 全プロジェクト共通規約: `../ankred-handler-one/standards/common.md`（リポジトリルート基準・ローカル並列配置時のみ参照）
- Svelte 5 / TypeScript 規約: `../ankred-handler-one/standards/stack-svelte-ts.md`（リポジトリルート基準・ローカル並列配置時のみ参照）

---

## 1. ディレクトリ構成と責務の分離

階層が深くなりすぎることを避けつつ、**「裏方（ロジック・状態管理）」と「表側（デザイン・レイアウト）」をディレクトリ単位で明確に分離する。**

### 裏方（ロジック・状態管理・Worker）

- `src/core/`: ドメイン型定義（`types.ts`）、IndexedDB・LocalStorage の永続化（`storage/storageService.ts`, `settingsService.ts`）、AI フィルタプロバイダ抽象化（`ai/providerRegistry.ts`, `ai/providers/*`）、Aho-Corasick 前段 NG ワード辞書（`filter/ahoCorasick.ts`, `ngWordService.ts`）、WASM 画像変換・YCbCr SSIM 自動品質探索（`media/imageConverter.ts`, `imageConvert.worker.ts`, `qualityMetrics.ts`, `autoQualitySearch.ts`）、および各 SNS 投稿アダプタ（`targets/misskey.ts`, `mastodon.ts`, `x.ts`, `dispatcher.ts`）など、UI フレームワーク（Svelte）に依存しない純粋な処理を配置する。
- `src/states/`: Svelte 5 Runes を用いた画面状態・イベントハンドラ・表示用データの算出を担う `.svelte.ts` ファイル群（`appState.svelte.ts`, `settingsState.svelte.ts`, `onboardingState.svelte.ts`, `featureConfigState.svelte.ts`, `sendState.svelte.ts`）。
- `worker/`: Cloudflare Workers エントリポイント（`index.ts`）。X OAuth 2.0 PKCE 認証・HttpOnly Cookie 暗号化・投稿中継を担う。

### 表側（デザイン・レイアウト）

- `src/components/`: 複数の画面や別用途で再利用される汎用 UI パーツ（`Send.svelte`, `ConfirmDialog.svelte`, `TargetBar.svelte`, `FilterResult.svelte`, `NgWordAlert.svelte`, `PostHistoryList.svelte`, `SetupGuideBanner.svelte`, `SettingsModal.svelte`, および設定セクション群 `src/components/settings/`）。
- `src/views/`: 画面（ビュー）単位の Svelte コンポーネント（`ComposeView.svelte`, `PrivateLogsView.svelte`, `OnboardingView.svelte`）。
  - 基本は `src/views/` 直下で管理するが、専用パーツが多い画面に限り、画面単位のサブフォルダでまとめてよい。

---

## 2. UI とロジックの分離規約（`.svelte` / `.svelte.ts`）

デザイン調整時にロジックを読み解く負担をなくすため、`.svelte` と `.svelte.ts` の役割を明確に分ける。

- **`.svelte`（表側）は見た目と構造に専念する**:
  - `<script>` ブロックは、`src/states/*.svelte.ts` の読み込み、Props の受け取り、最小限の紐付けのみにとどめる。
  - テンプレート（HTML）内に複雑な条件分岐、配列のフィルタリングや変換、長いインライン処理を書かない。
  - 表示判定や加工済みの値はすべて `.svelte.ts` 側で計算し、テンプレートでは「渡された値を並べる」「操作をハンドラへ渡す」だけのシンプルな構造を保つ。
- **見た目のかたまり単位で分割する**:
  - 1 つの `.svelte` ファイルが長くなってきた場合は、入力欄・判定結果カード・添付プレビュー・ダイアログなど、画面上の「見た目のかたまり」単位でコンポーネントを分割し、該当箇所をすぐ探せるようにする。
- **`.svelte.ts`（裏方）にリアクティブな処理を集約する**:
  - 画面の状態（`$state`）、派生データ（`$derived`, `$derived.by`）、副作用（`$effect`）、クリックや入力時のイベントハンドラ、`src/core/` の呼び出しはすべて `.svelte.ts` 側へ集約する。
  - 表側が扱いやすいよう、「送信可能か（`canSubmit`）」「上限超過ターゲット一覧（`overLimitTargets`）」といった意味のある名前でプロパティやメソッドを公開する。

---

## 3. TypeScript・クラス設計・最新記法

- **サービスクラス化**: 関連するデータ操作・通信・永続化処理は用途ごとにクラス（`GeminiFilterProvider`, `StorageService`, `SettingsService`, `MisskeyTargetService`, `MastodonTargetService`, `XTargetService`, `NgWordService`, `ImageConverterService` 等）へ集約し、状態管理や UI 層に低レベル処理が漏れ出すのを防ぐ。
- **Svelte 5 Runes と `$state.snapshot()` 必須化**:
  - 状態管理には `$state`, `$derived`, `$derived.by`, `$effect`, `$props`, `$bindable` を使用する。Svelte 4 のレガシー記法（`export let`, `$:`）は使用しない。
  - `$state` でラップされたオブジェクトや配列は実行時に `Proxy` となるため、`structuredClone()`・IndexedDB（`put` / `add`）・`postMessage()` 等へ渡す直前には、**必ず `structuredClone($state.snapshot(target))` のように `$state.snapshot()` でプレーン値へ変換**し、実ブラウザでの `DataCloneError` を防止する。
- **Bun ランタイム固定（`bun --bun`）**:
  - CI を含む Node.js 同居環境で `vite` / `svelte-check` が意図せず Node.js 側で起動するのを防ぐため、フロントエンド系スクリプトは `bun --bun` を付与して実行する。
- **命名と構造の統一**: 類似する処理（保存 `save*` / 読込 `load*`、追加 `add*` / 削除 `remove*` 等）は同一の命名規則・引数順序・エラーハンドリング構造で統一する。
- **ファイル・Blob の扱い**: Object URL（`URL.createObjectURL`）を生成した場合は、不要になったタイミングやコンポーネント破棄時に必ず `URL.revokeObjectURL` で解放する。

---

## 4. ドキュメンテーション（JSDoc）

- `src/core/` や `src/states/` や `worker/` など裏方のファイルで、外部から呼ばれるクラス・主要メソッド・重要な型定義には日本語で JSDoc（`/** ... */`）を記述する。
- 処理内容が名前や実装から明らかな細かい補助関数や、`.svelte` 側の単純な記述については省略してよい。
- 関数内部のインラインコメントは、処理の意図や制約（AVIF 再エンコード禁止の理由、Misskey API の仕様上の癖、IndexedDB トランザクションの注意点、CSRF/SSRF 防御の理由など）を補足する上で真に必要な箇所にのみ絞る。
- Svelte ファイル内のマークアップは、必要に応じて責務ごとのセクションコメントで区切る。

---

## 5. CSS・スタイリング規約

- **BeerCSS をベースにしつつ独自 CSS を柔軟に使う**:
  - 全体の大枠・ボタン・モーダル／ドロワーなどの基本コンポーネントは BeerCSS のセマンティック要素（`nav`, `main`, `article`, `dialog`, `ul.list` 等）とヘルパークラスを活用する。
  - デザインのこだわりを出したい箇所や、BeerCSS のヘルパークラスを並べすぎると HTML が読みにくくなる箇所は、`<style>` ブロックに独自 CSS を記述してよい。
- **コンポーネントの基本挙動はフレームワークに委ねる**: モーダルやドロワーの開閉アニメーション、オーバーレイ、Material 3 のサーフェス階層などは独自実装せず、BeerCSS の標準機能を使う。
- **レイアウト・アクセシビリティ**: グリッドやフレックスボックス内のテキスト省略（`text-overflow: ellipsis`）を正しく機能させるため、可変幅コンテナには `min-width: 0` を適切に付与する。装飾アイコンには `aria-hidden="true"` を付け、モバイル PWA 利用を前提にタップ領域とセーフエリア（`viewport-fit=cover`）に配慮する。

---

## 6. 設定ファイル・ブランチ運用・チェックゲート

- プロジェクトルートの設定ファイル乱立を防ぐため、TypeScript 設定は単一の `tsconfig.json` に統合し、外部の Linter / Formatter（ESLint, Biome, Prettier, Stylelint 等）は導入せず Bun 内蔵機能を活用する。
- `prime` ブランチへの直接コミット／push は禁止し、作業ブランチ（必要に応じて `.worktrees/<branch>`）で開発して Pull Request を提出する。
- PR 提出・完了前に以下がエラー・警告ゼロで通過することを必須とする。
  - `bun run check:ci`（`bun --bun svelte-check` / `bun check --no-script` / `bun fmt --check`）
  - `bun test`
  - `bun run build`
  - UI 変更時: 実ブラウザ（`chrome-devtools` MCP）で PC 1280px / モバイル 390px のレイアウト・テーマ切替・コンソールエラーゼロを確認

---

## 7. セキュリティ・アルゴリズム規約

- **外部由来 URL のスキーム検証**: SNS 応答や中継 API から受け取った `postUrl` 等の外部 URL は、保存時・描画時の双方で `http:` / `https:` スキームのみを許可し、`javascript:` 等による Stored / Reflected XSS を防止する。
- **外部由来文字列の動的 `RegExp` 禁止**: NG ワード辞書など外部入力・購読データ由来の文字列から `new RegExp(...)` を生成してはならない。多パターン照合には `src/core/filter/ahoCorasick.ts` の Aho-Corasick オートマトン（NFKC＋小文字化）を使用し、線形時間計算量と ReDoS 耐性を保証する。
- **SSRF / DoS 境界防御**: リモート辞書取得では `https:` 限定、リダイレクト先の再検証、ユーザー情報拒否、プライベート/ローカル IP（IPv6 変換レンジ含む）拒否、`AbortSignal.timeout(10_000)`、ストリーム読み取り 2MB 上限、50,000 語・128 文字制限を必ず通す。
- **Service Worker の API 除外**: `VitePWA` の Workbox 設定では `/api/*` をナビゲーションフォールバック対象から除外し、X OAuth 認証フロー（`/api/x/auth`, `/api/x/callback`）がキャッシュ済み HTML で横取りされないようにする。
- **Worker Fail-Closed・CSRF 防御**: Cookie 暗号鍵には公開値（`X_CLIENT_ID`）を絶対に使用せず、16 文字以上のシークレット未設定時は HTTP 500 で Fail-Closed とする。状態変更 POST は `Origin`/`Referer` 厳密検証＋`Sec-Fetch-Site: same-origin`＋`X-Poto-Request: 1` ヘッダを必須とする。

---

## 8. コミットログ規約

バージョン履歴の自動集計（`ank-changelog` / `ank-release-notes`）を正確に行うため、コミットメッセージの先頭には必ず以下の 5 種のいずれかのプレフィックス（半角コロン＋半角スペース）を付与する。

| プレフィックス | 用途                                                                                                                      | バージョン履歴への掲載 |
| :------------- | :------------------------------------------------------------------------------------------------------------------------ | :--------------------- |
| **`Add: `**    | 新機能・コマンド・モジュール・オプションの追加                                                                            | 掲載する               |
| **`Change: `** | 既存仕様の変更・アルゴリズム改善・設定や UI/出力の調整                                                                    | 掲載する               |
| **`Fix: `**    | バグ・不具合・クラッシュ・リンク切れ・誤計算の修正                                                                        | 掲載する               |
| **`Remove: `** | 不要になった機能・設定・ファイル・互換レイヤーの削除                                                                      | 掲載する               |
| **`Dev: `**    | バージョン履歴に載せない開発内部のみの変更（リファクタ、ドキュメント整備、開発スクリプト調整、規約追加、CI/設定調整など） | **掲載しない**         |

### 記述例

```text
Add: ab-av1 相当の YCbCr SSIM 自動品質探索と最大サイズ調整機能を実装
Change: 既存設定の読み込み速度を改善
Fix: Cloudflare Worker の Cookie 秘密鍵フォールバックを廃止し Fail-Closed 化
Remove: 旧コンテキスト出力スクリプトを廃止
Dev: PR 検証 CI と自動プレリリースワークフローを整備
```

- 原則として `feat:` / `chore:` / `refactor:` などの別表記は使わず、上記 5 種に固定する。
- 1 コミットには 1 種類の意図をまとめ、プレフィックスの後ろは日本語で簡潔に「何をしたか」を記述する。
