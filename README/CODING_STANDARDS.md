# poto コーディング規約

本プロジェクトにおけるコード品質・一貫性・保守性を維持し、UIデザインと裏方ロジックの編集を互いに妨げないための規約を定める。

## 適用する共通規約

- 全プロジェクト共通規約: [`../ankred-handler-one/standards/common.md`](../ankred-handler-one/standards/common.md)
- Svelte 5 / TypeScript 規約: [`../ankred-handler-one/standards/stack-svelte-ts.md`](../ankred-handler-one/standards/stack-svelte-ts.md)

---

## 1. ディレクトリ構成と責務の分離

階層が深くなりすぎることを避けつつ、**「裏方（ロジック・状態管理）」と「表側（デザイン・レイアウト）」をディレクトリ単位で明確に分離する。**

### 裏方（ロジック・状態管理）

- `src/core/`: ドメイン型定義（`types.ts`）、IndexedDB・LocalStorage の永続化（`StorageService`, `SettingsService`）、AIフィルタ（`GeminiFilterService`）、および各SNS投稿アダプタ（`src/core/targets/misskey.ts`, `x.ts`）など、UIフレームワーク（Svelte）に依存しない純粋な処理を配置する。
- `src/states/`: Svelte 5 Runes を用いた画面状態・イベントハンドラ・表示用データの算出を担う `.svelte.ts` ファイル群（例: `appState.svelte.ts`, `settingsState.svelte.ts`）。

### 表側（デザイン・レイアウト）

- `src/components/`: 複数の画面や別用途で再利用される汎用UIパーツ（`Send.svelte`, `ConfirmDialog.svelte`, `TargetBar.svelte`, `FilterResult.svelte`, `SettingsModal.svelte` 等）。
- `src/views/`: 画面（ビュー）単位のSvelteコンポーネント（メイン投稿画面、非公開ログ閲覧画面、設定画面等）。
  - 基本は `src/views/` 直下で管理するが、専用パーツが多い画面に限り、画面単位のサブフォルダでまとめてよい。

---

## 2. UIとロジックの分離規約（`.svelte` / `.svelte.ts`）

デザイン調整時にロジックを読み解く負担をなくすため、`.svelte` と `.svelte.ts` の役割を明確に分ける。

- **`.svelte`（表側）は見た目と構造に専念する**:
  - `<script>` ブロックは、`src/states/*.svelte.ts` の読み込み、Props の受け取り、最小限の紐付けのみにとどめる。
  - テンプレート（HTML）内に複雑な条件分岐、配列のフィルタリングや変換、長いインライン処理を書かない。
  - 表示判定や加工済みの値はすべて `.svelte.ts` 側で計算し、テンプレートでは「渡された値を並べる」「操作をハンドラへ渡す」だけのシンプルな構造を保つ。
- **見た目のかたまり単位で分割する**:
  - 1つの `.svelte` ファイルが長くなってきた場合は、入力欄・判定結果カード・添付プレビュー・ダイアログなど、画面上の「見た目のかたまり」単位でコンポーネントを分割し、該当箇所をすぐ探せるようにする。
- **`.svelte.ts`（裏方）にリアクティブな処理を集約する**:
  - 画面の状態（`$state`）、派生データ（`$derived`, `$derived.by`）、副作用（`$effect`）、クリックや入力時のイベントハンドラ、`src/core/` の呼び出しはすべて `.svelte.ts` 側へ集約する。
  - 表側が扱いやすいよう、「送信可能か（`canSubmit`）」「上限超過ターゲット一覧（`overLimitTargets`）」といった意味のある名前でプロパティやメソッドを公開する。

---

## 3. TypeScript・クラス設計・最新記法

- **サービスクラス化**: 関連するデータ操作・通信・永続化処理は用途ごとにクラス（`GeminiFilterService`, `StorageService`, `SettingsService`, `MisskeyTargetService` 等）へ集約し、状態管理やUI層に低レベル処理が漏れ出すのを防ぐ。
- **Svelte 5 Runes 準拠**: 状態管理には `$state`, `$derived`, `$derived.by`, `$effect`, `$props`, `$bindable` を使用する。Svelte 4 のレガシー記法（`export let`, `$:`）は使用しない。Proxyオブジェクトのシリアライズやディープコピーには `$state.snapshot()` および `structuredClone()` を用いる。
- **命名と構造の統一**: 類似する処理（保存 `save*` / 読込 `load*`、追加 `add*` / 削除 `remove*` 等）は同一の命名規則・引数順序・エラーハンドリング構造で統一する。
- **ファイル・Blobの扱い**: Object URL（`URL.createObjectURL`）を生成した場合は、不要になったタイミングやコンポーネント破棄時に必ず `URL.revokeObjectURL` で解放する。

