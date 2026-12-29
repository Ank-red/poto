<script lang="ts">
  import type { SetupIssue } from "../core/types.ts";

  interface SetupGuideBannerProps {
    issues: SetupIssue[];
    collapsed?: boolean;
    onToggleCollapse?: () => void;
    onOpenSettings: () => void;
    onOpenOnboarding: () => void;
  }

  let {
    issues,
    collapsed = false,
    onToggleCollapse,
    onOpenSettings,
    onOpenOnboarding,
  }: SetupGuideBannerProps = $props();
</script>

<!-- 未設定の必須項目・投稿先不備を知らせるガイドカード -->
{#if issues.length > 0}
  <article
    class="border guide-banner poto-stack"
    class:is-collapsed={collapsed}
    role="status"
    aria-live="polite"
  >
    <div class="row tiny-space guide-head">
      <i class="warn-icon" aria-hidden="true">tips_and_updates</i>
      <strong class="max">
        投稿前に確認が必要な設定があります（{issues.length}件）
      </strong>
      {#if onToggleCollapse}
        <button
          type="button"
          class="transparent small toggle-btn"
          aria-expanded={!collapsed}
          onclick={onToggleCollapse}
        >
          <i aria-hidden="true">{collapsed ? "expand_more" : "expand_less"}</i>
          <span>{collapsed ? "詳細" : "折りたたむ"}</span>
        </button>
      {/if}
    </div>

    {#if !collapsed}
      <ul class="issue-list poto-stack">
        {#each issues as issue (issue.id)}
          <li>{issue.message}</li>
        {/each}
      </ul>

      <nav class="wrap tiny-space">
        <button type="button" class="small" onclick={onOpenSettings}>
          <i aria-hidden="true">settings</i>
          <span>設定を開く</span>
        </button>
        <button type="button" class="border small" onclick={onOpenOnboarding}>
          <i aria-hidden="true">assistant_direction</i>
          <span>セットアップガイドを開く</span>
        </button>
      </nav>
    {/if}
  </article>
{/if}

<style>
  .guide-banner {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.8rem 1rem;
    background: color-mix(
      in srgb,
      var(--poto-amber) 10%,
      var(--surface-container-low)
    );
    border-color: var(--poto-amber);
    border-radius: 1rem;
  }

  .guide-banner.is-collapsed {
    padding-block: 0.55rem;
  }

  .guide-head {
    align-items: center;
    font-size: 0.9rem;
  }

  .guide-head strong {
    min-width: 0;
  }

  .warn-icon {
    flex-shrink: 0;
    color: var(--poto-amber);
  }

  .toggle-btn {
    flex-shrink: 0;
    color: var(--on-surface-variant);
  }

  .issue-list {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding-left: 1.25rem;
    font-size: 0.84rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }
</style>
