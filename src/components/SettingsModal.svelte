<script lang="ts">
  import type { AppSettings } from "../core/types";
  import { SettingsState } from "../states/settingsState.svelte.ts";

  interface SettingsModalProps {
    open: boolean;
    settings: AppSettings;
    storagePersisted: boolean;
    onSave: (nextSettings: AppSettings) => void;
    onClose: () => void;
  }

  let {
    open,
    settings,
    storagePersisted,
    onSave,
    onClose,
  }: SettingsModalProps = $props();

  const settingsState = new SettingsState({
    onSave: (next) => onSave(next),
    onClose: () => onClose(),
  });

  $effect(() => {
    if (open) {
      settingsState.openFrom(settings);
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
        APIキー・投稿先設定は端末内の LocalStorage
        に保存されます（個人利用向け）。
      </p>
    </div>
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

      <div class="row tiny-space secret-row">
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
          <i>{settingsState.showGeminiKey ? "visibility_off" : "visibility"}</i>
          <span>{settingsState.showGeminiKey ? "隠す" : "表示"}</span>
        </button>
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
              <div class="row tiny-space target-card-head">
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
                <span class="switch-caption max">有効</span>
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

              <div class="endpoint-block">
                <div class="row tiny-space endpoint-row">
                  <div class="field label border max">
                    <input
                      id={`endpoint-${target.id}`}
                      type="url"
                      bind:value={target.endpoint}
                      placeholder={target.type === "misskey"
                        ? "https://misskey.io"
                        : "https://your-worker.workers.dev/x/post"}
                    />
                    <label class="active" for={`endpoint-${target.id}`}>
                      {target.type === "misskey"
                        ? "インスタンスURL"
                        : "中継エンドポイントURL"}
                    </label>
                  </div>
                  {#if target.type === "misskey"}
                    <button
                      type="button"
                      class="border small"
                      disabled={status?.loading}
                      onclick={() =>
                        void settingsState.fetchMisskeyMeta(target)}
                    >
                      <i>refresh</i>
                      <span>{status?.loading ? "取得中…" : "/api/meta"}</span>
                    </button>
                  {/if}
                </div>

                {#if status?.message}
                  <p
                    class="field-hint"
                    class:is-error={status.isError}
                    class:is-ok={!status.isError}
                  >
                    {status.message}
                  </p>
                {:else if target.type === "x"}
                  <p class="field-hint">
                    CORS・OAuth制約を回避するため、multipart/form-data (<code
                      >text</code
                    >,
                    <code>files</code>) を受け取る中継プロキシURLを指定します。
                  </p>
                {/if}
              </div>

              <div class="row tiny-space secret-row">
                <div class="field label border max">
                  <input
                    id={`token-${target.id}`}
                    type={settingsState.visibleTokens[target.id]
                      ? "text"
                      : "password"}
                    autocomplete="off"
                    bind:value={target.token}
                    placeholder={target.type === "misskey"
                      ? "ドライブ・ノート作成権限のあるトークン"
                      : "Authorization: Bearer に付与するトークン"}
                  />
                  <label class="active" for={`token-${target.id}`}>
                    {target.type === "misskey"
                      ? "Misskey APIトークン"
                      : "中継用 Bearer トークン（任意）"}
                  </label>
                </div>
                <button
                  type="button"
                  class="border small"
                  onclick={() => settingsState.toggleTokenVisibility(target.id)}
                >
                  <i>
                    {settingsState.visibleTokens[target.id]
                      ? "visibility_off"
                      : "visibility"}
                  </i>
                  <span
                    >{settingsState.visibleTokens[target.id]
                      ? "隠す"
                      : "表示"}</span
                  >
                </button>
              </div>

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
    inline-size: min(680px, calc(100vw - 1.5rem));
    max-block-size: min(88dvh, 840px);
    padding: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 1.1rem 1.25rem;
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
    font-size: 0.8rem;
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

  .secret-row,
  .endpoint-row {
    align-items: center;
  }

  .secret-row > .field,
  .endpoint-row > .field {
    min-width: 0;
  }

  .endpoint-block {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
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
    line-height: 1.45;
    color: var(--on-surface-variant);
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
