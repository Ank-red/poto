# 更新履歴

## [Unreleased]

### ✨ 追加

- アカウントの並べ替え・グループ化、添付並べ替え・拡大表示、失敗分の再送信、非公開ログ検索/インポート、テーマ切替などを追加し UI 崩れと下書き消失を修正 ([`b633e31`](https://github.com/Ank-red/poto/commit/b633e31))
- 初回セットアップ画面・MiAuth / X 連携・接続テストと未設定ガイドを追加 ([`949ae2a`](https://github.com/Ank-red/poto/commit/949ae2a))
- Cloudflare Workers に X OAuth 2.0 PKCE 認証・投稿中継 API を追加 ([`b08aab9`](https://github.com/Ank-red/poto/commit/b08aab9))

### 🛠️ 変更・改善

- PWA の precache から未使用の Material Symbols フォントを除外 ([`fc71a6c`](https://github.com/Ank-red/poto/commit/fc71a6c))

### 🐛 修正

- X OAuth 中継 Worker のリフレッシュ後 Cookie 破棄・期限切れ判定・同一オリジン検証を修正 ([`068a2ff`](https://github.com/Ank-red/poto/commit/068a2ff))

### 📝 その他

- リリース ([`593978c`](https://github.com/Ank-red/poto/commit/593978c))
