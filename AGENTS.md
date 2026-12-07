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

**poto** (_Poto Or Tuck Off_) は、SNS 投稿前のローカル NG ワード辞書＋AI 文面フィルタリングと、AVIF 維持・SSIM 自動品質最適化対応のマルチポスト（Misskey / Mastodon / X）を行う個人向け PWA（Svelte 5 + TypeScript + Vite + Bun + Cloudflare Workers）。

- 仕様書: [`README.md`](./README.md) / [`README/DESIGN.md`](./README/DESIGN.md)
- 固有コーディング規約: [`README/CODING_STANDARDS.md`](./README/CODING_STANDARDS.md)

## 3. リポジトリ固有の境界制約

- **`src/components/Send.svelte` の疎結合維持**:
  - `Send.svelte` 内に SNS API 呼び出し、AI API 呼び出し、IndexedDB 永続化ロジックを直接書かないこと。
  - ファイル上限は `maxFiles` prop（デフォルト `20`）で制御し、投稿先ごとの上限差は親・状態層で処理すること。
- **AVIF の無変換保護と互換フォールバック**:
  - Misskey および AVIF 対応 Mastodon へのアップロード時は、添付された `.avif`（または AVIF 変換後データ）を再エンコードせずそのまま `FormData` で送信すること。
  - X API 等 AVIF 非対応ターゲット宛てのみ、原本および他ターゲット向け共有データを汚さず別コピーで互換形式（WebP / JPEG）へ自動フォールバックすること。
- **上限超過時の明示的確認**:
  - 投稿先の `maxFiles` を超えるファイルがある場合は無言で切り捨てず、確認ダイアログでユーザー承認を得た後に `files.slice(0, target.maxFiles)` で切り詰めること。
- **AI プロバイダ抽象化と構造化出力**:
  - `src/core/ai/` の `AiFilterProvider` 抽象化（`browser-builtin` / `gemini` (`gemini-4-hydrogen`) / `local-gemma` / `none`）を維持し、構造化出力（JSON Schema）で安全にパースすること。
- **ReDoS / SSRF 対策（動的 `RegExp` 禁止）**:
  - 外部由来の NG ワード文字列を `new RegExp` で動的コンパイルすることを絶対禁止とし、`src/core/filter/ahoCorasick.ts` の Aho-Corasick オートマトン（NFKC＋小文字化）で線形時間照合すること。
  - 購読 URL は `https:` 限定・認証情報付き拒否・ローカル/プライベート IP 拒否・10 秒タイムアウト・ストリーム 2MB 上限・50,000 語 / 128 文字制限を厳守すること。
- **Cloudflare Worker (`/api/x/*`) セキュリティ不変条件**:
  - `worker/index.ts` の `getCookieSecretMaterial` に公開値 `X_CLIENT_ID` へのフォールバックを持たせず、`X_SESSION_SECRET` / `X_CLIENT_SECRET`（最小 16 文字以上）のみ許可し未設定時は HTTP 500 で Fail-Closed とすること。
  - `isSameOriginPost` で `Origin`/`Referer` 厳密一致、`Sec-Fetch-Site === "same-origin"` 限定、およびカスタムヘッダ `X-Poto-Request: 1` を必須検証し、添付サイズ上限（4 枚・単一 5MB・合計 20MB）も Worker 側で強制すること。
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
