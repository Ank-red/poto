<script lang="ts">
  import type { ActiveView } from "../core/types";
  import type { TargetChipViewModel } from "../states/appState.svelte.ts";

  interface TargetBarProps {
    chips: TargetChipViewModel[];
    activeView: ActiveView;
    privateLogCount: number;
    enableAiFilter: boolean;
    onToggleTarget: (id: string) => void;
    onChangeView: (view: ActiveView) => void;
    onOpenSettings: () => void;
  }

  let {
    chips,
    activeView,
    privateLogCount,
    enableAiFilter,
    onToggleTarget,
    onChangeView,
    onOpenSettings,
  }: TargetBarProps = $props();
</script>

<!-- ヘッダー・画面切替ナビゲーション・投稿先トグルバー -->
<header class="top-bar">
  <!-- ブランド表示と画面アクション -->
  <div class="row wrap header-row">
    <div class="row tiny-space brand-group">
      <button
        type="button"
        class="transparent brand-button"
        onclick={() => onChangeView("compose")}
      >
        <span class="brand-mark">poto</span>
        <span class="brand-sub">Poto Or Tuck Off</span>
      </button>

      <span
        class="filter-status"
        class:is-on={enableAiFilter}
        title={enableAiFilter
          ? "gemini-4-hydrogen 文面フィルタ有効"
          : "AIフィルタは無効です"}
      >
        {enableAiFilter ? "AIフィルタ ON" : "AIフィルタ OFF"}
      </span>
    </div>

    <div class="row tiny-space nav-actions">
      <nav class="group connected" aria-label="画面切り替え">
        <button
          type="button"
          class="small"
          class:active={activeView === "compose"}
          onclick={() => onChangeView("compose")}
        >
          <i>edit_note</i>
          <span>投稿</span>
        </button>
        <button
          type="button"
          class="small"
          class:active={activeView === "private_logs"}
          onclick={() => onChangeView("private_logs")}
        >
          <i>inventory_2</i>
          <span>非公開ログ</span>
          <span class="count-badge">{privateLogCount}</span>
        </button>
      </nav>

      <button
        type="button"
        class="border small"
        aria-label="設定を開く"
        onclick={onOpenSettings}
      >
        <i>settings</i>
        <span>設定</span>
      </button>
    </div>
  </div>

  <!-- 投稿先ターゲットON/OFFチップ一覧 -->
  {#if activeView === "compose"}
    <div
      class="row wrap tiny-space targets-row"
      role="group"
      aria-label="投稿先ターゲット選択"
    >
      {#if chips.length === 0}
        <button type="button" class="border small" onclick={onOpenSettings}>
          <i>add</i>
          <span>投稿先を設定する</span>
        </button>
      {:else}
        {#each chips as chip (chip.id)}
          <button
            type="button"
            class="chip"
            class:fill={chip.enabled}
            class:is-warning={chip.hasWarning}
            aria-pressed={chip.enabled}
            onclick={() => onToggleTarget(chip.id)}
          >
            <span
              class="chip-dot"
              class:is-active={chip.enabled}
              aria-hidden="true"
            ></span>
            <span class="chip-type">{chip.typeLabel}</span>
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
    gap: 0.7rem;
    padding: 0 0 0.9rem;
    background: transparent;
    border-bottom: 1px solid var(--outline-variant);
  }

  .header-row {
    justify-content: space-between;
    gap: 0.65rem;
  }

  .brand-group,
  .nav-actions {
    min-width: 0;
  }

  .brand-button {
    padding-inline: 0.25rem;
    gap: 0.5rem;
    color: var(--on-surface);
  }

  .brand-mark {
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .brand-sub {
    font-size: 0.78rem;
    color: var(--on-surface-variant);
  }

  .filter-status {
    font-size: 0.72rem;
    font-weight: 600;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: var(--surface-container-high);
    color: var(--on-surface-variant);
    border: 1px solid var(--outline-variant);
  }

  .filter-status.is-on {
    background: var(--primary-container);
    color: var(--on-primary-container);
    border-color: transparent;
  }

  .count-badge {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .targets-row {
    gap: 0.5rem;
  }

  .targets-row .chip {
    min-block-size: 2.25rem;
    border-radius: 999px;
  }

  .targets-row .chip.fill {
    background: var(--secondary-container);
    color: var(--on-secondary-container);
  }

  .targets-row .chip.is-warning {
    border: 1px solid var(--poto-amber);
  }

  .chip-dot {
    inline-size: 8px;
    block-size: 8px;
    border-radius: 50%;
    background: var(--outline);
    opacity: 0.55;
  }

  .chip-dot.is-active {
    background: var(--primary);
    opacity: 1;
  }

  .chip.is-warning .chip-dot {
    background: var(--poto-amber);
  }

  .chip-type {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.1rem 0.35rem;
    border-radius: 0.35rem;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .chip-name {
    font-weight: 600;
  }

  .chip-meta {
    font-size: 0.74rem;
    opacity: 0.85;
  }

  .chip.is-warning .chip-meta {
    color: var(--poto-amber);
    opacity: 1;
  }
</style>
