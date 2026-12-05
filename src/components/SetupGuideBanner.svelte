<script lang="ts">
  import type { SetupIssue } from "../core/types";

  interface SetupGuideBannerProps {
    issues: SetupIssue[];
    onOpenSettings: () => void;
    onOpenOnboarding: () => void;
  }

  let { issues, onOpenSettings, onOpenOnboarding }: SetupGuideBannerProps =
    $props();
</script>

<!-- 未設定の必須項目・投稿先不備を知らせるガイドカード -->
{#if issues.length > 0}
  <article class="border round guide-banner" role="status" aria-live="polite">
    <div class="row tiny-space guide-head">
      <i class="warn-icon">tips_and_updates</i>
      <strong class="max">投稿前に確認が必要な設定があります</strong>
    </div>

    <ul class="issue-list">
      {#each issues as issue (issue.id)}
        <li>{issue.message}</li>
      {/each}
    </ul>

    <nav class="wrap tiny-space">
      <button type="button" class="small" onclick={onOpenSettings}>
        <i>settings</i>
        <span>設定を開く</span>
      </button>
      <button type="button" class="border small" onclick={onOpenOnboarding}>
        <i>assistant_direction</i>
        <span>セットアップガイドを開く</span>
      </button>
    </nav>
  </article>
{/if}

<style>
  .guide-banner {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.9rem 1rem;
    border-radius: 1rem;
    border-color: var(--poto-amber);
    background: color-mix(
      in srgb,
      var(--poto-amber) 10%,
      var(--surface-container-low)
    );
  }

  .guide-head {
    font-size: 0.92rem;
  }

  .warn-icon {
    color: var(--poto-amber);
  }

  .issue-list {
    padding-left: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    font-size: 0.85rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }
</style>
