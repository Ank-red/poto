<!-- 投稿本文入力・添付管理（D&D・貼り付け・並べ替え）を担う疎結合な送信フォーム部品 -->
<script lang="ts">
  import { Badge, Button, Callout, Icon } from "aquarim/svelte";
  import { onDestroy } from "svelte";
  import { SendState } from "../states/sendState.svelte.ts";
  import type { SendProps } from "../states/sendState.svelte.ts";
  import FieldSendLightbox from "./FieldSendLightbox.svelte";

  let {
    maxFiles = 20,
    disabled = false,
    initialText = "",
    initialFiles = [],
    onDraftChange,
    onSubmit,
  }: SendProps = $props();

  // svelte-ignore state_referenced_locally
  const sendState = new SendState({
    maxFiles,
    disabled,
    initialText,
    initialFiles,
    onDraftChange,
    onSubmit,
  });

  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let fileInputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    sendState.syncProps({ maxFiles, disabled, onDraftChange, onSubmit });
  });

  $effect(() => {
    void sendState.text;
    sendState.resizeTextarea(textareaEl);
  });

  onDestroy(sendState.destroy);

  function openFilePicker(): void {
    if (sendState.disabled || sendState.remainingSlots === 0) {
      return;
    }
    fileInputEl?.click();
  }
</script>

<article
  class={[
    "send-shell aq-stack aq-gap-3",
    sendState.isDragging && "is-dragging",
    sendState.disabled && "is-disabled",
  ]}
  aria-label="投稿作成フォーム"
  ondragenter={sendState.handleDragEnter}
  ondragover={sendState.handleDragOver}
  ondragleave={sendState.handleDragLeave}
  ondrop={sendState.handleDrop}
