<script lang="ts">
  import { Dialog } from "aquarim/svelte";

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

  let dialogOpen = $derived(open);

  function handleClose(): void {
    if (open) {
      onCancel();
    }
  }
</script>

<Dialog
  bind:open={dialogOpen}
  {title}
  icon={tone === "danger" ? "error" : "warning"}
  size="sm"
  {tone}
  {confirmLabel}
  {cancelLabel}
  {onConfirm}
  onClose={handleClose}
>
  <div class="aq-stack aq-gap-3">
    <p class="confirm-message">{message}</p>

    {#if details.length > 0}
      <ul class="detail-list aq-stack aq-gap-1">
        {#each details as detail, index (index)}
          <li>{detail}</li>
        {/each}
      </ul>
    {/if}
  </div>
</Dialog>

<style>
  .confirm-message {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.6;
    color: var(--on-surface-variant);
  }

  .detail-list {
    margin: 0;
    padding: var(--aq-space-3) var(--aq-space-4) var(--aq-space-3) 1.65rem;
    font-size: 0.84rem;
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
  }
</style>
