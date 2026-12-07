# poto

**poto** (_Poto Or Tuck Off_ — 「投稿するか、そっとしまっておくか」) は、SNS投稿前の前段ローカル NG ワード辞書＋AI 文面フィルタリングと、AVIF 画像のネイティブ維持および `ab-av1` 相当 SSIM 自動品質最適化に対応したマルチポスト（Misskey / Mastodon / X）を単一画面で完結させる個人向け PWA です。

- **コンセプト:** 思ったことをそのまま SNS へ流すのではなく、必要な情報・進捗はパススルーし、ネガティブや衝動的な独り言は手元の非公開ログへそっと退避させる。
- **基本方針:** ストア審査やネイティブ管理のコストを避けるため標準 Web API ベースの PWA として構築し、入力 UI（`Send.svelte`）は他用途にも流用できるよう完全に疎結合な設計とする。

> **使い方・初回セットアップ手順:** 各 AI プロバイダ・共有 NG ワード辞書・Misskey MiAuth・Mastodon OAuth 2.0 PKCE・X 連携（Web Intent / OAuth 2.0 PKCE / 外部中継）・画像変換・PWA インストール手順・トラブルシューティングは **[利用マニュアル (README/USAGE.md)](./README/USAGE.md)** を参照してください。全体設計は **[設計書 (README/DESIGN.md)](./README/DESIGN.md)** にまとまっています。

## 技術スタック・構成

| 領域                  | 採用技術                                | 備考                                                                                                 |
| :-------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **フロントエンド**    | Svelte 5 / TypeScript (Bun)             | Runes (`$state`, `$derived`, `$derived.by`, `$props`, `$effect`) による状態管理                      |
| **UI / スタイリング** | BeerCSS + 独自 CSS                      | Material 3 ベース。読みにくくなる箇所は `<style>` へ分離                                             |
| **ビルド / PWA**      | Vite + `vite-plugin-pwa`                | Web App Manifest (`short_name: "poto"`), Service Worker / Workbox                                    |
| **エッジ中継**        | Cloudflare Workers (`worker/index.ts`)  | X OAuth 2.0 PKCE 認証・AES-GCM HttpOnly Cookie・投稿中継・CSRF / サイズ検証                          |
| **AI フィルタ**       | `AiFilterProvider` 抽象化               | ブラウザ組込 AI (`LanguageModel`) / Gemini API (`gemini-4-hydrogen`) / ローカル Gemma 4 E2B (WebGPU) |
| **前段 NG ワード**    | Aho-Corasick オートマトン               | NFKC＋小文字化・線形時間照合・動的 `RegExp` 不使用・公開辞書購読（IndexedDB キャッシュ）             |
| **画像変換・最適化**  | Web Worker + WASM (`@jsquash/*`)        | WebP / AVIF エンコード・BT.601 YCbCr 重み付き SSIM 自動品質探索                                      |
| **永続化**            | IndexedDB (`poto-db` v2) + LocalStorage | 下書き（Blob 含む）・非公開ログ・投稿履歴・NG ワード辞書キャッシュ・各種設定                         |

## 機能仕様

### 1. 汎用入力 UI（`src/components/Send.svelte`）

- 自動リサイズ対応のテキスト入力欄（PC では `Ctrl+Enter` / `Cmd+Enter` で送信、IME 変換中ガード付き）。
- 画像・動画の添付に対応（最大 20 件、ボタン選択・ドラッグ＆ドロップ・クリップボード貼り付け）。
- サムネイルプレビュー・個別削除・件数表示（例: `3 / 20`）。
- 添付の前後並べ替え（`‹` / `›`）と、クリックで拡大表示（ライトボックス。`←` / `→` で切替、`Esc` で閉じる）。
- 投稿先ごとの制限や API / DB ロジックを一切持たず、純粋な入力コンポーネントとして振る舞う。

### 2. 前段共有 NG ワード辞書（同期・オフライン）

