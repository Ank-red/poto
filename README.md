# poto

**poto** (_Poto Or Tuck Off_ — 「投稿するか、そっとしまっておくか」) は、SNS投稿前のAI文面フィルタリングと、AVIF画像を維持したままのマルチポスト（Misskey / X）を単一画面で完結させる個人向けPWAです。

- **コンセプト:** 思ったことをそのままSNSへ流すのではなく、必要な情報・進捗はパススルーし、ネガティブや衝動的な独り言は手元の非公開ログへそっと退避させる。
- **基本方針:** ストア審査やネイティブ管理のコストを避けるため標準Web APIベースのPWAとして構築し、入力UI（`Send.svelte`）は他用途にも流用できるよう完全に疎結合な設計とする。

> **使い方・初回セットアップ手順:** 各APIキーの取得方法、Misskey MiAuth・X連携（Web Intent / OAuth 2.0 PKCE / 外部中継）、PWAインストール手順、トラブルシューティングは **[利用マニュアル (README/USAGE.md)](./README/USAGE.md)** を参照してください。

## 技術スタック・構成

| 領域                  | 採用技術                    | 備考                                                    |
| :-------------------- | :-------------------------- | :------------------------------------------------------ |
| **フロントエンド**    | Svelte 5 / TypeScript (Bun) | Runes (`$state`, `$derived`, `$effect`) による状態管理  |
| **UI / スタイリング** | BeerCSS + 独自CSS           | Material 3ベース。読みにくくなる箇所は `<style>` へ分離 |
| **ビルド / PWA**      | Vite + `vite-plugin-pwa`    | Web App Manifest (`short_name: "poto"`), Service Worker |
| **AIフィルタ**        | `@google/genai`             | 使用モデル: `gemini-4-hydrogen`（構造化出力）           |
| **永続化**            | IndexedDB + LocalStorage    | 下書き（Blob含む）・非公開ログ・投稿履歴および各種設定  |

## 機能仕様

### 1. 汎用入力UI（`src/components/Send.svelte`）

- 自動リサイズ対応のテキスト入力欄（PCでは `Ctrl+Enter` / `Cmd+Enter` で送信）。
- 画像・動画の添付に対応（最大20件、ボタン選択・ドラッグ＆ドロップ・クリップボード貼り付け）。
- サムネイルプレビュー・個別削除・件数表示（例: `3 / 20`）。
- 投稿先ごとの制限やAPI/DBロジックを一切持たず、純粋な入力コンポーネントとして振る舞う。

### 2. AI文面フィルタリング（`gemini-4-hydrogen`）

- 入力テキストを構造化出力（JSON Schema）で評価し、以下の3段階で判定する。
  - **`pass`**: 制作進捗・技術メモ・事実共有など。そのまま投稿フローへ進む。
  - **`revise`**: 伝えたい事実はあるがトゲや過剰な自虐が混ざるもの。元の文体・一人称を維持した修正案を提示し、元文面と選択可能にする。
  - **`drop`**: 単なる愚痴・衝動的なネガティブ・文脈のない独り言。SNSへ送信せず「非公開ログへ保存して終了」または「強制投稿」を選択可能にする。
- 判定理由（`reason`）は1文で簡潔に表示する。

### 3. AVIF維持のマルチポストと上限ハンドリング

- **AVIFパススルー（Misskey）**: ドライブ容量を節約するため、添付された `.avif` 画像を再エンコードせず、元の `File` / `Blob` のまま `POST /api/drive/files/create` へアップロードし、`POST /api/notes/create` で投稿する。
- **投稿先ターゲット管理**:
  - Misskeyは登録時に `/api/meta` から最大文字数（`maxNoteTextLength`）を自動取得する。
  - 最大添付枚数はAPIから取得できないため、デフォルト値（X: `20` 枚 / Misskey: `16` 枚）を持たせ、設定画面からインスタンスごとに手動変更可能にする。
- **枚数上限超過時の確認**:
  - 有効な投稿先の `maxFiles` を超えるファイルが添付されている場合、無言で切り捨てず確認ダイアログを表示する。
  - > 「`${target.name}` は画像上限（`${target.maxFiles}`枚）を超えています。先頭 `${target.maxFiles}` 枚だけ添付して投稿しますか？」
  - 承認時のみ `files.slice(0, target.maxFiles)` で切り詰めて各SNSへ並列送信（`Promise.allSettled`）する。
- **X連携アダプタ**: ブラウザ直叩きのCORS・認証制約を考慮し、`src/core/targets/x.ts` へ分離。必要に応じてCloudflare Workers等の中継プロキシURLを設定から指定できる構造とする。

### 4. ローカル永続化（IndexedDB: `poto-db`）

- スマホPWAでのタブ再読み込みやストレージ自動削除を防ぐため、起動時に `navigator.storage?.persist?.()` を呼び出す。
- **`drafts` ストア**: 入力中のテキストおよび添付ファイル（`File` / `Blob`）を自動保存・復元。
- **`private_logs` ストア**: `drop` 判定された文面を日時・判定理由付きで蓄積。JSONL形式でエクスポート可能。
- **`post_history` ストア**: 送信済みログ（本文、送信先ID、成否、タイムスタンプ）。
- **LocalStorage**: `PostTarget[]` 設定、フィルタリング用カスタムプロンプト、APIキー・認証トークン（※個人利用前提）。

## 開発・検証コマンド

コーディング規約の詳細は [README/CODING_STANDARDS.md](./README/CODING_STANDARDS.md) を参照してください。

```bash
# 依存パッケージのインストール
bun install

# 開発サーバー起動
bun run dev

# 型チェック & フォーマット (svelte-check / bun check / bun fmt)
bun run check

# プロダクションビルド
bun run build

# AIコンテキスト用Markdown出力
bun run context
```
