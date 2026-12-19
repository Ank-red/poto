# AGENTS.md — poto (Poto Or Tuck Off)

## 1. 共通規約の参照（作業開始前に必読）

本リポジトリでは、ワークスペース先頭の共通フォルダ `ankred-handler-one`（並列パス `../ankred-handler-one/`）の以下ルールを適用する。
※個別ルールと競合する場合は、本ファイルおよび本リポジトリ内の仕様書を優先する。

- 行動・運用ルール: `../ankred-handler-one/COMMON_AGENTS.md`（ローカル並列配置時のみ参照）
- 共通コーディング規約: `../ankred-handler-one/standards/common.md`（ローカル並列配置時のみ参照）
- 適用スタック規約:
  - `../ankred-handler-one/standards/stack-svelte-ts.md`（ローカル並列配置時のみ参照）

※横断的な仕様変更・共通化が必要な場合はユーザーへ報告すること。単体リポジトリのみを開いており `../ankred-handler-one/` が存在しない場合は、本ファイルと [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md) に従って作業すること。

## 2. ブランチ・Worktree・PR 運用原則

- **`develop` 統合 → `prime` PR 運用**: `prime` ブランチへの直接コミット／直接 push を禁止する。目的別の作業ブランチ（`add/*`, `change/*`, `fix/*`, `remove/*`, `dev/*`）もローカルで `develop` へ統合・push し、完成後に `gh pr create --base prime --head develop` で Pull Request を提出する。
- **Worktree 並列運用**: 同一リポジトリ内で複数ブランチを並列実装する場合は、`.worktrees/<branch>`（`.gitignore` 対象）で物理ディレクトリを分離して作業し、PR 統合後に整理する。
- **司令主導リリースと単一 CI/Release**: バージョン更新（`bun run release <patch|minor|major|pre>`）等のリリース処理は司令（人間）が主導して実施し、`prime` マージ後に単一の `.github/workflows/ci.yml` と `ank-dev ci-release` で検証・タグ作成・GitHub Release 公開・Workers 配備を行う。

## 3. プロジェクト概要・固有ドキュメント

**poto** (_Poto Or Tuck Off_) は、SNS 投稿前のローカル NG ワード辞書＋AI 文面フィルタリングと、AVIF 維持・SSIM 自動品質最適化対応のマルチポスト（Misskey / Mastodon / X）を行う個人向け PWA（Svelte 5 + TypeScript + Vite + Bun + Cloudflare Workers）。

- エンドユーザー向け概要・使い方（アプリ内蔵表示のソース）: [`README.md`](./README.md)
- 利用マニュアル: [`README/USAGE.md`](./README/USAGE.md)
- 開発手順・Worker 設定・リリース運用: [`README/DEVELOPMENT.md`](./README/DEVELOPMENT.md)
- 設計書: [`README/DESIGN.md`](./README/DESIGN.md)
- 固有コーディング規約: [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md)

## 4. リポジトリ固有の境界制約

- **`src/components/FieldSend.svelte` の疎結合維持**:
  - `FieldSend.svelte` 内に SNS API 呼び出し、AI API 呼び出し、IndexedDB 永続化ロジックを直接書かないこと。
  - ファイル上限は `maxFiles` prop（デフォルト `20`）で制御し、投稿先ごとの上限差は親・状態層で処理すること。
- **Svelte 5 `$state.snapshot()` 必須化と `bun --bun` 固定**:
  - `$state` Proxy を `structuredClone()`・IndexedDB・`postMessage()` 等へ渡す直前には、必ず `$state.snapshot()` でプレーン値へ変換すること（実ブラウザでの `DataCloneError` 防止）。
  - `package.json` のフロントエンド系スクリプト（`vite` / `svelte-check` 等）は `bun --bun` を用いて Bun ランタイム固定とすること。
- **AVIF の無変換保護と互換フォールバック**:
  - Misskey および AVIF 対応 Mastodon へのアップロード時は、添付された `.avif`（または AVIF 変換後データ）を再エンコードせずそのまま `FormData` で送信すること。
  - X API 等 AVIF 非対応ターゲット宛てのみ、原本および他ターゲット向け共有データを汚さず別コピーで互換形式（WebP / JPEG）へ自動フォールバックすること。
