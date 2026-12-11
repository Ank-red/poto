# poto — 開発ガイド

本ドキュメントは **poto** (_Poto Or Tuck Off_) のローカル開発、ビルド、Cloudflare Workers 連携、テスト検証、および PR・自動プレリリース運用をまとめた開発者向けガイドです。

---

## 1. 動作要件・初期セットアップ

- **Bun**（最新安定版）
- **Git**
- **Wrangler**（Cloudflare Workers のローカル開発・デプロイ確認時）

```bash
bun install
```

---

## 2. 開発・検証コマンド

フロントエンド関連スクリプトは、Node.js 同居環境（GitHub Actions 等）での設定ファイル読込エラーを防ぐため **`bun --bun`** による Bun ランタイム固定を標準とします。

```bash
# 開発サーバー起動 (bun --bun vite)
bun run dev

# 型・構文チェック & 自動フォーマット (svelte-check / bun check --no-script / bun fmt)
bun run check

# CI 同等検証（書き込みなし: svelte-check / bun check --no-script / bun fmt --check）
bun run check:ci

# ユニットテスト実行
bun test

# プロダクションビルド (bun --bun vite build)
bun run build

# ビルド成果物のローカル確認 (bun --bun vite preview)
bun run preview

# 依存パッケージ更新 (@ankred/toolkit-dev#prime の最新へ追従)
bun run update

# 更新履歴 (README/CHANGELOG.md) 再生成
bun run changelog
```

---

## 3. Cloudflare Workers 配信設定

`poto` は **Cloudflare Workers Static Assets** 構成（`wrangler.toml`）で静的 PWA（`./dist`）のみを `https://poto.ank.red/` から配信します。サーバー側の処理や Secrets は持ちません。

- `wrangler.toml` の主要設定:
  - `[assets]`: `directory = "./dist"`, `not_found_handling = "single-page-application"`
  - `workers_dev = false`（カスタムドメイン `poto.ank.red` のみに限定）
- セキュリティヘッダー・CSP は `public/_headers` で付与します。

### 自動デプロイ（プレビューと本番）

