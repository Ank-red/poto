<script lang="ts">
  import { activateModalFocus } from "../core/uiDialogFocus.ts";

  interface ConfirmDialogProps {
    open: boolean;
    title: string;
    message: string;
    details?: string[];
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: "default" | "warning" | "danger";
    onConfirm: () => void;
    onCancel: () => void;
  }

  let {
    open,
    title,
    message,
    details = [],
    confirmLabel = "続行する",
    cancelLabel = "キャンセル",
    tone = "warning",
    onConfirm,
    onCancel,
  }: ConfirmDialogProps = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    if (!open || !dialogEl) {
      return;
    }
    return activateModalFocus(dialogEl);
  });

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (open && event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- BeerCSS 標準オーバーレイ＋確認モーダル -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="overlay blur" class:active={open} onclick={onCancel}></div>

<dialog
  bind:this={dialogEl}
  tabindex={-1}
  class="confirm-dialog poto-stack"
  class:active={open}
  inert={!open}
  aria-hidden={!open}
  aria-modal="true"
  aria-labelledby="poto-confirm-title"
  aria-describedby="poto-confirm-message"
>
  <h5 id="poto-confirm-title" class="dialog-title">{title}</h5>
  <p id="poto-confirm-message" class="dialog-message">{message}</p>

  {#if details.length > 0}
    <ul class="detail-list poto-stack">
      {#each details as detail, index (index)}
        <li>{detail}</li>
      {/each}
    </ul>
  {/if}

  <nav class="right-align tiny-space dialog-actions">
    <button type="button" class="transparent" onclick={onCancel}>
      {cancelLabel}
    </button>
    <button
      type="button"
      class:is-warning={tone === "warning"}
      class:error={tone === "danger"}
      onclick={onConfirm}
    >
      {confirmLabel}
    </button>
  </nav>
</dialog>

<style>
  .confirm-dialog {
    inset: 50% auto auto 50%;
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    inline-size: min(440px, calc(100vw - 2rem));
    max-block-size: min(
      calc(
        100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      ),
      640px
    );
    transform: translate(-50%, calc(-50% - 1.5rem));
  }

  .confirm-dialog.active {
    transform: translate(-50%, -50%);
  }

  .dialog-title {
    font-size: 1.08rem;
    font-weight: 700;
  }

  .dialog-message {
    font-size: 0.92rem;
    line-height: 1.65;
    color: var(--on-surface-variant);
  }

  .detail-list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.7rem 0.9rem 0.7rem 1.65rem;
    font-size: 0.84rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: 0.7rem;
  }

  .dialog-actions {
    padding-top: 0.25rem;
  }

  .is-warning {
    color: var(--poto-on-amber);
    background: var(--poto-amber);
  }
</style>
