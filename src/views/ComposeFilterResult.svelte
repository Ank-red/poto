<script lang="ts">
  import type { FilterViewModel } from "../states/appState.svelte.ts";

  interface FilterResultProps {
    view: FilterViewModel;
    editableRevisedText?: string;
    disabled?: boolean;
    onPostOriginal: () => void;
    onPostRevised: () => void;
    onTuckOff: () => void;
    onPostWithoutFilter: () => void;
    onCancelFilter: () => void;
    onOpenSettings: () => void;
    onDismiss: () => void;
  }

  let {
    view,
    editableRevisedText = $bindable(""),
    disabled = false,
    onPostOriginal,
    onPostRevised,
    onTuckOff,
    onPostWithoutFilter,
    onCancelFilter,
    onOpenSettings,
    onDismiss,
  }: FilterResultProps = $props();
</script>

<!-- AI文面フィルタ判定結果・修正比較・退避確認パネル -->
{#if view.mode !== "hidden"}
  <article
    class="border filter-panel poto-stack"
    class:is-pass={view.mode === "pass"}
    class:is-revise={view.mode === "revise"}
    class:is-drop={view.mode === "drop"}
    class:is-error={view.mode === "error"}
    role={view.mode === "error" ? "alert" : "status"}
    aria-live="polite"
  >
    <!-- 判定見出し -->
    <div class="row tiny-space wrap status-header">
      {#if view.mode === "loading"}
        <progress class="circle small"></progress>
      {:else}
        <span class="status-pill">{view.pillLabel}</span>
      {/if}
      <strong class="max">{view.headline}</strong>

      {#if view.mode === "loading"}
        <button type="button" class="border small" onclick={onCancelFilter}>
          <i aria-hidden="true">close</i>
          <span>キャンセル</span>
        </button>
      {:else if view.mode === "pass"}
        <button
          type="button"
          class="circle transparent small"
          aria-label="判定結果を閉じる"
          onclick={onDismiss}
        >
          <i aria-hidden="true">close</i>
        </button>
      {/if}
    </div>

    <p class="reason-text">{view.description}</p>

    <!-- エラー時の代替アクション -->
    {#if view.mode === "error"}
      <nav class="wrap tiny-space">
        <button
          type="button"
          class="border small"
          {disabled}
          onclick={onOpenSettings}
        >
          <i aria-hidden="true">settings</i>
          <span>設定を開く</span>
        </button>
        <button
          type="button"
          class="small"
          {disabled}
          onclick={onPostWithoutFilter}
        >
          <i aria-hidden="true">send</i>
          <span>フィルタなしで投稿する</span>
        </button>
        <button
          type="button"
          class="transparent small"
          {disabled}
          onclick={onDismiss}
        >
          編集に戻る
        </button>
      </nav>
    {/if}

    <!-- revise: 元文面と修正案の比較・選択UI -->
    {#if view.mode === "revise"}
      <div class="compare-grid">
        <div class="compare-box poto-stack">
          <span class="compare-label">元の文面</span>
          <p class="original-preview">{view.originalText}</p>
        </div>

        <div class="compare-box is-suggested poto-stack">
          <div class="field textarea label border">
            <textarea
              id="poto-revised-text"
              class="active"
              rows={4}
              bind:value={editableRevisedText}
              {disabled}></textarea>
            <label class="active" for="poto-revised-text">
              修正案（投稿前に編集可能）
            </label>
          </div>
          <div class="row wrap tiny-space revised-meta">
            <span class="revised-count">{view.revisedLength} 文字</span>
            {#if view.revisedOverLimitLabel}
              <span class="revised-warn">{view.revisedOverLimitLabel}</span>
            {/if}
          </div>
        </div>
      </div>

      <nav class="wrap tiny-space">
        <button
          type="button"
          class="small"
          disabled={!view.canPostRevised}
          onclick={onPostRevised}
        >
          <i aria-hidden="true">auto_fix_high</i>
          <span>修正案で投稿する</span>
        </button>
        <button
          type="button"
          class="border small"
          {disabled}
          onclick={onPostOriginal}
        >
          元の文面のまま投稿
        </button>
        <button
          type="button"
          class="transparent small"
          {disabled}
          onclick={onDismiss}
        >
          編集に戻る
        </button>
      </nav>
    {/if}

    <!-- drop: 非公開ログへ退避 または 強制投稿 -->
    {#if view.mode === "drop"}
      <div class="compare-box poto-stack">
        <span class="compare-label">対象テキスト</span>
        <p class="original-preview">{view.originalText}</p>
      </div>

      <nav class="wrap tiny-space">
        <button
          type="button"
          class="small tuck-button"
          {disabled}
          onclick={onTuckOff}
        >
          <i aria-hidden="true">inventory_2</i>
          <span>非公開ログへ保存して終了</span>
        </button>
        <button
          type="button"
          class="border small"
          {disabled}
          onclick={onPostOriginal}
        >
          そのまま強制投稿
        </button>
        <button
          type="button"
          class="transparent small"
          {disabled}
          onclick={onDismiss}
        >
          編集に戻る
        </button>
      </nav>
    {/if}
  </article>
{/if}

<style>
  .filter-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem 1.1rem;
    border-radius: 1rem;
  }

  .filter-panel.is-pass {
    background: color-mix(
      in srgb,
      var(--primary-container) 30%,
      var(--surface-container-low)
    );
    border-color: var(--primary);
  }

  .filter-panel.is-revise {
    background: color-mix(
      in srgb,
      var(--poto-amber) 10%,
      var(--surface-container-low)
    );
    border-color: var(--poto-amber);
  }

  .filter-panel.is-drop {
    background: color-mix(
      in srgb,
      var(--poto-plum) 11%,
      var(--surface-container-low)
    );
    border-color: var(--poto-plum);
  }

  .filter-panel.is-error {
    background: color-mix(
      in srgb,
      var(--error-container) 35%,
      var(--surface-container-low)
    );
    border-color: var(--error);
  }

  .status-header {
    align-items: center;
    font-size: 0.94rem;
  }

  .status-header strong {
    min-width: 0;
  }

  .status-pill {
    padding: 0.2rem 0.55rem;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--on-surface);
    background: var(--surface-container-highest);
    border-radius: 999px;
  }

  .is-pass .status-pill {
    color: var(--on-primary-container);
    background: var(--primary-container);
  }

  .is-revise .status-pill {
    color: var(--poto-amber);
    background: color-mix(in srgb, var(--poto-amber) 24%, transparent);
  }

  .is-drop .status-pill {
    color: var(--poto-plum);
    background: color-mix(in srgb, var(--poto-plum) 26%, transparent);
  }

  .is-error .status-pill {
    color: var(--on-error-container);
    background: var(--error-container);
  }

  .reason-text {
    font-size: 0.9rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .compare-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .compare-box {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: 0.75rem;
  }

  .compare-box.is-suggested {
    padding: 0.65rem;
    border-color: color-mix(in srgb, var(--poto-amber) 45%, transparent);
  }

  .compare-label {
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .original-preview {
    font-size: 0.9rem;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .revised-meta {
    justify-content: space-between;
    padding-inline: 0.25rem;
    font-size: 0.75rem;
  }

  .revised-count {
    font-family: var(--font-mono);
    color: var(--on-surface-variant);
  }

  .revised-warn {
    font-weight: 600;
    color: var(--poto-amber);
  }

  .tuck-button {
    color: var(--poto-on-plum);
    background: var(--poto-plum);
  }

  @media (max-width: 640px) {
    .compare-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