- **ReDoS 耐性の線形時間照合（`src/core/filter/ahoCorasick.ts`）**: 外部由来の NG ワードを `new RegExp` で動的コンパイルせず、`AhoCorasickAutomaton`（失敗遷移リンク＋辞書出力リンク付きトライ木）により線形時間 $O(N + M + Z)$ で照合する。
- **正規化と原文ハイライト（`NgWordAlert.svelte`）**: Unicode NFKC 正規化＋小文字化により全角英数・半角カナ濁音・大文字小文字を統一し、結合文字チャンク単位で原文オフセットへ逆写像して該当箇所をハイライト表示する。英数字単語は単語境界もチェックする。ヒット時は「非公開ログへ退避」「編集に戻る」「このまま続行」を選択可能。
- **辞書購読・SSRF/DoS 防御（`src/core/filter/ngWordService.ts`）**:
  - 既定の公開辞書 3 種（`MosasoM/inappropriate-words-ja` 2 種 [MIT]、`censor-text/profanity-list` [Unlicense]）はデフォルト ON で、`ng_word_lists` ストアに ETag 付きキャッシュ。
  - 任意の公開辞書 URL の追加購読、テキスト貼り付けインポート、カスタム NG ワード、除外ワード（ホワイトリスト）に対応。
  - リモート辞書取得は `https:` 限定・認証情報付き URL 拒否・ローカル/プライベート IP 拒否・10 秒タイムアウト・ストリーム 2MB 上限・最大 50,000 語 / 1 語 128 文字制限を強制する。

### 3. マルチプロバイダ AI 文面フィルタリング（`src/core/ai/`）

- **`AiFilterProvider` 抽象化**: 端末環境に応じて以下のプロバイダを切り替え可能（`AiProviderRegistry` で管理・例外隔離・`AbortSignal` 中断対応）。
  - **ブラウザ組み込み AI（`browser-builtin`）**: Chrome Prompt API (`LanguageModel`)。対応環境では API キー不要・オフラインで利用可能。
  - **Gemini API（`gemini`）**: `@google/genai` SDK 経由で `gemini-4-hydrogen` を使用。推論レベル（高速 `low` 既定 / 標準 / 精密）を設定可能。
  - **ローカル LLM（`local-gemma`）**: `@huggingface/transformers` + WebGPU（`onnx-community/gemma-4-E2B-it-ONNX`、約 1.8GB を明示ボタンで任意手動ダウンロード・非モバイル / WebGPU / メモリ 4GB 以上向け）。
  - **使わない（`none`）**: AI 判定をスキップ（前段 NG ワード辞書は独立動作）。
- **原則 `pass` ベースライン＋厳格度プリセット**: `relaxed`（緩め）/ `standard`（標準・推奨）/ `strict`（厳しめ）と日本語 few-shot 例により過剰ブロックを抑止し、構造化出力（JSON Schema）で `pass` / `revise` / `drop` と日本語 1 文の理由を返す。
- ヘッダーの `AI ON/OFF` ボタンでワンタップ切替でき、判定中のキャンセルにも対応。

### 4. 送信前画像変換と `ab-av1` 相当 SSIM 自動品質探索（`src/core/media/`）

- **Web Worker + WASM エンコード**: `imageConvert.worker.ts` 内で `@jsquash/webp` / `@jsquash/avif` を使い、無変換 / WebP / AVIF を選択可能。複数ターゲット同時投稿でもエンコードは 1 回だけ実行してバイナリを共有し、送信直前に `{sns}_{YYYYMMDD_HHmmss}.{ext}` へファイル名を差し替える。
- **無変換保護**: 無変換モード・動画・アニメーション GIF・AVIF 指定時の既 AVIF ファイルは自動で無変換保護される。
- **自動最適化モード（`qualityMode: "auto"`）**: `qualityMetrics.ts`（BT.601 YCbCr 重み `0.8 / 0.1 / 0.1`・8×8 ブロック MSSIM）と `autoQualitySearch.ts` による 2 段階探索を実行する：
  1. **Stage 1**: 長辺最大 1024px の縮小プロキシ（AVIF 時は高速プリセット `speed: 8`）に対し、3〜4 ステップの二分探索で目標 SSIM（既定 `0.95`）を満たす最小品質を決定。
  2. **Stage 2**: 決定品質・本番プリセットでフル解像度を 1 回エンコード。`maxFileSizeKb` 指定を超過した場合のみ品質を減衰させ最大 2 回まで再エンコードする。

### 5. AVIF 維持のマルチポストと上限ハンドリング（`src/core/targets/`）

- **AVIF パススルーと互換フォールバック**:
  - Misskey および AVIF 対応 Mastodon には AVIF を再エンコードせずそのまま `FormData` でアップロードする。
  - X API 等 AVIF 非対応ターゲット宛てのみ、原本および他ターゲット向け共有データを汚さず別コピーで互換形式（WebP / JPEG）へ自動フォールバックする。
