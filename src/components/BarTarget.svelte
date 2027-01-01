<script lang="ts">
  import { Button, Icon, SegmentedButton } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import type { TargetChipViewModel } from "../core/appVmTypes.ts";
  import type { ActiveView } from "../core/types.ts";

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

  const viewOptions = $derived<readonly SegmentedItem[]>([
    { value: "compose", label: "投稿", icon: "edit_note" },
    {
      value: "private_logs",
      label: "非公開ログ",
      icon: "inventory_2",
      badge: privateLogCount,
    },
  ]);

  function handleSelectView(next: string): void {
    if (next === "compose" || next === "private_logs") {
      onChangeView(next);
    }
  }
</script>

<header class="target-header aq-stack aq-gap-2">
  <div class="aq-cluster header-row">
    <SegmentedButton
      value={activeView === "private_logs" ? "private_logs" : "compose"}
      options={viewOptions}
      size="sm"
      ariaLabel="画面切り替え"
      onChange={handleSelectView}
    />
  </div>

  {#if activeView === "compose"}
    <div
      class="aq-cluster aq-gap-2"
      role="group"
      aria-label="投稿先ターゲット選択"
    >
      {#if chips.length === 0}
        <Button
          variant="outlined"
          size="sm"
          icon="add"
          onClick={onOpenSettings}
        >
          投稿先を設定する
        </Button>
      {:else}
        {#each chips as chip (chip.id)}
          <button
            type="button"
            class={[
              "target-chip",
              chip.enabled && "is-enabled",
              chip.partial && "is-partial",
              chip.hasWarning && "is-warning",
            ]}
            aria-pressed={chip.partial ? "mixed" : chip.enabled}
            title={chip.tooltip}
            onclick={() => onToggleChip(chip)}
          >
            <span
              class={[
                "chip-dot",
                chip.enabled && "is-active",
                chip.partial && "is-partial",
              ]}
              aria-hidden="true"
            ></span>
            {#if chip.kind === "group"}
              <Icon name="folder" size="0.95rem" />
            {:else if chip.showTypeLabel}
              <span class="chip-type aq-mono">{chip.typeLabel}</span>
            {/if}
            <span class="chip-name aq-truncate">{chip.name}</span>
            <span class="chip-meta">{chip.metaLabel}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}
</header>

<style>
  .target-header {
    padding-block-end: var(--aq-space-3);
    border-block-end: 1px solid var(--outline-variant);
  }

  .header-row {
    justify-content: space-between;
    align-items: center;
  }

  .target-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    box-sizing: border-box;
    min-inline-size: 0;
    max-inline-size: 100%;
    min-block-size: 2.1rem;
    padding-block: 0.25rem;
    padding-inline: 0.75rem;
    font: inherit;
    font-size: 0.84rem;
    color: var(--on-surface);
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
    transition:
      background-color 140ms ease,
      border-color 140ms ease;
    cursor: pointer;
  }

  .target-chip:hover {
    background-color: var(--surface-container-high);
  }

  .target-chip.is-enabled {
    color: var(--on-secondary-container);
    background-color: var(--secondary-container);
    border-color: var(--primary);
  }

  .target-chip.is-partial {
    background-color: color-mix(
      in srgb,
      var(--secondary-container) 55%,
      var(--surface-container)
    );
    border: 1px dashed var(--primary);
  }

  .target-chip.is-warning {
    border-color: var(--warning);
  }

  .chip-dot {
    flex-shrink: 0;
    inline-size: 0.5rem;
    block-size: 0.5rem;
    background-color: var(--outline);
    border-radius: 50%;
    opacity: 0.6;
  }

  .chip-dot.is-active {
    background-color: var(--primary);
    opacity: 1;
  }

  .chip-dot.is-partial {
    background: linear-gradient(90deg, var(--primary) 50%, var(--outline) 50%);
    opacity: 1;
  }

  .target-chip.is-warning .chip-dot {
    background-color: var(--warning);
  }

  .chip-type {
    padding: 0.08rem 0.35rem;
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--on-surface);
    background-color: var(--surface-container-highest);
    border-radius: var(--aq-radius-xs);
  }

  .chip-name {
    font-weight: 600;
  }

  .chip-meta {
    flex-shrink: 0;
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .target-chip.is-warning .chip-meta {
    font-weight: 600;
    color: var(--warning);
  }
</style>
