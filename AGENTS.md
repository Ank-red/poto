# AGENTS.md — poto (Poto Or Tuck Off)

## 1. 共通規約の参照

- `../ankred-handler-one/README/agents.md`（ローカル並列配置時のみ参照）
- `../ankred-handler-one/README/common.md`（ローカル並列配置時のみ参照）
- `../ankred-handler-one/README/web-svelte.md`（ローカル並列配置時のみ参照）

---

## 2. プロジェクト概要とディレクトリ構成

**poto**（_Poto Or Tuck Off_）は、SNS 投稿前のローカル NG ワード辞書＋任意の AI 文面フィルタリング（既定 OFF）と、AVIF 維持・Exif 日時ファイル名設定・SSIM 自動品質最適化対応のマルチポスト（Misskey / Mastodon / X）を行う個人向け PWA です（Svelte 5 + TypeScript + `aquarim` + Vite + Bun + Cloudflare Workers、ライセンス: `GPL-3.0-only`）。

- `README.md`: 利用者向け概要・使い方（アプリ内蔵表示の正本）
- `README/USAGE.md`: 利用マニュアル（各連携セットアップ・トラブルシューティング）
- `src/core/`: ドメイン型定義（`types.ts`）、IndexedDB / LocalStorage 永続化・宣言的スキーマ正規化（`storage*.ts`）、AI フィルタプロバイダ抽象化（`ai*.ts`）、Aho-Corasick 前段 NG ワード辞書（`filter*.ts`）、WASM 画像変換・Exif ローカル日時抽出・YCbCr SSIM 自動品質探索（`media*.ts`）、各 SNS 投稿アダプタ（`target*.ts`）、`aquarim` テーマ・カスタムアイコン管理（`themeService.ts`）
- `src/states/`: Svelte 5 Runes 状態管理（`appState.svelte.ts`, `settingsState.svelte.ts`, `onboardingState.svelte.ts`, `featureConfigState.svelte.ts`, `sendState.svelte.ts`）
- `src/components/`: 汎用 UI 部品（`BarTarget.svelte`, `DialogConfirm.svelte`, `DialogSettings.svelte`, `DialogSettingsGuide.svelte`, `FieldSend.svelte`, `FieldSendLightbox.svelte`, `FieldTargetSettings.svelte`, `FieldAiFilterSettings.svelte`, `FieldImageConvertSettings.svelte`, `FieldNgWordSettings.svelte`）
- `src/views/`: 画面単位コンポーネント（`Compose.svelte`, `Compose*.svelte`, `PrivateLogs.svelte`, `Onboarding.svelte`, `OnboardingTargetSteps.svelte`）

---

## 3. リポジトリ固有の境界制約・セキュリティ不変条件

- **`src/components/FieldSend.svelte` の疎結合維持**: SNS API・AI API・IndexedDB 永続化ロジックを直接書かず、ファイル上限は `maxFiles` prop（既定 `20`）で制御し、投稿先ごとの上限差は親・状態層で処理すること。
- **Svelte 5 `$state.snapshot()` と Object URL 解放**: `$state` Proxy を `structuredClone()`・IndexedDB・`postMessage()` 等へ渡す直前は必ず `$state.snapshot()` でプレーン値へ変換する。`URL.createObjectURL` で生成した URL は不要時に `URL.revokeObjectURL` で解放する。
- **AVIF の無変換保護と互換フォールバック**: Misskey および AVIF 対応 Mastodon へは `.avif` を再エンコードせず `FormData` でそのまま送信し、AVIF 非対応ターゲット宛てのみ別コピーで互換形式（WebP / JPEG）へフォールバックすること。
- **上限超過時の明示的確認**: 投稿先の `maxFiles` を超える添付ファイルは無言で切り捨てず、確認ダイアログで承認を得た後に切り詰めること。
- **AI プロバイダ抽象化と構造化出力**: `AiFilterProvider` 抽象化（`browser-builtin` / `gemini` / `local-gemma` / `none`）を維持し、構造化出力（JSON Schema）で安全にパースすること。
- **ReDoS / SSRF / XSS 対策**:
  - 外部由来の NG ワード文字列を `new RegExp` で動的コンパイルすることを禁止し、`src/core/filterAhoCorasick.ts` の Aho-Corasick オートマトン（NFKC＋小文字化）で線形時間照合すること。
  - リモート辞書購読 URL は `https:` 限定・リダイレクト先再検証・認証情報拒否・ローカル/プライベート IP（IPv6 変換レンジ含む）拒否・10 秒タイムアウト・ストリーム 2MB 上限・50,000 語 / 128 文字制限を厳守すること。
  - SNS 応答由来の `postUrl` 等は保存時・描画時の双方で `http:` / `https:` スキーム検証を行うこと。
- **X への共有（サーバー処理・Secrets なし）**: 配信は Cloudflare Workers Static Assets の静的配信のみとし、X への投稿は Web Share API（非対応時は `https://x.com/intent/post` と画像保存・コピー補助）で行う。共有用の本文・画像は投稿履歴へ保存しないこと。
- **不採用文面・下書き保護と並列送信耐性**: `drop` 判定文面は IndexedDB（`poto-db`）の `private_logs` へ退避可能とし、複数 SNS 同時投稿には `Promise.allSettled` を使用する。Tauri / Electron 等のネイティブ API に依存せず標準 Web API / PWA のみで完結させる。

---

## 4. 検証ゲート

- 整形・設定／CSS 自動ソート: `bun run fmt`
- 静的解析・型・フォーマット検査: `bun run check`
- 単体テスト: `bun test`
- 本番ビルド検証: `bun run build`
- UI 変更時は `chrome-devtools` MCP で PC（`1280×800`）・モバイル（`390×844`）・テーマ切替・コンソールエラー 0 件を実測確認すること。
