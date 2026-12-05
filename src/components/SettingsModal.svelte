<script lang="ts">
  import type { AppSettings, XOAuthSessionStatus } from "../core/types";
  import { SettingsState } from "../states/settingsState.svelte.ts";

  interface SettingsModalProps {
    open: boolean;
    settings: AppSettings;
    storagePersisted: boolean;
    xOAuthSession: XOAuthSessionStatus;
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;
    onOpenOnboarding: () => void;
    onClose: () => void;
  }

  let {
    open,
    settings,
    storagePersisted,
    xOAuthSession,
    onSave,
    onPersistSilently,
    onRefreshXOAuth,
    onOpenOnboarding,
    onClose,
  }: SettingsModalProps = $props();

  const settingsState = new SettingsState({
    onSave: (next) => onSave(next),
    onPersistSilently: (next) => onPersistSilently(next),
    onClose: () => onClose(),
    onRefreshXOAuth: () => onRefreshXOAuth(),
  });

  $effect(() => {
    if (open) {
      settingsState.openFrom(settings, xOAuthSession);
    }
  });

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (open && event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- BeerCSS 標準オーバーレイ＋設定モーダル -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="overlay blur" class:active={open} onclick={onClose}></div>

<dialog
  class="settings-dialog"
  class:active={open}
  aria-labelledby="poto-settings-title"
>
  <!-- モーダルヘッダー -->
  <header class="modal-header">
    <div class="max header-text">
      <h5 id="poto-settings-title">設定</h5>
      <p class="modal-subtitle">
        APIキー・投稿先設定は端末内の LocalStorage に保存されます（X OAuth
        のみ暗号化 HttpOnly Cookie）。
      </p>
    </div>
    <button type="button" class="border small" onclick={onOpenOnboarding}>
      <i>assistant_direction</i>
      <span>セットアップガイド</span>
    </button>
    <button
      type="button"
      class="circle transparent"
      aria-label="設定を閉じる"
      onclick={onClose}
    >
      <i>close</i>
    </button>
  </header>

  <!-- 設定入力フォーム -->
  <form class="modal-form" onsubmit={settingsState.handleSubmit}>
    <!-- AI文面フィルタ設定 -->
    <section class="settings-section">
      <div class="row wrap section-heading">
        <h6 class="max">AI文面フィルタ（gemini-4-hydrogen）</h6>
        <div class="row tiny-space">
          <label class="switch">
            <input
              type="checkbox"
              aria-label="送信前フィルタを有効にする"
              bind:checked={settingsState.draft.enableAiFilter}
            />
            <span></span>
          </label>
          <span class="switch-caption">送信前フィルタを有効にする</span>
        </div>
      </div>

      <div class="field-block">
        <div class="row wrap tiny-space secret-row">
          <div class="field label border max">
            <input
              id="gemini-api-key"
              type={settingsState.showGeminiKey ? "text" : "password"}
              autocomplete="off"
              placeholder="AIza..."
              bind:value={settingsState.draft.geminiApiKey}
            />
            <label class="active" for="gemini-api-key">Gemini APIキー</label>
          </div>
          <button
            type="button"
            class="border small"
            onclick={settingsState.toggleGeminiKeyVisibility}
          >
            <i>
              {settingsState.showGeminiKey ? "visibility_off" : "visibility"}
            </i>
            <span>{settingsState.showGeminiKey ? "隠す" : "表示"}</span>
          </button>
          <button
            type="button"
            class="border small"
            disabled={settingsState.geminiCheck.loading}
            onclick={() => void settingsState.verifyGeminiApiKey()}
          >
            <i>check_circle</i>
            <span>
              {settingsState.geminiCheck.loading ? "確認中…" : "接続テスト"}
            </span>
          </button>
        </div>

        {#if settingsState.geminiCheck.message}
          <p
            class="field-hint"
            class:is-error={settingsState.geminiCheck.isError}
            class:is-ok={!settingsState.geminiCheck.isError}
          >
            {settingsState.geminiCheck.message}
          </p>
        {:else}
          <p class="field-hint">
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google AI Studio ↗
            </a>
            で発行した APIキー（<code>AIza...</code
            >）を入力します。「接続テスト」はトークンを消費せず有効性を確認します。
          </p>
        {/if}
      </div>

      <div class="field textarea label border">
        <textarea
          id="custom-prompt"
          rows={3}
          placeholder="例: 仕事の愚痴や体調のネガティブな独り言は drop 寄りにしてください。技術メモは pass でOK。"
          bind:value={settingsState.draft.customPrompt}></textarea>
        <label class="active" for="custom-prompt"
          >カスタム判定方針（任意）</label
        >
      </div>
    </section>

    <!-- 投稿先ターゲット管理 -->
    <section class="settings-section">
      <div class="row wrap section-heading">
        <h6 class="max">投稿先（PostTarget）</h6>
        <div class="row tiny-space">
          <button
            type="button"
            class="border small"
            onclick={settingsState.addMisskeyTarget}
          >
            <i>add</i>
            <span>Misskey追加</span>
          </button>
          <button
            type="button"
            class="border small"
            onclick={settingsState.addXTarget}
          >
            <i>add</i>
            <span>X追加</span>
          </button>
        </div>
      </div>

      {#if !settingsState.hasTargets}
        <p class="empty-note">
          投稿先がありません。上のボタンから追加してください。
        </p>
      {:else}
        <div class="target-cards">
          {#each settingsState.draft.targets as target (target.id)}
            {@const status = settingsState.metaStatus[target.id]}
            <article class="border round target-card">
              <div class="row wrap tiny-space target-card-head">
                <span class="type-tag">
                  {target.type === "misskey" ? "Misskey" : "X"}
                </span>
                <label class="switch">
                  <input
                    type="checkbox"
                    aria-label={`${target.name || target.type} を有効にする`}
                    bind:checked={target.enabled}
                  />
                  <span></span>
                </label>
                <span class="switch-caption">有効</span>
                {#if target.accountHandle}
                  <span class="handle-badge">@{target.accountHandle}</span>
                {/if}
                <span class="max"></span>
                <button
                  type="button"
                  class="transparent small delete-btn"
                  onclick={() => settingsState.removeTarget(target.id)}
                >
                  <i>delete</i>
                  <span>削除</span>
                </button>
              </div>

              <div class="field label border">
                <input
                  id={`name-${target.id}`}
                  type="text"
                  bind:value={target.name}
                  placeholder={target.type === "misskey" ? "Misskey.io" : "X"}
                />
                <label class="active" for={`name-${target.id}`}>表示名</label>
              </div>

              {#if target.type === "misskey"}
                <!-- Misskey 固有設定（MiAuth + 接続確認 + 手動トークン） -->
                <div class="field-block">
                  <div class="row wrap tiny-space endpoint-row">
                    <div class="field label border max">
                      <input
                        id={`endpoint-${target.id}`}
                        type="url"
                        bind:value={target.endpoint}
                        placeholder="https://misskey.io"
                      />
                      <label class="active" for={`endpoint-${target.id}`}>
                        Misskey インスタンスURL
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      disabled={status?.loading}
                      onclick={() =>
                        void settingsState.verifyMisskeyTarget(target)}
                    >
                      <i>refresh</i>
                      <span
                        >{status?.loading
                          ? "確認中…"
                          : "接続確認 / 上限取得"}</span
                      >
                    </button>
                  </div>

                  <div class="row wrap tiny-space auth-row">
                    <button
                      type="button"
                      class="small"
                      onclick={() => settingsState.startMisskeyMiAuth(target)}
                    >
                      <i>login</i>
                      <span>MiAuth でワンクリック連携</span>
                    </button>
                    <span class="field-hint">
                      おすすめ: Misskey
                      画面で「許可」を押すだけで必要権限付きトークンを自動取得します。
                    </span>
                  </div>

                  {#if status?.message}
                    <p
                      class="field-hint"
                      class:is-error={status.isError}
                      class:is-ok={!status.isError}
                    >
                      {status.message}
                    </p>
                  {/if}
                </div>

                <div class="field-block">
                  <div class="row tiny-space secret-row">
                    <div class="field label border max">
                      <input
                        id={`token-${target.id}`}
                        type={settingsState.visibleTokens[target.id]
                          ? "text"
                          : "password"}
                        autocomplete="off"
                        bind:value={target.token}
                        placeholder="MiAuth連携で自動入力（手動発行トークンも可）"
                      />
                      <label class="active" for={`token-${target.id}`}>
                        Misskey APIトークン
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      onclick={() =>
                        settingsState.toggleTokenVisibility(target.id)}
                    >
                      <i>
                        {settingsState.visibleTokens[target.id]
                          ? "visibility_off"
                          : "visibility"}
                      </i>
                      <span>
                        {settingsState.visibleTokens[target.id]
                          ? "隠す"
                          : "表示"}
                      </span>
                    </button>
                  </div>
                  <p class="field-hint">
                    手動発行時の必須権限: <strong>ドライブを操作する</strong>
                    (<code>write:drive</code>)・<strong
                      >ノートを作成・削除する</strong
                    >
                    (<code>write:notes</code>)。ユーザー名表示には任意で
                    <strong>アカウントの情報を見る</strong>
                    (<code>read:account</code>)。
                  </p>
                </div>
              {:else}
                <!-- X 固有設定（3モード選択: Web Intent / Workers OAuth / 外部中継URL） -->
                {@const xMode = target.xMode ?? "intent"}
                <div class="field-block">
                  <span class="mini-label">X 連携方式</span>
                  <nav class="group connected mode-nav" aria-label="X連携方式">
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "intent"}
                      onclick={() =>
                        settingsState.setXMode(target.id, "intent")}
                    >
                      無料 Web Intent
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "oauth"}
                      onclick={() => settingsState.setXMode(target.id, "oauth")}
                    >
                      OAuth 自動投稿
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "relay"}
                      onclick={() => settingsState.setXMode(target.id, "relay")}
                    >
                      外部中継URL
                    </button>
                  </nav>

                  {#if xMode === "intent"}
                    <p class="field-hint">
                      APIキー・課金不要。送信時に X
                      の公式投稿画面へ本文を自動入力して開きます（添付ファイルは
                      X 側画面で手動追加します）。
                    </p>
                  {:else if xMode === "oauth"}
                    <div class="row wrap tiny-space auth-row">
                      {#if settingsState.xOAuthSession.connected}
                        <span class="field-hint is-ok">
                          連携済み:
                          {settingsState.xOAuthSession.username
                            ? `@${settingsState.xOAuthSession.username}`
                            : "ログイン中"}
                        </span>
                        <button
                          type="button"
                          class="border small"
                          onclick={() =>
                            void settingsState.logoutXOAuth(target.id)}
                        >
                          <i>logout</i>
                          <span>連携解除</span>
                        </button>
                      {:else if settingsState.xOAuthSession.configured}
                        <button
                          type="button"
                          class="small"
                          onclick={() => settingsState.startXOAuth(target)}
                        >
                          <i>login</i>
                          <span>X でログインして連携（OAuth 2.0）</span>
                        </button>
                      {:else}
                        <p class="field-hint is-error">
                          Cloudflare Workers に <code>X_CLIENT_ID</code>
                          が未設定です。Worker Secrets に設定（Callback URL:
                          <code>https://poto.ank.red/api/x/callback</code
                          >）するか、無料の Web Intent をご利用ください。
                        </p>
                      {/if}
                    </div>
                    <p class="field-hint">
                      Cloudflare Workers 同居の <code>/api/x/*</code> を利用します（X
                      API の従量課金クレジットが必要。X宛ての AVIF のみ JPEG へ自動変換）。
                    </p>
                  {:else}
                    <div class="field label border">
                      <input
                        id={`endpoint-${target.id}`}
                        type="url"
                        bind:value={target.endpoint}
                        placeholder="https://your-worker.workers.dev/x/post"
                      />
                      <label class="active" for={`endpoint-${target.id}`}>
                        中継エンドポイントURL
                      </label>
                    </div>
                    <p class="field-hint">
                      <code>POST multipart/form-data</code>（<code>text</code>,
                      <code>files</code>）を受け取り
                      <code>{"{ id, url }"}</code> を返す中継プロキシURLを指定します。
                    </p>

                    <div class="row tiny-space secret-row">
                      <div class="field label border max">
                        <input
                          id={`token-${target.id}`}
                          type={settingsState.visibleTokens[target.id]
                            ? "text"
                            : "password"}
                          autocomplete="off"
                          bind:value={target.token}
                          placeholder="Authorization: Bearer に付与するトークン（任意）"
                        />
                        <label class="active" for={`token-${target.id}`}>
                          中継用 Bearer トークン（任意）
                        </label>
                      </div>
                      <button
                        type="button"
                        class="border small"
                        onclick={() =>
                          settingsState.toggleTokenVisibility(target.id)}
                      >
                        <i>
                          {settingsState.visibleTokens[target.id]
                            ? "visibility_off"
                            : "visibility"}
                        </i>
                        <span>
                          {settingsState.visibleTokens[target.id]
                            ? "隠す"
                            : "表示"}
                        </span>
                      </button>
                    </div>
                  {/if}
                </div>
              {/if}

              <div class="numeric-row">
                <div class="field label border">
                  <input
                    id={`max-text-${target.id}`}
                    type="number"
                    min={1}
                    bind:value={target.maxTextLength}
                  />
                  <label class="active" for={`max-text-${target.id}`}>
                    最大文字数
                  </label>
                </div>

                <div class="field label border">
                  <input
                    id={`max-files-${target.id}`}
                    type="number"
                    min={1}
                    max={20}
                    bind:value={target.maxFiles}
                  />
                  <label class="active" for={`max-files-${target.id}`}>
                    最大添付枚数
                  </label>
                </div>
              </div>
              {#if target.type === "misskey"}
                <p class="field-hint">
                  Misskey は API
                  から最大添付枚数を取得できないため、インスタンス上限に合わせて手動調整できます（既定:
                  16枚）。
                </p>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <!-- 永続ストレージ保護ステータス -->
    <div class="row wrap storage-banner">
      <span class="max">
        永続ストレージ保護 (<code>navigator.storage.persist()</code>)
      </span>
      <strong class:is-persisted={storagePersisted}>
        {storagePersisted ? "保護済み (Persisted)" : "未保護（ブラウザ判断）"}
      </strong>
    </div>

    <!-- フッターボタン -->
    <nav class="right-align tiny-space modal-footer">
      <button type="button" class="transparent" onclick={onClose}>
        キャンセル
      </button>
      <button type="submit">
        <i>save</i>
        <span>設定を保存</span>
      </button>
    </nav>
  </form>
</dialog>

<style>
  .settings-dialog {
    inline-size: min(700px, calc(100vw - 1.5rem));
    max-block-size: min(88dvh, 860px);
    padding: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    flex-wrap: wrap;
    padding: 1.05rem 1.25rem;
    border-bottom: 1px solid var(--outline-variant);
    background: var(--surface-container-high);
  }

  .header-text {
    min-width: 0;
  }

  .header-text h5 {
    font-size: 1.12rem;
    font-weight: 700;
  }

  .modal-subtitle {
    margin-top: 0.25rem;
    font-size: 0.78rem;
    color: var(--on-surface-variant);
  }

  .modal-form {
    overflow-y: auto;
    padding: 1.15rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .section-heading h6 {
    font-size: 0.95rem;
    font-weight: 700;
  }

  .switch-caption {
    font-size: 0.84rem;
    color: var(--on-surface-variant);
  }

  .field-block {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .secret-row,
  .endpoint-row,
  .auth-row {
    align-items: center;
  }

  .secret-row > .field,
  .endpoint-row > .field {
    min-width: 0;
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .target-cards {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .target-card {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.95rem;
    background: var(--surface-container);
  }

  .target-card-head {
    padding-bottom: 0.25rem;
  }

  .type-tag {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    padding: 0.16rem 0.5rem;
    border-radius: 0.4rem;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .handle-badge {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    padding: 0.12rem 0.5rem;
    border-radius: 999px;
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .delete-btn {
    color: var(--error);
  }

  .numeric-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .field-hint {
    font-size: 0.76rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }

  .field-hint a {
    color: var(--primary);
    text-decoration: underline;
  }

  .field-hint.is-ok {
    color: var(--primary);
  }

  .field-hint.is-error {
    color: var(--error);
  }

  .empty-note {
    font-size: 0.85rem;
    color: var(--on-surface-variant);
  }

  .storage-banner {
    padding: 0.7rem 0.9rem;
    border-radius: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    font-size: 0.82rem;
    color: var(--on-surface-variant);
  }

  .storage-banner strong.is-persisted {
    color: var(--primary);
  }

  .modal-footer {
    padding-top: 0.75rem;
    border-top: 1px solid var(--outline-variant);
  }
</style>