>
  {#if sendState.isDragging}
    <div class="drop-overlay" aria-hidden="true">
      <div class="drop-overlay-card aq-stack aq-gap-1">
        <Icon name="upload_file" size="1.75rem" />
        <span class="drop-title">ここにドロップして添付</span>
        <span class="drop-sub aq-muted">
          AVIF画像は変換せずそのまま保持されます（残り {sendState.remainingSlots}
          件）
        </span>
      </div>
    </div>
  {/if}

  <div class="textarea-wrap">
    <textarea
      bind:this={textareaEl}
      class="composer-input"
      value={sendState.text}
      disabled={sendState.disabled}
      rows={5}
      placeholder="いま考えていることを書く…（画像はドロップや貼り付けでも添付可）"
      aria-label="投稿本文"
      oninput={sendState.handleTextInput}
      onkeydown={sendState.handleKeyDown}
      onpaste={sendState.handlePaste}></textarea>
  </div>

  {#if sendState.hasAttachments}
    <div class="attachments-area aq-stack aq-gap-2">
      <div class="aq-cluster attachments-header">
        <span class="aq-muted">
          添付メディア
          <strong class="aq-mono"
            >{sendState.attachmentCount} / {sendState.maxFiles}</strong
          >
        </span>
        {#if sendState.canClearAll}
          <Button
            variant="text"
            size="sm"
            icon="delete_sweep"
            disabled={sendState.disabled}
            onClick={sendState.clearAttachments}
          >
            すべて外す
          </Button>
        {/if}
      </div>

      <ul class="thumb-grid" aria-label="添付ファイル一覧">
        {#each sendState.items as item, index (item.id)}
          <li class="thumb-card aq-stack aq-gap-1">
            <div class="thumb-media">
              <button
                type="button"
                class="thumb-preview-trigger"
                aria-label={`${item.file.name} を拡大表示`}
                onclick={() => sendState.openPreview(item.id)}
              >
                {#if item.isVideo}
                  <video
                    src={item.previewUrl}
                    muted
                    playsinline
                    preload="metadata"
                    aria-label={item.file.name}
                  ></video>
                {:else}
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    loading="lazy"
                  />
                {/if}
              </button>

              <span class="thumb-index aq-mono">{index + 1}</span>
              <span class={["format-badge aq-mono", item.isAvif && "is-avif"]}>
                {item.formatLabel}
              </span>

              <button
                type="button"
                class="overlay-icon-btn remove-button"
                aria-label={`${item.file.name} を削除`}
                disabled={sendState.disabled}
                onclick={() => sendState.removeAttachment(item.id)}
              >
                <Icon name="close" size="1rem" />
              </button>

              {#if sendState.items.length > 1}
                <div class="reorder-controls">
                  <button
                    type="button"
                    class="overlay-icon-btn"
                    aria-label={`${item.file.name} を前へ移動`}
                    disabled={sendState.disabled || index === 0}
                    onclick={() => sendState.moveAttachment(item.id, -1)}
                  >
                    <Icon name="chevron_left" size="1rem" />
                  </button>
                  <button
                    type="button"
                    class="overlay-icon-btn"
                    aria-label={`${item.file.name} を後ろへ移動`}
                    disabled={sendState.disabled ||
                      index === sendState.items.length - 1}
                    onclick={() => sendState.moveAttachment(item.id, 1)}
                  >
                    <Icon name="chevron_right" size="1rem" />
                  </button>
                </div>
              {/if}
            </div>

            <div class="thumb-meta" title={item.file.name}>
              <span class="aq-truncate">{item.file.name}</span>
              <span class="thumb-size aq-mono">{item.sizeLabel}</span>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if sendState.limitNotice}
    <Callout tone="warning">{sendState.limitNotice}</Callout>
  {/if}

  <nav class="composer-footer" aria-label="投稿操作">
    <div class="aq-cluster aq-gap-2">
      <input
        bind:this={fileInputEl}
        type="file"
        multiple
        accept="image/*,image/avif,video/*"
        class="hidden-file-input"
        tabindex={-1}
        onchange={sendState.handleFileInputChange}
      />

      <Button
        variant="outlined"
        size="sm"
        icon="image"
        disabled={sendState.disabled || sendState.remainingSlots === 0}
        onClick={openFilePicker}
      >
        画像・動画
      </Button>
      <Badge
        value={`${sendState.attachmentCount} / ${sendState.maxFiles}`}
        tone="neutral"
      />
      <span class="char-counter aq-mono aq-muted" aria-live="polite">
        {sendState.charCount} 文字
      </span>
    </div>

    <div class="aq-cluster aq-gap-2 footer-right">
      <span class="shortcut-hint aq-mono aq-muted">Ctrl+Enter</span>
      <Button
        variant="filled"
        icon="send"
        disabled={!sendState.canSubmit}
        onClick={sendState.triggerSubmit}
      >
        {sendState.disabled ? "処理中…" : "送信"}
      </Button>
    </div>
  </nav>
</article>

<FieldSendLightbox
  previewItem={sendState.previewItem}
  previewIndex={sendState.previewIndex}
  totalCount={sendState.items.length}
  onClose={sendState.closePreview}
  onStep={sendState.stepPreview}
/>

<style>
  .send-shell {
    position: relative;
    padding: var(--aq-space-4);
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-lg);
    transition:
      border-color 140ms ease,
      box-shadow 140ms ease;
  }

  .send-shell:focus-within {
    border-color: var(--primary);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 20%, transparent);
  }

  .send-shell.is-dragging {
    border-color: var(--primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 28%, transparent);
  }

  .send-shell.is-disabled {
    opacity: 0.78;
  }

  .drop-overlay {
    position: absolute;
    inset: 0;
    z-index: var(--aq-z-sticky);
    display: flex;
    justify-content: center;
    align-items: center;
    background-color: color-mix(in srgb, var(--surface) 88%, transparent);
    border-radius: inherit;
    backdrop-filter: blur(4px);
    pointer-events: none;
  }

  .drop-overlay-card {
    align-items: center;
    padding: var(--aq-space-5) var(--aq-space-6);
    text-align: center;
    border: 1.5px dashed var(--primary);
    border-radius: var(--aq-radius-md);
  }

  .drop-title {
    font-size: 0.98rem;
    font-weight: 600;
  }

  .drop-sub {
    font-size: 0.8rem;
  }

  .textarea-wrap {
    inline-size: 100%;
    min-inline-size: 0;
  }

  .composer-input {
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: 8rem;
    max-block-size: 24rem;
    padding: 0.15rem 0.1rem;
    font: inherit;
    font-size: 1rem;
    line-height: 1.65;
    color: var(--on-surface);
    background: transparent;
    border: none;
    outline: none;
    resize: none;
  }

  .composer-input::placeholder {
    color: var(--on-surface-variant);
    opacity: 0.75;
  }

  .attachments-area {
    padding-block-start: var(--aq-space-3);
    border-block-start: 1px solid var(--outline-variant);
  }

  .attachments-header {
    justify-content: space-between;
    align-items: center;
    font-size: 0.82rem;
  }

  .thumb-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: var(--aq-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .thumb-card {
    min-inline-size: 0;
  }

  .thumb-media {
    position: relative;
    aspect-ratio: 1 / 1;
    overflow: hidden;
    background-color: var(--surface-container-highest);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .thumb-preview-trigger {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    padding: 0;
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .thumb-preview-trigger img,
  .thumb-preview-trigger video {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    object-fit: cover;
  }

  .thumb-index {
    position: absolute;
    inset-block-start: 0.35rem;
    inset-inline-start: 0.35rem;
    display: inline-flex;
    justify-content: center;
    align-items: center;
    min-inline-size: 1.25rem;
    block-size: 1.25rem;
    padding-inline: 0.3rem;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--surface-container-lowest);
    background-color: color-mix(in srgb, var(--on-surface) 78%, transparent);
    border-radius: var(--aq-radius-full);
    pointer-events: none;
  }

  .format-badge {
    position: absolute;
    inset-block-end: 0.35rem;
    inset-inline-start: 0.35rem;
    padding: 0.1rem 0.38rem;
    font-size: 0.64rem;
    font-weight: 600;
    color: var(--surface-container-lowest);
    background-color: color-mix(in srgb, var(--on-surface) 78%, transparent);
    border-radius: var(--aq-radius-xs);
    pointer-events: none;
  }

  .format-badge.is-avif {
    color: var(--on-primary-container);
    background-color: var(--primary-container);
  }

  .overlay-icon-btn {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    inline-size: 1.85rem;
    block-size: 1.85rem;
    padding: 0;
    color: var(--surface-container-lowest);
    background-color: color-mix(in srgb, var(--on-surface) 78%, transparent);
    border: none;
    border-radius: var(--aq-radius-full);
    cursor: pointer;
  }

  .overlay-icon-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }

  .remove-button {
    position: absolute;
    inset-block-start: 0.25rem;
    inset-inline-end: 0.25rem;
  }

  .remove-button:hover:not(:disabled) {
    color: var(--on-error);
    background-color: var(--error);
  }

  .reorder-controls {
    position: absolute;
    inset-block-end: 0.25rem;
    inset-inline-end: 0.25rem;
    display: inline-flex;
    gap: 0.25rem;
  }

  .thumb-meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.3rem;
    min-inline-size: 0;
    font-size: 0.72rem;
    color: var(--on-surface-variant);
  }

  .thumb-size {
    flex-shrink: 0;
    font-size: 0.68rem;
  }

  .composer-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: var(--aq-space-2);
    padding-block-start: var(--aq-space-3);
    border-block-start: 1px solid var(--outline-variant);
  }

  .footer-right {
    margin-inline-start: auto;
  }

  .hidden-file-input {
    display: none;
  }

  .char-counter {
    font-size: 0.8rem;
    white-space: nowrap;
  }

  .shortcut-hint {
    font-size: 0.74rem;
  }

  @media (max-width: 600px) {
    .shortcut-hint {
      display: none;
    }

    .thumb-grid {
      grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
    }
  }
</style>
