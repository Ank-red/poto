# poto コーディング規約

本ドキュメントは、poto 固有のディレクトリ責務・設計基準・セキュリティ実装規約を定めます。
全プロジェクト共通の規約は `../ankred-handler-one/standards/common.md` および `../ankred-handler-one/standards/stack-svelte-ts.md`（いずれもローカル並列配置時のみ参照）を正本とします。

---

## 1. ディレクトリ構成と責務の分離

階層を浅く保ち、裏方（ロジック・状態管理）と表側（デザイン・レイアウト）をディレクトリ単位で明確に分離する。

### 裏方（ロジック・状態管理）

- `src/core/`: ドメイン型定義（`types.ts`）、IndexedDB・LocalStorage の永続化（`storageService.ts`, `storageSettings.ts`, `storageDraftSync.ts`）、AI フィルタプロバイダ抽象化（`aiProviderRegistry.ts`, `ai*Provider.ts`, `aiLocalGemma.worker.ts`）、Aho-Corasick 前段 NG ワード辞書（`filterAhoCorasick.ts`, `filterNgWordService.ts`）、WASM 画像変換・YCbCr SSIM 自動品質探索（`mediaConverter.ts`, `mediaConverter.worker.ts`, `mediaQualityMetrics.ts`, `mediaAutoQualitySearch.ts`）、および各 SNS 投稿アダプタ（`targetMisskey.ts`, `targetMastodon.ts`, `targetX.ts`, `targetDispatcher.ts`）など、UI フレームワーク（Svelte）に依存しない純粋な処理をフラットに配置する。
- `src/states/`: Svelte 5 Runes を用いた画面状態・イベントハンドラ・表示用データの算出を担う `.svelte.ts` ファイル群（`appState.svelte.ts`, `settingsState.svelte.ts`, `onboardingState.svelte.ts`, `featureConfigState.svelte.ts`, `sendState.svelte.ts`）。

### 表側（デザイン・レイアウト）

- `src/components/`: 複数の画面やアプリ枠で再利用される汎用 UI パーツ（`BarTarget.svelte`, `DialogConfirm.svelte`, `DialogSettings.svelte`, `DialogSettingsGuide.svelte`, `FieldSend.svelte`, `FieldAiFilterSettings.svelte`, `FieldImageConvertSettings.svelte`, `FieldNgWordSettings.svelte`）。
- `src/views/`: 画面（ビュー）単位の Svelte コンポーネントと各画面専用サブコンポーネント（`Compose.svelte`, `Compose*.svelte`, `PrivateLogs.svelte`, `Onboarding.svelte`）。

---

## 2. 固有の実装・設計規約

UI と状態・ロジックの分離、Svelte 5 Runes、`bun --bun` 固定、JSDoc 等の基本原則は共通規約に準拠する。poto 固有の要点は以下のとおり。

- **サービスクラス集約**: 関連する通信・永続化・変換処理は用途ごとのクラス（`GeminiFilterProvider`, `StorageService`, `SettingsService`, `MisskeyTargetService`, `MastodonTargetService`, `XTargetService`, `NgWordService`, `ImageConverterService` 等）へ集約する。
- **`$state.snapshot()` 必須化**: `$state` Proxy を `structuredClone()`・IndexedDB（`put` / `add`）・`postMessage()` 等へ渡す直前は必ず `$state.snapshot()` でプレーン値へ変換する。
- **公開 API の命名**: 状態層は表側が扱いやすいよう、`canSubmit` / `overLimitTargets` のように意味のある名前で公開する。
- **Object URL の解放**: `URL.createObjectURL` で生成した URL は、不要時またはコンポーネント破棄時に必ず `URL.revokeObjectURL` で解放する。
- **固有制約のインラインコメント**: AVIF 再エンコード禁止の理由、Misskey API の仕様上の癖、IndexedDB トランザクションの注意点、CSRF/SSRF 防御の理由など、真に必要な箇所に限定して補足する。

---

## 3. CSS・スタイリング規約

- **BeerCSS v5 標準構成を正とする**:
  - 画面は BeerCSS v5 のセマンティック要素（`nav`, `main`, `article`, `dialog`, `ul.list` 等）と標準ヘルパークラス、および同梱アイコンで組み立てる。独自カラー変数や過剰な独自装飾を上書きしない。
  - `<style>` ブロックは、はみ出し防止（`overflow-x: auto`、`overflow-wrap`）や標準クラスで表現できない機能上必須な最小調整に限定する。
- **基本挙動はフレームワークに委ねる**: モーダルやドロワーの開閉アニメーション、オーバーレイ、Material 3 サーフェス階層は BeerCSS 標準機能を使う。
- **レイアウト・アクセシビリティ**: 可変幅コンテナには `min-width: 0` を適切に付与し、装飾アイコンには `aria-hidden="true"` を付け、モバイル PWA 利用を前提にタップ領域とセーフエリア（`viewport-fit=cover`）に配慮する。

---

## 4. セキュリティ・アルゴリズム規約

- **外部由来 URL のスキーム検証**: SNS 応答から受け取った `postUrl` 等の外部 URL は、保存時・描画時の双方で `http:` / `https:` スキームのみを許可し、`javascript:` 等による Stored / Reflected XSS を防止する。
- **外部由来文字列の動的 `RegExp` 禁止**: NG ワード辞書など外部入力・購読データ由来の文字列から `new RegExp(...)` を生成してはならない。多パターン照合には `src/core/filterAhoCorasick.ts` の Aho-Corasick オートマトン（NFKC＋小文字化）を使用し、線形時間計算量と ReDoS 耐性を保証する。
- **SSRF / DoS 境界防御**: リモート辞書取得では `https:` 限定、リダイレクト先の再検証、ユーザー情報拒否、プライベート/ローカル IP（IPv6 変換レンジ含む）拒否、`AbortSignal.timeout(10_000)`、ストリーム読み取り 2MB 上限、50,000 語・128 文字制限を必ず通す。
- **共有用データの非永続化**: X へ共有する本文・画像（`TargetPostResult.share`）はメモリ上でのみ保持し、投稿履歴（IndexedDB）へ保存しない。Web Share API は利用者の操作（クリック等）の中からのみ呼び出す。

---

## 5. ブランチ運用・検証ゲート・コミット規約

- **ブランチ運用**: `prime` への直接コミット／直接 push を禁止する。変更は `develop` ブランチで統合・検証（並列作業時は `.worktrees/<branch>` で物理分離）し、完成後に `gh pr create --base prime --head develop` で Pull Request を提出する。
- **検証ゲート**: コミット・PR 提出前に `bun run check`・`bun test`・`bun run build`（UI 変更時は `chrome-devtools` MCP による PC 1280px / モバイル 390px の実測確認）をエラー・警告ゼロで通過させる。
- **コミット規約**: 共通規約の 5 種プレフィックス（`Add:` / `Change:` / `Fix:` / `Remove:` / `Dev:`）のみを使用する。前 4 種の 1 行目には関数名・ファイル名・技術用語を書かず、使う人から見た変化を平易な日本語で記述し、裏方変更は `Dev:` とする。
