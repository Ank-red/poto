# AGENTS.md — poto プロジェクトルール

## 1. プロジェクト概要

**poto** (_Poto Or Tuck Off_) は、SNS投稿前のAI文面フィルタリングとAVIF維持のマルチポスト（Misskey / X）を行う個人向けPWA（Svelte 5 + TypeScript + Vite + Bun）。

- 仕様書: `README.md`（または `DESIGN.md`）
- コーディング規約: `README/CODING_STANDARDS.md`

作業開始前に必ず上記ファイルを参照し、設計意図と規約を把握すること。

## 2. 厳守すべき設計・コーディング原則

- **表側と裏方の完全分離（フロントエンド）**
  - `.svelte` は見た目と構造に専念させ、複雑なロジックや状態加工を書かない。
  - 状態管理（Svelte 5 Runes: `$state`, `$derived`, `$derived.by`, `$effect`）・イベントハンドラ・サービス呼び出しは `src/states/*.svelte.ts` に集約する。
  - Svelte非依存の純粋な処理・型・IndexedDB・APIクライアントは `src/core/` にサービスクラスとして配置する。
  - スタイリングは BeerCSS をベースにしつつ、読みにくくなる箇所は `<style>` へ独自CSSを書く。
- **`src/components/Send.svelte` の疎結合維持**
  - `Send.svelte` 内に SNS API 呼び出し、Gemini API 呼び出し、IndexedDB 永続化ロジックを直接書かないこと。
  - ファイル上限は `maxFiles` prop（デフォルト `20`）で制御し、投稿先ごとの上限差は親・状態層で処理すること。
- **poto 固有の仕様厳守**
  - **AVIFの再エンコード禁止**: Misskey へのアップロード時、添付された `.avif` を Canvas 等で PNG/JPEG へ変換せず、元の `File` / `Blob` をそのまま `FormData` で送信すること。
  - **上限超過時の明示的確認**: 投稿先の `maxFiles` を超えるファイルがある場合は無言で切り捨てず、確認ダイアログでユーザー承認を得た後に `files.slice(0, target.maxFiles)` で切り詰めること。
  - **AIモデル指定**: フィルタリングには `@google/genai` SDK 経由で `gemini-4-hydrogen` を使用し、構造化出力（JSON Schema）で確実にパース可能なレスポンスを得ること。
  - **不採用文面の保護**: `drop` 判定された文面を黙って破棄せず、IndexedDB (`poto-db`) の `private_logs` ストアへ退避できるようにすること。
  - **並列送信のエラー耐性**: 複数SNSへの同時投稿には `Promise.allSettled` を使用し、片方の失敗がもう片方の結果表示を潰さないようにすること。
- **依存・ツール制約**
  - パッケージ管理・スクリプト実行は `bun` を使用する（`npm` / `yarn` / `pnpm` / Python は使用しない）。
  - Tauri や Electron などのネイティブ専用APIに依存せず、標準 Web API / PWA 仕様のみで完結させること。
  - 外部のLinter/Formatter（ESLint, Biome, Prettier等）を勝手に導入しない。Bun内蔵機能のみを使用する。
  - テストや型チェックを緩めたり、エラー回避のために型を `any` へ逃がしたりしない。
  - **シェル環境**: 開発環境には Windows PowerShell (5.1) が入っておらず、`powershell` コマンドは PowerShell 7+ (`pwsh`) として実行される。コマンド実行時は `pwsh` 前提（`&&` 連結やデフォルトUTF-8等）で記述してよい。

## 3. 検証ゲート（作業完了前の必須チェック）

コードを変更したら、完了報告前に以下を実行してエラー・警告ゼロを確認すること。

- 型・フォーマットチェック: `bun run check`
- ビルド検証: `bun run build`

## 4. コミュニケーション・開発スタイル

- 応答・実装計画・コードコメント（JSDoc含む）はすべて**日本語**で行う。
- 開発者はコードの全行を把握し、納得した上で進める方針を重視している。大規模な変更や新規モジュール作成の前には、必ず実装計画（Implementation Plan）を提示して承認を得ること。