- `prime` へのマージ（push）時は、`.github/workflows/deploy.yml` がプレビュー版としてアップロードします（`wrangler versions upload`。`poto.ank.red` は更新されず、プレビュー URL で確認できます）。
- 安定版タグ（`vX.Y.Z`）の push 時のみ本番（`poto.ank.red`）へ配信します（`wrangler deploy`）。プレリリースタグ（`-pre` 等を含むタグ）では配信しません。
- 手動実行（`workflow_dispatch`）では配信先（`preview` / `production`）を選べます。`production` は安定版タグを選んで実行した場合のみ通ります。
- いずれも `check:ci` → `bun test` → `bun run build` を通過した上で `cloudflare/wrangler-action@v3` により配信します（要リポジトリ Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`）。

---

## 4. テスト・UI 実測検証

- **ユニットテスト (`bun test`)**:
  - `tests/aiProviders.test.ts`: AI プロバイダ抽象化・異常隔離・構造化出力
  - `tests/ngWordService.test.ts`: Aho-Corasick 照合・NFKC 逆写像・SSRF / サイズ制限
  - `tests/imageConverter.test.ts`: 画像変換・無変換保護・SSIM 自動品質探索
  - `tests/mastodon.test.ts`: Mastodon PKCE・HTTP 202 ポーリング・AVIF フォールバック
  - `tests/dispatcherAndTargets.test.ts`: 並列ディスパッチ・Misskey / X ターゲット制御
  - `tests/geminiAndStorage.test.ts` / `tests/settingsService.test.ts`: 設定正規化・ストレージ・プロンプト
  - `tests/worker.test.ts`: Cloudflare Worker の Cookie 暗号化・Fail-Closed・CSRF・サイズ上限検証
- **UI 変更時の実測検証**:
  - UI（Svelte / CSS）を変更した場合は、`bun run dev` または `bun run preview` で実ブラウザ確認（PC 1280px / モバイル 390px のレイアウト崩れ・テーマ切替・コンソールエラーゼロ）を行ってください。

---

## 5. 技術スタック・ディレクトリ構成

| 領域                  | 採用技術                                | 備考                                                                                                 |
| :-------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **フロントエンド**    | Svelte 5 / TypeScript (Bun)             | Runes (`$state`, `$derived`, `$derived.by`, `$props`, `$effect`)＋境界での `$state.snapshot()` 必須  |
| **UI / スタイリング** | BeerCSS + 独自 CSS                      | Material 3 ベース。コンポーネント単位で `<style>` へ分離                                             |
| **ビルド / PWA**      | Vite + `vite-plugin-pwa`                | Web App Manifest (`short_name: "poto"`), Workbox Service Worker（`/api/*` はナビゲーション除外）     |
| **AI フィルタ**       | `AiFilterProvider` 抽象化               | Chrome Prompt API (`LanguageModel`) / Gemini API (`gemini-4-hydrogen`) / ローカル Gemma 4 E2B WebGPU |
| **前段 NG ワード**    | Aho-Corasick オートマトン               | NFKC＋小文字化・線形時間照合・動的 `RegExp` 不使用・公開辞書購読（IndexedDB キャッシュ）             |
| **画像変換・最適化**  | Web Worker + WASM (`@jsquash/*`)        | WebP / AVIF エンコード・BT.601 YCbCr 重み付き SSIM 2 段階自動品質探索                                |
| **永続化**            | IndexedDB (`poto-db` v2) + LocalStorage | 下書き（Blob 含む）・非公開ログ・投稿履歴・NG ワード辞書キャッシュ・各種設定                         |

```text
├── .github/workflows/
│   ├── ci.yml                    # PR / prime 検証ゲート (check:ci / test / build)
│   ├── deploy.yml                # Cloudflare Workers 本番自動デプロイ (poto.ank.red)
│   └── release.yml               # prime 自動プレリリース / v* タグ / 手動リリース統合
├── src/
│   ├── core/
│   │   ├── ai/                   # AiFilterProvider 抽象化・Gemini / Chrome AI / Gemma 4 E2B
│   │   ├── filter/               # Aho-Corasick 照合・NG ワード辞書同期 (SSRF/サイズ制限)
│   │   ├── media/                # YCbCr SSIM 算出・2 段階自動探索・WASM Web Worker
│   │   ├── storage/              # IndexedDB (poto-db v2) + LocalStorage 設定
│   │   ├── targets/              # Misskey / Mastodon / X アダプタ・並列ディスパッチャ
│   │   ├── theme/                # BeerCSS テーマ制御
│   │   ├── ui/                   # モーダルフォーカストラップ
│   │   └── types.ts              # 共通ドメイン型定義
│   ├── states/                   # Svelte 5 Runes 状態クラス群 (*.svelte.ts)
│   ├── components/               # 汎用 UI パーツ・settings/ セクション群
│   ├── views/                    # ComposeView / PrivateLogsView / OnboardingView
│   ├── App.svelte
│   └── main.ts
├── public/                       # アイコン・_headers 等の静的アセット
├── README/
│   ├── img/overview.svg          # エンドユーザー向け構成図 SVG
│   ├── USAGE.md                  # 利用マニュアル
│   ├── DESIGN.md                 # 設計書
│   ├── DEVELOPMENT.md            # 本ドキュメント
│   ├── CODING_STANDARDS.md       # 固有コーディング規約
│   └── CHANGELOG.md              # 自動生成バージョン履歴
├── README.md                     # エンドユーザー向けガイド（アプリ内蔵表示のソース）
├── tests/                        # Bun ユニットテスト群
├── vite.config.ts                # Vite + VitePWA + @ankred/toolkit-dev/vite メタ定義
└── wrangler.toml                 # Cloudflare Workers Static Assets 設定
```

---

## 6. ブランチ・PR・自動プレリリース運用

- **1 変更 1 ブランチ 1 PR**: `prime` ブランチへの直接コミット／直接 push は禁止です。目的別の作業ブランチ（`feat/*`, `fix/*`, `sec/*`, `docs/*`）を切り、検証ゲート通過後に `gh pr create --base prime` で Pull Request を提出します（`.github/workflows/ci.yml` が自動実行されます）。
- **Worktree 並列作業**: 同一リポジトリ内で複数ブランチを並列開発する場合は、`.worktrees/<branch>`（`.gitignore` 対象）で物理ディレクトリを分離して作業し、マージ後に整理します。
- **PR 同梱バンプ ＆ 自動プレリリース**:
  1. 作業ブランチ上で実装・テスト完了後、`bun run release:pre -- --no-push` を実行し、`package.json` の `-pre.*` バージョン更新および `README/CHANGELOG.md` 更新コミットを PR に同梱します。
  2. CI 通過・承認後に `prime` へマージすると、`.github/workflows/release.yml` が未タグの `-pre.*` バージョンを自動検知し、検証通過後に注釈付き `v*` タグ作成・push・GitHub Pre-release 公開まで自動完走します。
  3. 安定版リリース（`release:patch` / `minor` / `major`）や手動再公開時は、注釈付きタグ push または GitHub Actions の `workflow_dispatch`（`prerelease: auto / true / false`）を使用します。

---

## 7. 関連ドキュメント

- [エンドユーザー向け README](../README.md)
- [利用マニュアル](./USAGE.md)
- [設計書](./DESIGN.md)
- [固有コーディング規約](./CODING_STANDARDS.md)
- [エージェント運用ルール](../AGENTS.md)
- [更新履歴](./CHANGELOG.md)