- **各 SNS アダプタの仕様と上限**:
  - **Misskey**: MiAuth ワンクリック連携＋手動トークン。`/api/meta` から最大文字数（`maxNoteTextLength`、既定 3000）を自動取得。既定最大添付 `16` 枚（インスタンスごとに変更可）。公開範囲（パブリック / ホーム / フォロワー）＋連合なし設定に対応。
  - **Mastodon**: ブラウザ完結の動的アプリ登録 OAuth 2.0 PKCE＋手動トークン。`/api/v2/instance` 等から最大文字数（既定 500）・最大添付枚数（既定 `4` 枚）・対応 MIME タイプを自動取得。`/api/v2/media` の `HTTP 202` 指数バックオフポーリングおよび公開範囲 4 種（パブリック / 未収載 / フォロワー / ダイレクト）に対応。
  - **X**: `intent`（無料 Web Intent）/ `oauth`（Cloudflare Workers `/api/x/*` 同居 OAuth 2.0 PKCE）/ `relay`（外部中継 URL）の 3 方式に対応。CJK・全角 2 ウェイト、URL 23 文字換算（上限 `280` ウェイト＝日本語約 140 文字）、既定最大添付 **`4` 枚**。
- **枚数上限超過時の確認と並列送信**: 有効ターゲットの `maxFiles` を超えるファイルが添付されている場合は確認ダイアログでユーザー承認を得た後に `files.slice(0, target.maxFiles)` で切り詰め、`Promise.allSettled` で並列送信する。一部失敗時は下書き保持＋失敗ターゲットのみ再送信が可能。
- **アカウントの並べ替え・グループ化**: 設定画面で `↑` / `↓` 並べ替え、および任意グループ名によるターゲットバー 1 チップ集約・一括 ON/OFF に対応。

### 6. ローカル永続化・ストレージ可視化（IndexedDB: `poto-db` v2）

- 起動時に `navigator.storage?.persist?.()` を呼び出し、OS / ブラウザによるデータ自動削除を抑制する。
- **`drafts` ストア**: 入力中のテキストおよび無変換添付 `Blob` を自動保存・復元。
- **`private_logs` ストア**: `drop` 判定または手動退避された文面を日時・判定理由付きで蓄積。JSONL エクスポート／インポート（ID 重複スキップ）、検索・種別フィルタ、「投稿欄へ戻す」、削除直後の「元に戻す」に対応。
- **`post_history` ストア**: 送信済みログ（本文、送信先 ID、成否、タイムスタンプ、投稿リンク、判定バッジ、コピー・本文再利用・履歴クリア）。
- **`ng_word_lists` ストア**: 共有 NG ワード辞書キャッシュ（ETag 管理）。
- **ストレージ使用量表示とキャッシュクリア**: 設定画面で `navigator.storage.estimate()` により推定使用量・クォータ・内訳（IndexedDB / Cache Storage）を表示し、下書き・非公開ログ・設定を保持したまま再取得可能なキャッシュ（NG ワード辞書・Cache Storage・ローカル LLM 状態）を安全に削除できる。
- **LocalStorage / Worker HttpOnly Cookie**: 各種設定・API キー等は LocalStorage に保存し、X OAuth 2.0 トークンのみ Cloudflare Worker 側で AES-GCM 暗号化 HttpOnly Cookie として管理する（`X_SESSION_SECRET` / `X_CLIENT_SECRET` 16 文字以上必須・未設定時 Fail-Closed・`Origin`/`Referer`/`Sec-Fetch-Site`/`X-Poto-Request: 1` CSRF 検証）。

## 開発・検証コマンド

コーディング規約の詳細は [README/CODING_STANDARDS.md](./README/CODING_STANDARDS.md) を参照してください。

```bash
# 依存パッケージのインストール
bun install

# 開発サーバー起動
bun run dev

# 型チェック & フォーマット (svelte-check / bun check / bun fmt)
bun run check

# CI用チェック（書き換えなし）とユニットテスト
bun run check:ci
bun test

# プロダクションビルド
bun run build

# AIコンテキスト用Markdown出力
bun run context
```

## ライセンス

本プロジェクトは [GNU General Public License v3.0 (`GPL-3.0-only`)](./LICENSE) の下で公開されています。
