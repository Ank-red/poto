<!-- 添付メディアの拡大プレビューモーダル（aquarim Dialog 採用） -->
<script lang="ts">
  import { Badge, Button, Dialog } from "aquarim/svelte";
  import type { AttachmentItem } from "../states/sendState.svelte.ts";

  interface Props {
    previewItem: AttachmentItem | null;
    previewIndex: number;
    totalCount: number;
    onClose: () => void;
    onStep: (delta: -1 | 1) => void;
  }

  let { previewItem, previewIndex, totalCount, onClose, onStep }: Props =
    $props();

  let dialogOpen = $derived(previewItem !== null);

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (!previewItem) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onStep(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onStep(1);
    }
  }

  function handleDialogClose(): void {
    if (previewItem !== null) {
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<Dialog
  bind:open={dialogOpen}
  title={previewItem?.file.name ?? "添付メディアプレビュー"}
  size="lg"
  onClose={handleDialogClose}
>
  {#snippet headerActions()}
    {#if previewItem}
      <div class="aq-cluster aq-gap-2">
        <Badge
          value={previewItem.formatLabel}
          tone={previewItem.isAvif ? "primary" : "neutral"}
        />
        <span class="aq-mono aq-muted size-meta">
          {previewIndex + 1} / {totalCount} ・ {previewItem.sizeLabel}
        </span>
      </div>
    {/if}
  {/snippet}

  {#if previewItem}
    <div class="lightbox-stage">
      {#if previewItem.isVideo}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video
          src={previewItem.previewUrl}
          controls
          playsinline
          aria-label={previewItem.file.name}
        ></video>
      {:else}
        <img src={previewItem.previewUrl} alt={previewItem.file.name} />
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    {#if totalCount > 1}
      <div class="aq-cluster nav-footer">
        <Button
          variant="outlined"
          size="sm"
          icon="chevron_left"
          onClick={() => onStep(-1)}
        >
          前へ
        </Button>
        <Button
          variant="outlined"
          size="sm"
          trailingIcon="chevron_right"
          onClick={() => onStep(1)}
        >
          次へ
        </Button>
      </div>
    {/if}
  {/snippet}
</Dialog>

<style>
  .size-meta {
    font-size: 0.78rem;
  }

  .lightbox-stage {
    display: flex;
    justify-content: center;
    align-items: center;
    min-block-size: 12rem;
    overflow: hidden;
    background-color: var(--surface-container-highest);
    border-radius: var(--aq-radius-md);
  }

  .lightbox-stage img,
  .lightbox-stage video {
    max-inline-size: 100%;
    max-block-size: min(65dvh, 38rem);
    object-fit: contain;
  }

  .nav-footer {
    justify-content: space-between;
    inline-size: 100%;
  }
</style>
