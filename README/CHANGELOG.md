# 更新履歴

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
