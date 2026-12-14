<script module lang="ts">
  export type { SendPayload, SendProps } from "../states/sendState.svelte.ts";
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import { SendState, type SendProps } from "../states/sendState.svelte.ts";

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
  let lightboxEl = $state<HTMLDialogElement | null>(null);
  let lightboxOverlayEl = $state<HTMLDivElement | null>(null);

  const LIGHTBOX_FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(", ");

  $effect(() => {
    sendState.syncProps({ maxFiles, disabled, onDraftChange, onSubmit });
  });

  $effect(() => {
    void sendState.text;
    sendState.resizeTextarea(textareaEl);
  });

  // ライトボックス開放時のフォーカス移動・背景 inert 化・Tab トラップ・閉時フォーカス復帰（Send.svelte 内で疎結合完結）
  $effect(() => {
    const isPreviewOpen = sendState.previewItem !== null;
    const dialog = lightboxEl;
    if (!isPreviewOpen || !dialog) {
      return;
    }

    const previousFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const inertSnapshots: Array<{ el: HTMLElement; prevInert: boolean }> = [];
    let current: HTMLElement | null = dialog;
    while (current && current.parentElement && current !== document.body) {
      const parent: HTMLElement = current.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (
          sibling instanceof HTMLElement &&
          sibling !== current &&
          sibling !== lightboxOverlayEl
        ) {
          inertSnapshots.push({ el: sibling, prevInert: sibling.inert });
          sibling.inert = true;
        }
      }
      current = parent;
    }

    const getFocusables = (): HTMLElement[] =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(LIGHTBOX_FOCUSABLE_SELECTOR),
      ).filter((el) => {
        if (el.hasAttribute("disabled") || el.closest("[inert]")) {
          return false;
        }
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden";
      });

    let cancelled = false;
    const frameId = requestAnimationFrame(() => {
      if (cancelled || dialog.inert) {
        return;
      }
      const focusables = getFocusables();
      (focusables[0] ?? dialog).focus({ preventScroll: true });
    });

    const handleTabTrap = (event: KeyboardEvent): void => {
      if (event.key !== "Tab" || dialog.inert) {
        return;
      }
      const focusables = getFocusables();
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleTabTrap);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
      document.removeEventListener("keydown", handleTabTrap);
      for (const snap of inertSnapshots) {
        snap.el.inert = snap.prevInert;
      }
      if (previousFocused?.isConnected) {
        requestAnimationFrame(() => {
          if (
            previousFocused.isConnected &&
            !previousFocused.closest("[inert]")
          ) {
            previousFocused.focus({ preventScroll: true });
          }
        });
      }
    };
  });

  onDestroy(sendState.destroy);

  function openFilePicker(): void {
    if (sendState.disabled || sendState.remainingSlots === 0) {
      return;
    }
    fileInputEl?.click();
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (!sendState.previewItem) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      sendState.closePreview();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      sendState.stepPreview(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      sendState.stepPreview(1);
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- 汎用入力・添付シェル（D&D・貼り付け対応） -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article
  class="border send-shell poto-stack"
  class:is-dragging={sendState.isDragging}
  class:is-disabled={sendState.disabled}
  aria-label="投稿作成フォーム"
  ondragenter={sendState.handleDragEnter}
  ondragover={sendState.handleDragOver}
  ondragleave={sendState.handleDragLeave}
  ondrop={sendState.handleDrop}
>
  <!-- ドラッグ＆ドロップ案内オーバーレイ -->
  {#if sendState.isDragging}
    <div class="drop-overlay" aria-hidden="true">
      <div class="drop-overlay-card poto-stack">
        <i aria-hidden="true">upload_file</i>
        <span class="drop-title">ここにドロップして添付</span>
        <span class="drop-sub">
          AVIF画像は変換せずそのまま保持されます（残り {sendState.remainingSlots}
          件）
        </span>
      </div>
    </div>
  {/if}

  <!-- 本文入力エリア -->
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

  <!-- 添付サムネイル一覧 -->
  {#if sendState.hasAttachments}
    <div class="attachments-area poto-stack">
      <div class="row attachments-header">
        <span class="max">
          添付メディア <strong
            >{sendState.attachmentCount} / {sendState.maxFiles}</strong
          >
        </span>
        {#if sendState.canClearAll}
          <button
            type="button"
            class="transparent small"
            disabled={sendState.disabled}
            onclick={sendState.clearAttachments}
          >
            <i aria-hidden="true">delete_sweep</i>
            <span>すべて外す</span>
          </button>
        {/if}
      </div>

      <ul class="thumb-grid" aria-label="添付ファイル一覧">
        {#each sendState.items as item, index (item.id)}
          <li class="thumb-card poto-stack">
            <div class="thumb-media">
              <button
                type="button"
                class="transparent thumb-preview-trigger"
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
                    class="responsive"
                    src={item.previewUrl}
                    alt={item.file.name}
                    loading="lazy"
                  />
                {/if}
              </button>

              <span class="thumb-index">{index + 1}</span>
              <span class="format-badge" class:is-avif={item.isAvif}>
                {item.formatLabel}
              </span>

              <button
                type="button"
                class="circle small remove-button"
                aria-label={`${item.file.name} を削除`}
                disabled={sendState.disabled}
                onclick={() => sendState.removeAttachment(item.id)}
              >
                <i aria-hidden="true">close</i>
              </button>

              {#if sendState.items.length > 1}
                <div class="reorder-controls">
                  <button
                    type="button"
                    class="reorder-btn"
                    aria-label={`${item.file.name} を前へ移動`}
                    disabled={sendState.disabled || index === 0}
                    onclick={() => sendState.moveAttachment(item.id, -1)}
                  >
                    <i aria-hidden="true">chevron_left</i>
                  </button>
                  <button
                    type="button"
                    class="reorder-btn"
                    aria-label={`${item.file.name} を後ろへ移動`}
                    disabled={sendState.disabled ||
                      index === sendState.items.length - 1}
                    onclick={() => sendState.moveAttachment(item.id, 1)}
                  >
                    <i aria-hidden="true">chevron_right</i>
                  </button>
                </div>
              {/if}
            </div>

            <div class="thumb-meta" title={item.file.name}>
              <span class="thumb-name">{item.file.name}</span>
              <span class="thumb-size">{item.sizeLabel}</span>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <!-- 上限・非対応ファイルの通知 -->
  {#if sendState.limitNotice}
    <p class="limit-notice" role="status">{sendState.limitNotice}</p>
  {/if}

  <!-- フッター操作バー -->
  <nav class="composer-footer">
    <div class="row tiny-space footer-left">
      <input
        bind:this={fileInputEl}
        type="file"
        multiple
        accept="image/*,image/avif,video/*"
        class="hidden-file-input"
        tabindex={-1}
        onchange={sendState.handleFileInputChange}
      />

      <button
        type="button"
        class="border small attach-button"
        disabled={sendState.disabled || sendState.remainingSlots === 0}
        onclick={openFilePicker}
      >
        <i aria-hidden="true">image</i>
        <span>画像・動画</span>
        <span class="count-pill">
          {sendState.attachmentCount} / {sendState.maxFiles}
        </span>
      </button>

      <span class="char-counter" aria-live="polite">
        {sendState.charCount} 文字
      </span>
    </div>

    <div class="row tiny-space footer-right">
      <span class="shortcut-hint">Ctrl+Enter</span>
      <button
        type="button"
        class="submit-button"
        disabled={!sendState.canSubmit}
        onclick={sendState.triggerSubmit}
      >
        <i aria-hidden="true">send</i>
        <span>{sendState.disabled ? "処理中…" : "送信"}</span>
      </button>
    </div>
  </nav>
</article>

<!-- 添付メディア拡大プレビューモーダル -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  bind:this={lightboxOverlayEl}
  class="overlay blur"
  class:active={sendState.previewItem !== null}
  onclick={sendState.closePreview}
></div>

<dialog
  bind:this={lightboxEl}
  tabindex={-1}
  class="lightbox-dialog poto-stack"
  class:active={sendState.previewItem !== null}
  inert={sendState.previewItem === null}
  aria-hidden={sendState.previewItem === null}
  aria-modal="true"
  aria-label="添付メディアプレビュー"
>
  {#if sendState.previewItem}
    {@const activeItem = sendState.previewItem}
    <div class="row tiny-space lightbox-head">
      <span class="format-badge-inline" class:is-avif={activeItem.isAvif}>
        {activeItem.formatLabel}
      </span>
      <span class="max lightbox-title" title={activeItem.file.name}>
        {activeItem.file.name}
      </span>
      <span class="lightbox-size">
        {sendState.previewIndex + 1} / {sendState.items.length} ・ {activeItem.sizeLabel}
      </span>
      <button
        type="button"
        class="circle transparent small"
        aria-label="プレビューを閉じる"
        onclick={sendState.closePreview}
      >
        <i aria-hidden="true">close</i>
      </button>
    </div>

    <div class="lightbox-stage">
      {#if activeItem.isVideo}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video
          src={activeItem.previewUrl}
          controls
          playsinline
          aria-label={activeItem.file.name}
        ></video>
      {:else}
        <img src={activeItem.previewUrl} alt={activeItem.file.name} />
      {/if}
    </div>

    {#if sendState.items.length > 1}
      <nav class="row lightbox-nav">
        <button
          type="button"
          class="border small"
          onclick={() => sendState.stepPreview(-1)}
        >
          <i aria-hidden="true">chevron_left</i>
          <span>前へ</span>
        </button>
        <button
          type="button"
          class="border small"
          onclick={() => sendState.stepPreview(1)}
        >
          <span>次へ</span>
          <i aria-hidden="true">chevron_right</i>
        </button>
      </nav>
    {/if}
  {/if}
</dialog>

<style>
  .send-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem;
    border-radius: 1rem;
    background-color: var(--surface-container-low);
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
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: inherit;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    backdrop-filter: blur(4px);
    pointer-events: none;
  }

  .drop-overlay-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    padding: 1.25rem 1.75rem;
    border: 1.5px dashed var(--primary);
    border-radius: 0.9rem;
    text-align: center;
  }

  .drop-title {
    font-size: 0.98rem;
    font-weight: 600;
  }

  .drop-sub {
    font-size: 0.8rem;
    color: var(--on-surface-variant);
  }

  .textarea-wrap {
    width: 100%;
    min-width: 0;
    border-radius: 0;
  }

  .composer-input {
    width: 100%;
    min-height: 128px;
    max-height: 380px;
    padding: 0.15rem 0.1rem;
    border-radius: 0;
    resize: none;
    border: none;
    outline: none;
    background: transparent;
    color: var(--on-surface);
    font: inherit;
    font-size: 1rem;
    line-height: 1.65;
  }

  .composer-input::placeholder {
    color: var(--on-surface-variant);
    opacity: 0.75;
  }

  .attachments-area {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding-top: 0.75rem;
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
  }

  .attachments-header {
    font-size: 0.82rem;
    color: var(--on-surface-variant);
  }

  .thumb-grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
    gap: 0.6rem;
  }

  .thumb-card {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .thumb-media {
    position: relative;
    aspect-ratio: 1 / 1;
    border-radius: 0.65rem;
    overflow: hidden;
    background: var(--surface-container-highest);
    border: 1px solid var(--outline-variant);
  }

  .thumb-preview-trigger {
    --_padding: 0;
    inline-size: 100%;
    block-size: 100%;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    display: block;
    overflow: hidden;
  }

  .thumb-preview-trigger img,
  .thumb-preview-trigger video {
    inline-size: 100%;
    block-size: 100%;
    max-inline-size: none;
    max-block-size: none;
    margin: 0;
    border: 0;
    object-fit: cover;
    display: block;
    border-radius: 0;
  }

  .thumb-index {
    position: absolute;
    top: 6px;
    left: 6px;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(16, 18, 22, 0.78);
    color: #f4f2ec;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .format-badge {
    position: absolute;
    left: 6px;
    bottom: 6px;
    padding: 2px 6px;
    border-radius: 6px;
    background: rgba(16, 18, 22, 0.78);
    color: #e2e4ea;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    pointer-events: none;
  }

  .format-badge.is-avif,
  .format-badge-inline.is-avif {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .remove-button {
    position: absolute;
    top: 4px;
    right: 4px;
    inline-size: 2rem;
    block-size: 2rem;
    min-inline-size: 32px;
    min-block-size: 32px;
    background: rgba(16, 18, 22, 0.8);
    color: #ffffff;
  }

  .remove-button:hover:not(:disabled) {
    background: var(--error);
    color: var(--on-error);
  }

  .remove-button:active {
    border-radius: 50% !important;
  }

  .remove-button i {
    font-size: 1rem;
  }

  .reorder-controls {
    position: absolute;
    right: 4px;
    bottom: 4px;
    display: inline-flex;
    gap: 4px;
  }

  .reorder-btn {
    inline-size: 2rem;
    block-size: 2rem;
    min-inline-size: 32px;
    min-block-size: 32px;
    padding: 0;
    margin: 0;
    border-radius: 999px;
    background: rgba(16, 18, 22, 0.78);
    color: #ffffff;
  }

  .reorder-btn:disabled {
    opacity: 0.35;
  }

  .reorder-btn:active {
    border-radius: 999px !important;
  }

  .reorder-btn i {
    font-size: 1.05rem;
  }

  .thumb-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem;
    min-width: 0;
    font-size: 0.72rem;
    color: var(--on-surface-variant);
  }

  .thumb-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .thumb-size {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 0.68rem;
  }

  .limit-notice {
    padding: 0.55rem 0.75rem;
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--poto-amber) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--poto-amber) 45%, transparent);
    color: var(--poto-amber);
    font-size: 0.82rem;
  }

  .composer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    padding-top: 0.75rem;
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
    gap: 0.55rem;
  }

  .footer-left,
  .footer-right {
    min-width: 0;
    align-items: center;
  }

  .footer-right {
    margin-left: auto;
  }

  .hidden-file-input {
    display: none;
  }

  .count-pill {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .char-counter {
    font-family: var(--font-mono);
    font-size: 0.8rem;
    color: var(--on-surface-variant);
    white-space: nowrap;
  }

  .shortcut-hint {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .lightbox-dialog {
    inset: 50% auto auto 50%;
    inline-size: min(760px, calc(100vw - 1.5rem));
    max-block-size: min(
      calc(
        100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      ),
      840px
    );
    transform: translate(-50%, calc(-50% - 1.5rem));
    padding: 0.9rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }

  .lightbox-dialog.active {
    transform: translate(-50%, -50%);
  }

  .lightbox-head {
    align-items: center;
    min-width: 0;
  }

  .format-badge-inline {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.15rem 0.45rem;
    border-radius: 0.35rem;
    background: var(--surface-container-highest);
    color: var(--on-surface);
    flex-shrink: 0;
  }

  .lightbox-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.88rem;
    font-weight: 600;
  }

  .lightbox-size {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--on-surface-variant);
    white-space: nowrap;
  }

  .lightbox-stage {
    flex: 1;
    min-height: 180px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-container);
    border-radius: 0.65rem;
    overflow: hidden;
    padding: 0.5rem;
  }

  .lightbox-stage img,
  .lightbox-stage video {
    max-inline-size: 100%;
    max-block-size: min(65dvh, 620px);
    object-fit: contain;
    border-radius: 0.4rem;
  }

  .lightbox-nav {
    justify-content: space-between;
  }

  @media (max-width: 600px) {
    .shortcut-hint {
      display: none;
    }

    .attach-button {
      padding-inline: 0.65rem;
      gap: 0.35rem;
    }

    .submit-button {
      padding-inline: 0.95rem;
    }

    .thumb-grid {
      grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    }
  }
</style>
