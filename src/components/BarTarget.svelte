<script lang="ts">
  import type { ActiveView } from "../core/types.ts";
  import type { TargetChipViewModel } from "../states/appState.svelte.ts";

  interface TargetBarProps {
    chips: TargetChipViewModel[];
    activeView: ActiveView;
    privateLogCount: number;
    onToggleChip: (chip: TargetChipViewModel) => void;
    onChangeView: (view: ActiveView) => void;
    onOpenSettings: () => void;
  }

  let {
    chips,
    activeView,
    privateLogCount,
    onToggleChip,
    onChangeView,
    onOpenSettings,
  }: TargetBarProps = $props();
</script>

<!-- 画面切替ナビゲーション・投稿先トグルバー -->
<header class="top-bar poto-stack">
  <div class="row wrap header-row">
    <nav class="group connected view-nav" aria-label="画面切り替え">
      <button
        type="button"
        class="small"
        class:active={activeView === "compose"}
        aria-pressed={activeView === "compose"}
        aria-current={activeView === "compose" ? "page" : undefined}
        onclick={() => onChangeView("compose")}
      >
        <i aria-hidden="true">edit_note</i>
        <span>投稿</span>
      </button>
      <button
        type="button"
        class="small"
        class:active={activeView === "private_logs"}
        aria-pressed={activeView === "private_logs"}
        aria-current={activeView === "private_logs" ? "page" : undefined}
        onclick={() => onChangeView("private_logs")}
      >
        <i aria-hidden="true">inventory_2</i>
        <span>非公開ログ</span>
        <span class="count-badge">{privateLogCount}</span>
      </button>
    </nav>
  </div>

  <!-- 投稿先ターゲットON/OFFチップ一覧（グループ集約＋未所属単体表示） -->
  {#if activeView === "compose"}
    <div
      class="row wrap tiny-space targets-row"
      role="group"
      aria-label="投稿先ターゲット選択"
    >
      {#if chips.length === 0}
        <button type="button" class="border small" onclick={onOpenSettings}>
          <i aria-hidden="true">add</i>
          <span>投稿先を設定する</span>
        </button>
      {:else}
        {#each chips as chip (chip.id)}
          <button
            type="button"
            class="chip"
            class:fill={chip.enabled}
            class:is-partial={chip.partial}
            class:is-group={chip.kind === "group"}
            class:is-warning={chip.hasWarning}
            aria-pressed={chip.partial ? "mixed" : chip.enabled}
            title={chip.tooltip}
            onclick={() => onToggleChip(chip)}
          >
            <span
              class="chip-dot"
              class:is-active={chip.enabled}
              class:is-partial={chip.partial}
              aria-hidden="true"
            ></span>
            {#if chip.kind === "group"}
              <i class="group-icon" aria-hidden="true">folder</i>
            {:else if chip.showTypeLabel}
              <span class="chip-type">{chip.typeLabel}</span>
            {/if}
            <span class="chip-name">{chip.name}</span>
            <span class="chip-meta">{chip.metaLabel}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}
</header>

<style>
  .top-bar {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-block-size: auto;
    padding: 0 0 0.75rem;
    background: transparent;
    border-bottom: 1px solid var(--outline-variant);
    border-radius: 0;
  }

  .header-row {
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }

  .view-nav {
    max-inline-size: 100%;
    min-width: 0;
  }

  .count-badge {
    padding: 0.05rem 0.4rem;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--on-surface);
    background: var(--surface-container-highest);
    border-radius: 999px;
  }

  .targets-row {
    gap: 0.45rem;
  }

  .targets-row .chip {
    gap: 0.35rem;
    max-inline-size: 100%;
    min-width: 0;
    min-block-size: 2.15rem;
    overflow: hidden;
    border-radius: 999px;
  }

  .targets-row .chip.fill {
    color: var(--on-secondary-container);
    background: var(--secondary-container);
  }

  .targets-row .chip.is-partial {
    background: color-mix(
      in srgb,
      var(--secondary-container) 55%,
      var(--surface-container)
    );
    border: 1px dashed var(--primary);
  }

  .targets-row .chip.is-warning {
    border: 1px solid var(--poto-amber);
  }

  .chip-dot {
    flex-shrink: 0;
    inline-size: 8px;
    block-size: 8px;
    background: var(--outline);
    border-radius: 50%;
    opacity: 0.55;
  }

  .chip-dot.is-active {
    background: var(--primary);
    opacity: 1;
  }

  .chip-dot.is-partial {
    background: linear-gradient(90deg, var(--primary) 50%, var(--outline) 50%);
    opacity: 1;
  }

  .chip.is-warning .chip-dot {
    background: var(--poto-amber);
  }

  .group-icon {
    font-size: 1rem;
    color: var(--primary);
  }

  .chip-type {
    padding: 0.1rem 0.35rem;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--on-surface);
    background: var(--surface-container-highest);
    border-radius: 0.35rem;
  }

  .chip-name {
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
  }

  .chip-meta {
    font-size: 0.72rem;
    opacity: 0.85;
  }

  .chip.is-warning .chip-meta {
    color: var(--poto-amber);
    opacity: 1;
  }

  @media (max-width: 600px) {
    .top-bar {
      gap: 0.45rem;
      padding-bottom: 0.65rem;
    }

    .targets-row .chip {
      min-block-size: 2rem;
      padding-inline: 0.65rem;
    }
  }
</style>
