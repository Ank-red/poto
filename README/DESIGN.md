# 設計書: poto (Poto Or Tuck Off)

## 1. 目的とコンセプト

**poto** (_Poto Or Tuck Off_ — 「投稿するか、そっとしまっておくか」) は、SNS 投稿前の前段ローカル NG ワード照合＋任意の AI 文面フィルタリング（既定 OFF、有効化時は通過 / 調整 / カット＆非公開ログ退避）と、AVIF 画像のネイティブ維持・Exif 日時ファイル名設定・`ab-av1` 相当 SSIM 自動品質最適化に対応した複数 SNS（Misskey / Mastodon / X）同時投稿を単一画面で完結させる個人向け PWA。

- **ストア不要のクロスプラットフォーム運用**: PC・スマートフォン双方から標準 Web API ベースの PWA として利用する。
- **AVIF のネイティブ維持と互換フォールバック**: Misskey・AVIF 対応 Mastodon には AVIF をそのままアップロードし、X API 等 AVIF 非対応ターゲットのみ別コピーを互換形式へ変換する。
- **再利用可能な入力コンポーネント**: 入力 UI を `src/components/FieldSend.svelte` として独立させ、他画面や別用途にも流用可能にする。

## 2. 技術スタック

- **フロントエンド**: Svelte 5 (Runes: `$state`, `$derived`, `$derived.by`, `$props`, `$effect`) + TypeScript + `aquarim` デザインシステム
- **ビルド / ランタイム**: Vite + Bun + `vite-plugin-pwa` (Service Worker / Workbox)
- **配信**: Cloudflare Workers Static Assets（静的配信のみ・サーバー側処理なし）
- **AI フィルタ (`AiFilterProvider` 抽象化・既定 OFF `none`)**:
  - ブラウザ組み込み AI（Chrome Prompt API `LanguageModel`）
  - クラウド API（`@google/genai` SDK / `gemini-4-helium`）
  - ローカル LLM（`@huggingface/transformers` + WebGPU / `onnx-community/gemma-4-E2B-it-ONNX` 任意手動ダウンロード）
- **画像変換・Exif 日時解析・品質最適化**: Web Worker + WASM (`@jsquash/webp`, `@jsquash/avif`) ＋ 純粋 TS バイナリ Exif 日時パーサ ＋ YCbCr 重み付き SSIM 自動品質探索
- **永続化**: IndexedDB (`poto-db` v2) + LocalStorage

## 3. 画面構成と UI 設計

1. **ヘッダー / ターゲットバー (`BarTarget.svelte`)**
   - 投稿先（Misskey / Mastodon / X、およびグループまとめチップ）の ON/OFF トグル
   - AI フィルタ ON/OFF、テーマ切替（自動 / ダーク / ライト）、設定モーダル、投稿 / 非公開ログ画面の切り替え
2. **確認・判定結果領域 (`ComposeNgWordAlert.svelte`, `ComposeFilterResult.svelte`)**
   - 前段ローカル NG ワード辞書ヒット時の原文ハイライト警告・非公開ログ退避・続行選択
   - AI フィルタ判定結果（`pass` / `revise` / `drop`）と日本語 1 文の理由表示、`revise` 時の修正案編集、`drop` 時の「非公開ログへ保存して終了」または「強制投稿」
3. **入力コンポーネント (`FieldSend.svelte` + `sendState.svelte.ts`)**
   - 自動リサイズ対応 `<textarea>`（`Ctrl+Enter` / `Cmd+Enter` で送信、IME 変換中ガード）
   - 画像・動画添付（最大 20 件、D&D・クリップボード貼り付け・前後並べ替え・拡大ライトボックス対応）
4. **初回セットアップウィザード (`Onboarding.svelte`)・設定モーダル (`DialogSettings.svelte`)・非公開ログ画面 (`PrivateLogs.svelte`)**

## 4. 投稿フローと各機能設計

### 4-1. ターゲット定義と送信パイプライン

