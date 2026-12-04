# 設計書: poto (Poto Or Tuck Off)

## 1. 目的とコンセプト

**poto** (_Poto Or Tuck Off_ — 「投稿するか、そっとしまっておくか」) は、SNS投稿前のAI文面フィルタリング（通過 / 調整 / カット＆非公開ログ退避）と、AVIF画像を再エンコードせず維持したまま複数SNS（Misskey / X）へワンアクションで同時投稿できる個人向けPWA。

- **ストア不要のクロスプラットフォーム運用**: PC・スマートフォン双方からPWAとして利用する。
- **AVIFのネイティブ維持**: Misskeyのドライブ容量を節約するため、AVIF画像をそのままアップロードする。
- **再利用可能な入力コンポーネント**: 入力UIを `src/components/Send.svelte` として独立させ、他画面や別用途にも流用可能にする。

## 2. 技術スタック

- **フロントエンド**: Svelte 5 (Runes: `$state`, `$derived`, `$props`, `$effect`) + TypeScript
- **ビルド / ランタイム**: Vite + Bun
- **PWA**: `vite-plugin-pwa` (Web App Manifest, Service Worker / `short_name`: `poto`)
- **AI SDK**: `@google/genai` (使用モデル: `gemini-4-hydrogen`)
- **永続化**: IndexedDB (下書き・Blob・非公開ログ・投稿履歴) + LocalStorage (軽量設定・ターゲット定義)

## 3. 画面構成とUI設計

単一画面をベースとしたミニマル構成。

1. **ヘッダー / ターゲットバー**
   - 投稿先（Misskeyインスタンス、Xなど）のON/OFFトグル
   - 設定モーダル・非公開ログ閲覧画面への切り替えボタン
2. **判定結果・プレビュー領域**
   - AIフィルタの判定結果（`pass` / `revise` / `drop`）と1文の理由を表示
   - `revise` 時は元文面と修正案を比較選択可能
   - `drop` 時は「非公開ログへ保存して終了」または「強制投稿」を選択可能
3. **入力コンポーネント (`src/components/Send.svelte`)**
   - 自動リサイズ対応 `<textarea>`（PCでは `Ctrl+Enter` / `Cmd+Enter` で送信）
   - 画像・動画添付ボタン（最大20件、D&Dおよびクリップボード貼り付け対応）
   - 添付ファイルのサムネイルプレビュー・個別削除・件数表示（例: `3 / 20`）
   - 送信ボタン

### `Send.svelte` インターフェース

```typescript
export interface SendPayload {
  text: string;
  files: File[];
}

export interface SendProps {
  maxFiles?: number; // デフォルト: 20
  disabled?: boolean;
  initialText?: string;
  initialFiles?: File[];
  onDraftChange?: (payload: SendPayload) => void;
  onSubmit: (payload: SendPayload) => void | Promise<void>;
}
```

※ `Send.svelte` は投稿先ごとの制限やAPIロジックを一切持たず、純粋な入力UIとして振る舞う。

## 4. 投稿フローと枚数上限ハンドリング

### ターゲット定義

```typescript
export interface PostTarget {
  id: string;
  name: string; // 例: "Misskey.io", "X"
  type: "misskey" | "x";
  endpoint?: string; // MisskeyインスタンスURL または プロキシURL
  maxTextLength: number; // Misskeyは登録時に /api/meta の maxNoteTextLength から取得
  maxFiles: number; // デフォルト: X=20, Misskey=16（設定画面で手動変更可）
  enabled: boolean;
}
```

### 送信パイプライン

1. **AIフィルタリング (`gemini-4-hydrogen`)**
   - テキストを構造化出力（JSON Schema）で判定し、`status: 'pass' | 'revise' | 'drop'`、`reason`、`revisedText` を取得。
   - `drop` が確定した場合はSNSへ送信せず、IndexedDBの非公開ログへ退避して下書きをクリア。
2. **枚数上限チェック**
   - 有効な各 `PostTarget` について `files.length > target.maxFiles` を検証。
   - 超過するターゲットが存在する場合、確認ダイアログを表示する：
     > 「`${target.name}` は画像上限（`${target.maxFiles}`枚）を超えています。先頭 `${target.maxFiles}` 枚だけ添付して投稿しますか？」
   - キャンセル時は送信を中断し編集画面へ戻る。
3. **並列ディスパッチ**
   - 各ターゲットに対し `files.slice(0, target.maxFiles)` を渡して並列送信。
   - **Misskey**: `POST /api/drive/files/create` にAVIFをそのまま `FormData` でアップロードし、返却された `fileIds` を `POST /api/notes/create` に渡す。
   - **X**: ブラウザのCORS制約およびOAuth要件を考慮し、アダプタ層（`src/lib/targets/x.ts`）を分離。必要に応じて中継プロキシ（Cloudflare Workers等）経由で送信できる設計とする。
4. **結果保存**
   - 投稿結果（成功・失敗・URL）をIndexedDBの履歴ストアへ保存し、下書きをクリア。

## 5. ストレージ設計

起動時に `navigator.storage?.persist?.()` を呼び出し、OS/ブラウザによる自動削除を抑制する。

### IndexedDB (`poto-db`)

- **`drafts` ストア**: 入力中のテキストおよび添付ファイル（`File` / `Blob`）を自動保存。スマホPWAのタブ再読み込み時に復元する。
- **`private_logs` ストア**: AI判定でカットされた文面（`drop`）を日時・判定理由付きで保存。JSONL形式でエクスポート可能。
- **`post_history` ストア**: 送信済みログ（本文、送信先ID、成否、タイムスタンプ）。

### LocalStorage

- `PostTarget[]` 設定、フィルタリング用カスタムプロンプト、APIキー・認証トークン（※個人利用前提。外部公開時はサーバーサイド管理へ移行可能な構造にする）。

## 6. ディレクトリ構成

```text
src/
├── components/
│   ├── Send.svelte           # 汎用入力・添付コンポーネント（最大20件・D&D対応）
│   ├── FilterResult.svelte   # AI判定結果・修正案・確認UI
│   ├── TargetBar.svelte      # 投稿先トグル
│   ├── ConfirmDialog.svelte  # 枚数上限超過などの確認ダイアログ
│   └── SettingsModal.svelte  # APIキー・ターゲット・プロンプト設定
├── lib/
│   ├── ai/
│   │   └── geminiFilter.ts   # gemini-4-hydrogen 呼び出し・スキーマ定義
│   ├── storage/
│   │   ├── db.ts             # IndexedDB ラッパー（drafts / private_logs / post_history）
│   │   └── settings.ts       # LocalStorage 設定管理
│   └── targets/
│       ├── types.ts          # PostTarget / TargetAdapter インターフェース
│       ├── misskey.ts        # Misskey API クライアント（AVIFパススルー）
│       └── x.ts              # X 投稿アダプタ
├── App.svelte
└── main.ts
```