- **上限超過時の明示的確認**:
  - 投稿先の `maxFiles` を超えるファイルがある場合は無言で切り捨てず、確認ダイアログでユーザー承認を得た後に `files.slice(0, target.maxFiles)` で切り詰めること。
- **AI プロバイダ抽象化と構造化出力**:
  - `src/core/ai*.ts` の `AiFilterProvider` 抽象化（`browser-builtin` / `gemini` (`gemini-4-helium`) / `local-gemma` / `none`）を維持し、構造化出力（JSON Schema）で安全にパースすること。
- **ReDoS / SSRF / XSS 対策（動的 `RegExp` 禁止・外部 URL スキーム検証）**:
  - 外部由来の NG ワード文字列を `new RegExp` で動的コンパイルすることを絶対禁止とし、`src/core/filterAhoCorasick.ts` の Aho-Corasick オートマトン（NFKC＋小文字化）で線形時間照合すること。
  - 購読 URL は `https:` 限定・リダイレクト先検証・認証情報付き拒否・ローカル/プライベート IP（IPv6 変換レンジ含む）拒否・10 秒タイムアウト・ストリーム 2MB 上限・50,000 語 / 128 文字制限を厳守すること。
  - SNS 応答由来の `postUrl` 等は保存時・描画時の双方で `http:` / `https:` スキーム検証を行うこと。
- **X への共有（サーバー処理・Secrets を持たない）**:
  - X の API 連携・認証・投稿中継をサーバー側に持たせず、配信は Cloudflare Workers Static Assets の静的配信のみとすること。
  - X への投稿は利用者の操作から Web Share API（`navigator.share`）で共有し、画像付き共有に非対応の環境では投稿画面（`https://x.com/intent/post`）と画像の保存・コピー補助へ切り替えること。共有用の本文・画像は投稿履歴へ保存しないこと。
- **不採用文面・下書きの保護**:
  - `drop` 判定された文面を黙って破棄せず、IndexedDB (`poto-db`) の `private_logs` ストアへ退避できるようにし、タブ切替時にも執筆中の下書きが消失しないようにすること。
- **並列送信のエラー耐性**:
  - 複数 SNS への同時投稿には `Promise.allSettled` を使用し、片方の失敗がもう片方の結果表示を潰さないようにすること。
- **Web 標準完結**:
  - Tauri や Electron などのネイティブ専用 API に依存せず、標準 Web API / PWA 仕様のみで完結させること。

## 5. コミット規約

コミットメッセージの先頭には次の 5 種の接頭辞のみを使用する（`README/CHANGELOG.md`・リリースノート・アプリ内更新履歴の自動分類に使われる）。

| 接頭辞    | 用途                                                                                       | 履歴・リリースノート |
| :-------- | :----------------------------------------------------------------------------------------- | :------------------- |
| `Add:`    | 機能・画面・オプションの追加                                                               | 掲載する             |
| `Change:` | 既存の仕様・表示・挙動の変更                                                               | 掲載する             |
| `Fix:`    | 不具合の修正                                                                               | 掲載する             |
| `Remove:` | 機能・設定の削除                                                                           | 掲載する             |
| `Dev:`    | 使う人から見た挙動が変わらない変更（テスト・リファクタ・ドキュメント・CI・バージョン更新） | 掲載しない           |

- `Add:` / `Change:` / `Fix:` / `Remove:` の 1 行目には関数名・ファイル名・技術用語を書かず、使う人から見た変化を平易な日本語で書く。技術的な詳細は PR 本文に記載する。
- `Dev:` も後から `git log` で意図が分かる平易な日本語で書く。

## 6. 検証ゲート（完了報告前に必須実行）

コードを変更したら、完了報告前に以下がエラー・警告ゼロで通過することを確認する：

- 型・フォーマットチェック: `bun run check`
- ユニットテスト: `bun test`
- ビルド検証: `bun run build`
- UI 実測検証（UI 変更時）: `chrome-devtools` MCP で実描画・レイアウト崩れ（PC 1280px / モバイル 390px）・テーマ切替・コンソールエラーゼロを確認（利用できない環境ではその旨を PR に明記する）
