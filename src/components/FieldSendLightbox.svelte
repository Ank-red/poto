<!-- 添付メディアの拡大プレビューモーダル（フォーカストラップ・キーボード操作対応） -->
<script lang="ts">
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

  // ライトボックス開放時のフォーカス移動・背景 inert 化・Tab トラップ・閉時フォーカス復帰
  $effect(() => {
    const isPreviewOpen = previewItem !== null;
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
      if (!first || !last) {
        return;
      }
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

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (!previewItem) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      onStep(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onStep(1);
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- 添付メディア拡大プレビューモーダル -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  bind:this={lightboxOverlayEl}
  class="overlay blur"
  class:active={previewItem !== null}
  onclick={onClose}
></div>

<dialog
  bind:this={lightboxEl}
  tabindex={-1}
  class="lightbox-dialog poto-stack"
  class:active={previewItem !== null}
  inert={previewItem === null}
  aria-hidden={previewItem === null}
  aria-modal="true"
  aria-label="添付メディアプレビュー"
>
  {#if previewItem}
    <div class="row tiny-space lightbox-head">
      <span class="format-badge-inline" class:is-avif={previewItem.isAvif}>
        {previewItem.formatLabel}
      </span>
      <span class="max lightbox-title" title={previewItem.file.name}>
        {previewItem.file.name}
      </span>
      <span class="lightbox-size">
        {previewIndex + 1} / {totalCount} ・ {previewItem.sizeLabel}
      </span>
      <button
        type="button"
        class="circle transparent small"
        aria-label="プレビューを閉じる"
        onclick={onClose}
      >
        <i aria-hidden="true">close</i>
      </button>
    </div>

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

    {#if totalCount > 1}
      <nav class="row lightbox-nav">
        <button type="button" class="border small" onclick={() => onStep(-1)}>
          <i aria-hidden="true">chevron_left</i>
          <span>前へ</span>
        </button>
        <button type="button" class="border small" onclick={() => onStep(1)}>
          <span>次へ</span>
          <i aria-hidden="true">chevron_right</i>
        </button>
      </nav>
    {/if}
  {/if}
</dialog>

<style>
  .lightbox-dialog {
    inset: 50% auto auto 50%;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    inline-size: min(760px, calc(100vw - 1.5rem));
    max-block-size: min(
      calc(
        100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      ),
      840px
    );
    padding: 0.9rem 1rem;
    transform: translate(-50%, calc(-50% - 1.5rem));
  }

  .lightbox-dialog.active {
    transform: translate(-50%, -50%);
  }

  .lightbox-head {
    align-items: center;
    min-width: 0;
  }

  .format-badge-inline {
    padding: 2px 6px;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 600;
    color: #e2e4ea;
    background: rgba(16, 18, 22, 0.78);
    border-radius: 6px;
  }

  .format-badge-inline.is-avif {
    color: var(--on-primary-container);
    background: var(--primary-container);
  }

  .lightbox-title {
    min-width: 0;
    overflow: hidden;
    font-size: 0.88rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lightbox-size {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 0.76rem;
    color: var(--on-surface-variant);
  }

  .lightbox-stage {
    display: flex;
    flex: 1 1 auto;
    justify-content: center;
    align-items: center;
    min-height: 180px;
    overflow: hidden;
    background: rgba(8, 10, 14, 0.85);
    border-radius: 0.6rem;
  }

  .lightbox-stage img,
  .lightbox-stage video {
    max-inline-size: 100%;
    max-block-size: min(65dvh, 620px);
    object-fit: contain;
    border-radius: 0;
  }

  .lightbox-nav {
    justify-content: space-between;
  }
</style>
