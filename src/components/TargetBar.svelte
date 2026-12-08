<script lang="ts">
  import type { ActiveView } from "../core/types";
  import type { TargetChipViewModel } from "../states/appState.svelte.ts";

  interface TargetBarProps {
    chips: TargetChipViewModel[];
    activeView: ActiveView;
    privateLogCount: number;
    enableAiFilter: boolean;
    themeIcon: string;
    themeLabel: string;
    onToggleChip: (chip: TargetChipViewModel) => void;
    onToggleAiFilter: () => void;
    onCycleTheme: () => void;
    onChangeView: (view: ActiveView) => void;
    onOpenSettings: () => void;
  }

  let {
    chips,
    activeView,
    privateLogCount,
    enableAiFilter,
    themeIcon,
    themeLabel,
    onToggleChip,
    onToggleAiFilter,
    onCycleTheme,
    onChangeView,
    onOpenSettings,
  }: TargetBarProps = $props();
</script>

<!-- ヘッダー・画面切替ナビゲーション・投稿先トグルバー -->
<header class="top-bar poto-stack">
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

      <button
        type="button"
        class="filter-status-btn"
        class:is-on={enableAiFilter}
        aria-pressed={enableAiFilter}
        title={enableAiFilter
          ? "AIフィルタ ON（クリックでOFFに切替）"
          : "AIフィルタ OFF（クリックでONに切替）"}
        onclick={onToggleAiFilter}
      >
        <i aria-hidden="true">{enableAiFilter ? "auto_awesome" : "block"}</i>
        <span>{enableAiFilter ? "AI ON" : "AI OFF"}</span>
      </button>
    </div>

    <div class="row tiny-space wrap nav-actions">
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

      <button
        type="button"
        class="border small icon-compact-btn"
        aria-label={`テーマ切替（現在: ${themeLabel}）`}
        title={`テーマ: ${themeLabel}（クリックで切替）`}
        onclick={onCycleTheme}
      >
        <i aria-hidden="true">{themeIcon}</i>
      </button>

      <button
        type="button"
        class="border small settings-btn"
        aria-label="設定を開く"
        onclick={onOpenSettings}
      >
        <i aria-hidden="true">settings</i>
        <span class="settings-label">設定</span>
      </button>
    </div>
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
    padding: 0 0 0.75rem;
    min-block-size: auto;
    background: transparent;
    border-radius: 0;
    border-bottom: 1px solid var(--outline-variant);
  }

  .header-row {
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }

  .brand-group,
  .nav-actions {
    min-width: 0;
    max-inline-size: 100%;
    align-items: center;
  }

  .view-nav {
    max-inline-size: 100%;
    min-width: 0;
  }

  .brand-button {
    padding-inline: 0.25rem;
    block-size: auto;
    gap: 0.45rem;
    color: var(--on-surface);
  }

  .brand-mark {
    font-size: 1.3rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .brand-sub {
    font-size: 0.76rem;
    color: var(--on-surface-variant);
  }

  .filter-status-btn {
    block-size: 1.75rem;
    padding: 0 0.6rem;
    gap: 0.25rem;
    font-size: 0.72rem;
    font-weight: 600;
    border-radius: 999px;
    background: var(--surface-container-high);
    color: var(--on-surface-variant);
    border: 1px solid var(--outline-variant);
  }

  .filter-status-btn i {
    font-size: 0.92rem;
  }

  .filter-status-btn.is-on {
    background: var(--primary-container);
    color: var(--on-primary-container);
    border-color: transparent;
  }

  .filter-status-btn:active {
    border-radius: 999px !important;
  }

  .icon-compact-btn {
    padding-inline: 0.5rem;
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
    gap: 0.45rem;
  }

  .targets-row .chip {
    min-block-size: 2.15rem;
    border-radius: 999px;
    gap: 0.35rem;
    max-inline-size: 100%;
    min-width: 0;
    overflow: hidden;
  }

  .targets-row .chip.fill {
    background: var(--secondary-container);
    color: var(--on-secondary-container);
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
    inline-size: 8px;
    block-size: 8px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--outline);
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
    min-width: 0;
    overflow: hidden;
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

    .brand-sub {
      display: none;
    }

    .nav-actions {
      inline-size: 100%;
      justify-content: space-between;
    }

    .settings-label {
      display: none;
    }

    .settings-btn {
      padding-inline: 0.55rem;
    }

    .targets-row .chip {
      min-block-size: 2rem;
      padding-inline: 0.65rem;
    }
  }
</style>
