# 更新履歴

## [2.0.1] - 2027-01-02

### ✨ 追加

- Misskeyのアカウントごとにドライブの保存先フォルダを指定できる機能を追加 ([`c2e3974`](https://github.com/Ank-red/poto/commit/c2e3974))

## [2.0.0] - 2027-01-02

### ✨ 追加

- 写真の撮影日時や元の名前に合わせて送信する画像の名前を設定できる機能を追加 ([`9c5d8d2`](https://github.com/Ank-red/poto/commit/9c5d8d2))

### 🛠️ 変更・改善

- 文面チェックを初期状態でオフに変更し初回ガイドと画面全体のデザインを刷新 ([`690539a`](https://github.com/Ank-red/poto/commit/690539a))
- 推論用部品をアプリ内に同梱して外部通信をなくし上部バーを統合 ([`0aab624`](https://github.com/Ank-red/poto/commit/0aab624))

### 🐛 修正

- Misskeyへ画像を投稿するときに設定した名前が正しく反映されるように修正 ([`c8d18d8`](https://github.com/Ank-red/poto/commit/c8d18d8))

## [1.0.0-pre.2] - 2026-12-19

### ✨ 追加

- アプリとしてインストールしたときのウィンドウ上部タイトルバーに対応 ([`09d8a35`](https://github.com/Ank-red/poto/commit/09d8a35))

### 🛠️ 変更・改善

- 使用モデルをGemini 4 Heliumに更新 ([`88c11f1`](https://github.com/Ank-red/poto/commit/88c11f1))
- CI/リリース/配備を単一 ci.yml へ統合し release スクリプトを 1 行化 ([`1f1a00c`](https://github.com/Ank-red/poto/commit/1f1a00c))

## [1.0.0-pre.1] - 2026-12-11

### 🛠️ 変更・改善

- アプリとしてインストールしたときの見た目と画面の切り替えを改善 ([`4ccd5fb`](https://github.com/Ank-red/poto/commit/4ccd5fb))
- AI チェックを検閲ではなく言いたいことの要点まとめに変え、改善案は元の口調のまま出すように変更 ([`1ae0de1`](https://github.com/Ank-red/poto/commit/1ae0de1))

### 🐛 修正

- 更新したアプリが公開サイトに反映されない問題を修正 ([`dd78733`](https://github.com/Ank-red/poto/commit/dd78733))

### 🗑️ 削除

- X への自動投稿とログイン連携をやめ、送信後の「X で共有」から投稿する形に変更 ([`5558d1c`](https://github.com/Ank-red/poto/commit/5558d1c))

## [0.1.1-pre.3] - 2026-12-08

### ✨ 追加

- 内蔵READMEガイドとPWAのAPI除外を追加しA11yと390px表示を改善 ([`b4de850`](https://github.com/Ank-red/poto/commit/b4de850))

### 🐛 修正

- 共有NGワード辞書プリセットの大文字ファイル名URLを修正 ([`cfb2fb2`](https://github.com/Ank-red/poto/commit/cfb2fb2))
- 外部URLサニタイズとMiAuth検証および下書き同期・ストレージ保護を強化 ([`fb81a19`](https://github.com/Ank-red/poto/commit/fb81a19))

### 📝 その他

- AIプロバイダ・画像デコード・ローカルLLM・HTTPヘッダの安全性を強化 ([`beee765`](https://github.com/Ank-red/poto/commit/beee765))
- NGワードSSRF防御とAho-CorasickキャッシュおよびWorkerのOAuth・ヘッダ防御を強化 ([`fff970b`](https://github.com/Ank-red/poto/commit/fff970b))

## [0.1.1-pre.2] - 2026-12-07

### ✨ 追加

- ab-av1 相当の YCbCr SSIM 自動品質探索と最大サイズ調整機能を実装 ([`47f3a10`](https://github.com/Ank-red/poto/commit/47f3a10))
- 設定画面にストレージ使用量表示（estimate）とキャッシュ削除導線を追加 ([`f4925e8`](https://github.com/Ank-red/poto/commit/f4925e8))
- Aho-Corasick 照合エンジンと NG ワード購読の SSRF・サイズ・語数制限を実装 ([`0e0f27c`](https://github.com/Ank-red/poto/commit/0e0f27c))

### 🐛 修正

- オンボーディング画面のステップナビを6列グリッドに修正 ([`5337f23`](https://github.com/Ank-red/poto/commit/5337f23))
- AI フィルタプロバイダの可用性エラー隔離・Abort 処理・JSON 揺れ耐性を強化 ([`bdc6ce4`](https://github.com/Ank-red/poto/commit/bdc6ce4))
- Cloudflare Worker の Cookie 秘密鍵フォールバック廃止・CSRF 検証厳格化・添付サイズ上限を実装 ([`eabca27`](https://github.com/Ank-red/poto/commit/eabca27))

## [0.1.1-pre.1] - 2026-12-07

### ✨ 追加

- AIプロバイダ選択・前段NGワード確認UI・画像変換プログレスバーを設定画面と6ステップウィザードへ統合 ([`385c21d`](https://github.com/Ank-red/poto/commit/385c21d))
- WASM+WebWorker画像変換（WebP/AVIF）・無変換保護・SNS別ファイル名差し替えを実装 ([`d9f3929`](https://github.com/Ank-red/poto/commit/d9f3929))
- AIプロバイダ抽象化（ブラウザ組み込みAI・Gemma 4 E2B WebGPU・Gemini過剰判定抑止）を実装 ([`43f24d3`](https://github.com/Ank-red/poto/commit/43f24d3))
- 前段ローカル共有NGワード辞書フィルタとIndexedDB v2キャッシュ・設定スキーマを追加 ([`d0988c8`](https://github.com/Ank-red/poto/commit/d0988c8))
- 設定ウィザード5ステップ細分化・遷移アニメ・Mastodon UI統合と残余UI不具合を修正 ([`07658dd`](https://github.com/Ank-red/poto/commit/07658dd))
- Mastodonアダプタ（PKCE認証・上限取得・202ポーリング）と設定・テストを追加 ([`7a62620`](https://github.com/Ank-red/poto/commit/7a62620))
- @ankred/toolkit-dev v1.0.0-pre.3 を導入し旧コンテキストスクリプト廃止と規約・CIを統一 ([`c65681e`](https://github.com/Ank-red/poto/commit/c65681e))
- アカウントの並べ替え・グループ化、添付並べ替え・拡大表示、失敗分の再送信、非公開ログ検索/インポート、テーマ切替などを追加し UI 崩れと下書き消失を修正 ([`b633e31`](https://github.com/Ank-red/poto/commit/b633e31))
- 初回セットアップ画面・MiAuth / X 連携・接続テストと未設定ガイドを追加 ([`949ae2a`](https://github.com/Ank-red/poto/commit/949ae2a))
- Cloudflare Workers に X OAuth 2.0 PKCE 認証・投稿中継 API を追加 ([`b08aab9`](https://github.com/Ank-red/poto/commit/b08aab9))

### 🛠️ 変更・改善

- PWA の precache から未使用の Material Symbols フォントを除外 ([`fc71a6c`](https://github.com/Ank-red/poto/commit/fc71a6c))

### 🐛 修正

- BeerCSS角丸衝突・二重余白・下端切れ・円形押下変形・モーダルフォーカス管理を修正 ([`4ffa5cf`](https://github.com/Ank-red/poto/commit/4ffa5cf))
- X既定添付上限を4枚へ修正しCJK2ウェイト＋URL23文字換算カウントを導入 ([`3889743`](https://github.com/Ank-red/poto/commit/3889743))
- X OAuth 中継 Worker のリフレッシュ後 Cookie 破棄・期限切れ判定・同一オリジン検証を修正 ([`068a2ff`](https://github.com/Ank-red/poto/commit/068a2ff))

### 📝 その他

- リリース ([`593978c`](https://github.com/Ank-red/poto/commit/593978c))
