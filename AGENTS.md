# AGENTS.md — poto (Poto Or Tuck Off)

## 1. 共通規約の参照（作業開始前に必読）

本リポジトリでは、ワークスペース先頭の共通フォルダ `ankred-handler-one`（並列パス `../ankred-handler-one/`）の以下ルールを適用する。
※個別ルールと競合する場合は、本ファイルおよび本リポジトリ内の仕様書を優先する。

- 行動・運用ルール: [`../ankred-handler-one/COMMON_AGENTS.md`](../ankred-handler-one/COMMON_AGENTS.md)
- 共通コーディング規約: [`../ankred-handler-one/standards/common.md`](../ankred-handler-one/standards/common.md)
- 適用スタック規約:
  - [`../ankred-handler-one/standards/stack-svelte-ts.md`](../ankred-handler-one/standards/stack-svelte-ts.md)

※単体リポジトリのみを開いており `../ankred-handler-one/` が存在しない場合は、本ファイルと [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md) に従って作業すること。

## 2. プロジェクト概要・固有ドキュメント

**poto** (_Poto Or Tuck Off_) は、SNS 投稿前の AI 文面フィルタリングと AVIF 維持のマルチポスト（Misskey / X）を行う個人向け PWA（Svelte 5 + TypeScript + Vite + Bun）。

- 仕様書: [`README.md`](./README.md) / [`README/DESIGN.md`](./README/DESIGN.md)
- 固有コーディング規約: [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md)

## 3. リポジトリ固有の境界制約

- **`src/components/Send.svelte` の疎結合維持**:
  - `Send.svelte` 内に SNS API 呼び出し、Gemini API 呼び出し、IndexedDB 永続化ロジックを直接書かないこと。
  - ファイル上限は `maxFiles` prop（デフォルト `20`）で制御し、投稿先ごとの上限差は親・状態層で処理すること。
- **AVIF の再エンコード禁止**:
  - Misskey へのアップロード時、添付された `.avif` を Canvas 等で PNG/JPEG へ変換せず、元の `File` / `Blob` をそのまま `FormData` で送信すること。
- **上限超過時の明示的確認**:
  - 投稿先の `maxFiles` を超えるファイルがある場合は無言で切り捨てず、確認ダイアログでユーザー承認を得た後に `files.slice(0, target.maxFiles)` で切り詰めること。
- **AI モデル指定**:
  - フィルタリングには `@google/genai` SDK 経由で `gemini-4-hydrogen` を使用し、構造化出力（JSON Schema）で確実にパース可能なレスポンスを得ること。
- **不採用文面の保護**:
  - `drop` 判定された文面を黙って破棄せず、IndexedDB (`poto-db`) の `private_logs` ストアへ退避できるようにすること。
- **並列送信のエラー耐性**:
  - 複数 SNS への同時投稿には `Promise.allSettled` を使用し、片方の失敗がもう片方の結果表示を潰さないようにすること。
- **Web 標準完結**:
  - Tauri や Electron などのネイティブ専用 API に依存せず、標準 Web API / PWA 仕様のみで完結させること。

## 4. 検証ゲート（完了報告前に必須実行）

コードを変更したら、完了報告前に以下がエラー・警告ゼロで通過することを確認する：

- 型・フォーマットチェック: `bun run check`（CI 同等検証: `bun run check:ci`）
- ユニットテスト: `bun test`
- ビルド検証: `bun run build`