1. **前段ローカル NG ワード辞書（同期・オフライン）**:
   - `src/core/filterAhoCorasick.ts` の `AhoCorasickAutomaton`（失敗遷移リンク＋辞書出力リンク付きトライ木）により、外部由来ワードの動的 `RegExp` コンパイルを一切行わず線形時間 $O(N + M + Z)$ で照合する。
   - Unicode NFKC 正規化＋小文字化により全角英数・半角カナ濁音（例: `ｶﾞﾁｷﾞﾚ`）・大文字小文字を統一し、結合文字チャンク単位で原文オフセットへ逆写像して正確なハイライトセグメントを生成する。英数字単語は単語境界もチェックする。
   - リモート辞書購読 (`src/core/filterNgWordService.ts`) は `https:` 限定、認証情報付き URL 拒否、`localhost` / `127.0.0.0/8` / `10.0.0.0/8` / `172.16.0.0/12` / `192.168.0.0/16` / `169.254.0.0/16` / `[::1]` / `fe80::/10` / `fc00::/7` / `.local` / 単一ラベルホスト等の SSRF 宛先拒否、`AbortSignal.timeout(10_000)`、ストリーム読み取り 2MB 上限打ち切り、最大 50,000 語・1 語最大 128 文字制限を強制する。
2. **AI フィルタリング (`src/core/ai*.ts`)**:
   - `AiFilterProvider` 共通契約（`checkAvailability`, `prepare?`, `evaluate`, `dispose?`）と `AiProviderRegistry` により、端末環境に応じたプロバイダ切替・例外隔離・`AbortSignal` 中断を行う。
   - `gemini-4-helium` 等では原則 `pass` ベースライン＋厳格度プリセット（`relaxed` / `standard` / `strict`）＋日本語 few-shot 例・主要 4 カテゴリ `BLOCK_NONE` により過剰ブロックを抑止する。
3. **枚数上限チェック**:
   - 有効ターゲットごとに `files.length > target.maxFiles` を検証（既定: Misskey=16, Mastodon=4, X=4）。超過時は確認ダイアログで明示承認を得た後に `files.slice(0, target.maxFiles)` で切り詰める。
4. **送信前画像変換・Exif ファイル名生成と `ab-av1` 相当 SSIM 自動品質探索 (`src/core/media*.ts`)**:
   - Web Worker (`mediaConverter.worker.ts`) 内で `@jsquash/webp` / `@jsquash/avif` を使って 1 回だけエンコードし、複数ターゲット間でバイナリを共有・送信直前にファイル名設定（`"original"`: 元ファイル名維持、または `"template"`: Exif ローカル撮影日時＋ミリ秒 `{3f}` 等を展開する任意テンプレート、既定 `{sns}_{YYYYMMDD}_{HHMMSS}_{3f}`）に従って命名する。動画・アニメーション GIF・AVIF 指定時の既 AVIF・無変換モードは無変換保護する（無変換モードでもテンプレート指定時は再エンコードなしでファイル名のみ差し替える）。
   - **自動最適化モード (`qualityMode: "auto"`)**: `mediaQualityMetrics.ts`（BT.601 YCbCr 重み `0.8 / 0.1 / 0.1`・8×8 ブロック MSSIM）と `mediaAutoQualitySearch.ts` による 2 段階探索を実行する：
     1. **Stage 1**: 長辺最大 1024px の縮小プロキシ（AVIF 時は高速プリセット `speed: 8`）に対し、3〜4 ステップの二分探索で目標 SSIM（既定 `0.95`）を満たす最小品質を決定。
     2. **Stage 2**: 決定品質・本番プリセットでフル解像度を 1 回エンコード。`maxFileSizeKb` 指定を超過した場合のみ品質を減衰させ最大 2 回まで再エンコードする。
5. **並列ディスパッチ (`src/core/target*.ts`)**:
   - `Promise.allSettled` で全有効ターゲットへ並列送信し、一部失敗時は下書き保持＋失敗ターゲットのみの再送信を提供する。
   - **Misskey**: `/api/drive/files/create` へ `i` → `folderId`（アカウント別保存先フォルダ指定時）→ `name` → `file` の順でパラメータを明示付与し、AVIF を無変換アップロードして `/api/notes/create` で投稿（MiAuth・`/api/drive/folders` フォルダ選択・`/api/drive/folders/create` 新規フォルダ作成に対応）。
   - **Mastodon**: 動的アプリ登録 OAuth 2.0 PKCE、`/api/v2/media` の `HTTP 202` 指数バックオフポーリング、`/api/v1/statuses` 投稿。インスタンスの対応 MIME に `image/avif` が無い場合のみ自動フォールバックする。
   - **X**: API 連携は行わず、送信時は本文と画像（AVIF は別コピーを WebP/JPEG へ変換）を共有用に準備するだけとする。結果欄の「X で共有」（利用者の操作）から Web Share API（`navigator.share`）で共有し、画像付き共有に非対応の環境では `https://x.com/intent/post` を開いて画像の保存・クリップボードコピーを補助する。CJK 2 ウェイト・URL 23 文字換算を適用する。共有用の画像は投稿履歴へ保存しない。