---

## 4. ドキュメンテーション（JSDoc）

- `src/core/` や `src/states/` など裏方のファイルで、外部から呼ばれるクラス・主要メソッド・重要な型定義には日本語で JSDoc（`/** ... */`）を記述する。
- 処理内容が名前や実装から明らかな細かい補助関数や、`.svelte` 側の単純な記述については省略してよい。
- 関数内部のインラインコメントは、処理の意図や制約（AVIF再エンコード禁止の理由、Misskey APIの仕様上の癖、IndexedDBトランザクションの注意点など）を補足する上で真に必要な箇所にのみ絞る。
- Svelteファイル内のマークアップは、必要に応じて責務ごとのセクションコメントで区切る。

---

## 5. CSS・スタイリング規約

- **BeerCSSをベースにしつつ独自CSSを柔軟に使う**:
  - 全体の大枠・ボタン・モーダル／ドロワーなどの基本コンポーネントは BeerCSS のセマンティック要素（`nav`, `main`, `article`, `dialog`, `ul.list` 等）とヘルパークラスを活用する。
  - デザインのこだわりを出したい箇所や、BeerCSS のヘルパークラスを並べすぎると HTML が読みにくくなる箇所は、`<style>` ブロックに独自CSSを記述してよい。
- **コンポーネントの基本挙動はフレームワークに委ねる**: モーダルやドロワーの開閉アニメーション、オーバーレイ、Material 3 のサーフェス階層などは独自実装せず、BeerCSS の標準機能を使う。
- **レイアウト**: グリッドやフレックスボックス内のテキスト省略（`text-overflow: ellipsis`）を正しく機能させるため、可変幅コンテナには `min-width: 0` を適切に付与する。モバイルPWA利用を前提とし、タップ領域とセーフエリア（`viewport-fit=cover`）に配慮する。

---

## 6. 設定ファイルとチェック運用

- プロジェクトルートの設定ファイル乱立を防ぐため、TypeScript 設定は単一の `tsconfig.json` に統合し、外部の Linter / Formatter（ESLint, Biome, Prettier, Stylelint 等）は導入せず Bun 内蔵機能を活用する。
- コミット前に以下のチェックがエラーなく通過することを必須とする。
  - `bun run check`（`svelte-check` / `bun check` / `bun fmt`）
  - `bun run build`

## 7. コミットログ規約

バージョン履歴の自動集計や変更内容の把握を容易にするため、コミットメッセージの先頭には必ず以下のいずれかのプレフィックス（半角コロン＋半角スペース）を付与する。

| プレフィックス | 用途                                                                                                                      | バージョン履歴への掲載 |
| :------------- | :------------------------------------------------------------------------------------------------------------------------ | :--------------------- |
| **`Add: `**    | 新機能・コマンド・モジュール・オプションの追加                                                                            | 掲載する               |
| **`Change: `** | 既存仕様の変更・アルゴリズム改善・設定やUI/出力の調整                                                                     | 掲載する               |
| **`Fix: `**    | バグ・不具合・クラッシュ・誤計算の修正                                                                                    | 掲載する               |
| **`Dev: `**    | バージョン履歴に載せない開発内部のみの変更（リファクタ、ドキュメント整備、開発スクリプト調整、規約追加、CI/設定調整など） | **掲載しない**         |

### 記述例

```text
Add: DSM から重点スポットを自動抽出する detect コマンドを追加
Change: Pass 2 本番 ODM の既定解像度を 25cm/px に変更し分割処理を有効化
Fix: 書き込み途中の破損 PNG を移動してしまう問題を修正
Dev: AGENTS.md とコーディング規約を追加
```

- 原則として feat: / chore: / refactor: などの別表記は使わず、上記4種に固定する。
- 1コミットには1種類の意図をまとめ、プレフィックスの後ろは日本語で簡潔に「何をしたか」を記述する。