## 5. 配信とセキュリティヘッダー

- `poto.ank.red` は Cloudflare Workers Static Assets で `./dist` を静的配信するのみで、サーバー側の処理・Secrets・Cookie を持たない。
- セキュリティヘッダー（CSP・`X-Frame-Options`・`Permissions-Policy` 等）は `public/_headers` で全レスポンスへ付与する。

## 6. ストレージ設計

- 起動時に `navigator.storage?.persist?.()` を呼び出し、OS/ブラウザによる自動削除を抑制する。
- **IndexedDB (`poto-db` v2)**:
  - `drafts`: 下書き本文＋無変換添付 `Blob`
  - `private_logs`: `drop` / 手動退避ログ（JSONL エクスポート・インポート対応）
  - `post_history`: 送信履歴・判定バッジ・ターゲット別結果
  - `ng_word_lists`: 共有 NG ワード辞書キャッシュ（ETag 管理）
- **ストレージ使用量可視化とキャッシュクリア**:
  - 設定画面で `navigator.storage.estimate()` により推定使用量・クォータ・内訳（IndexedDB / Cache Storage）を表示し（非対応環境では安全なフォールバック表示）、下書き・非公開ログ・設定を保持したまま再取得可能なキャッシュ（`ng_word_lists`・Cache Storage・ローカル LLM 状態）を安全に削除できる導線を提供する。

## 7. ディレクトリ構成

```text
├── src/
│   ├── core/
│   │   ├── ai*.ts                  # AiFilterProvider 抽象化・Gemini / Chrome Prompt API / Gemma 4 E2B Worker
│   │   ├── filterAhoCorasick.ts    # Aho-Corasick オートマトン（NFKC＋小文字化・ReDoS耐性）
│   │   ├── filterNgWordService.ts  # 共有NGワード辞書同期（HTTPS/SSRF/2MB/50,000語制限）
│   │   ├── mediaQualityMetrics.ts  # YCbCr 重み付き SSIM 算出・1024px 縮小プロキシ
│   │   ├── mediaAutoQualitySearch.ts # ab-av1 相当 2 段階品質・最大サイズ探索
│   │   ├── mediaConverter.worker.ts # WASM + Web Worker エンコード実行
│   │   ├── mediaConverter.ts       # 画像変換バッチ・共有キャッシュ・互換フォールバック
│   │   ├── mediaExifDate.ts        # JPEG/PNG/WebP/AVIF Exif 日時抽出・ファイル名テンプレート展開
│   │   ├── mediaTypes.ts
│   │   ├── storageService.ts       # IndexedDB (poto-db v2) + storage.estimate + キャッシュ削除
│   │   ├── storageSettings.ts      # LocalStorage 設定・ターゲット正規化
│   │   ├── storageSettingsNormalize.ts # @ankred/toolkit-dev/schema 宣言的設定正規化
│   │   ├── storageDraftSync.ts     # 下書きデバウンス同期・世代管理
│   │   ├── target*.ts              # Misskey / Mastodon / X アダプタ・並列ディスパッチャ
│   │   ├── themeService.ts         # aquarim ThemeController・カスタムアイコン管理
│   │   └── types.ts                # 共通ドメイン型定義
│   ├── states/                     # Svelte 5 Runes 状態クラス群 (*.svelte.ts)
│   ├── components/                 # 再利用 UI コンポーネント（Bar* / Dialog* / Field*）
│   ├── views/                      # Compose / Compose* / PrivateLogs / Onboarding
│   ├── App.svelte
│   └── main.ts
└── tests/                        # Bun ユニットテスト群
```
