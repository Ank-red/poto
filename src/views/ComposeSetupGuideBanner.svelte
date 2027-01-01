<script lang="ts">
  import { Button, Callout } from "aquarim/svelte";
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

{#if issues.length > 0}
  <Callout
    tone="warning"
    icon="tips_and_updates"
    title={`投稿前に確認が必要な設定があります（${issues.length}件）`}
  >
    {#if !collapsed}
      <div class="aq-stack aq-gap-3">
        <ul class="issue-list aq-stack aq-gap-1">
          {#each issues as issue (issue.id)}
            <li>{issue.message}</li>
          {/each}
        </ul>
        <div class="aq-cluster aq-gap-2">
          <Button
            variant="filled"
            size="sm"
            icon="settings"
            onClick={onOpenSettings}
          >
            設定を開く
          </Button>
          <Button
            variant="outlined"
            size="sm"
            icon="assistant_direction"
            onClick={onOpenOnboarding}
          >
            セットアップガイド
          </Button>
        </div>
      </div>
    {/if}

    {#snippet actions()}
      {#if onToggleCollapse}
        <Button
          variant="text"
          size="sm"
          icon={collapsed ? "expand_more" : "expand_less"}
          ariaLabel={collapsed ? "詳細を表示" : "折りたたむ"}
          onClick={onToggleCollapse}
        />
      {/if}
    {/snippet}
  </Callout>
{/if}

<style>
  .issue-list {
    margin: 0;
    padding-inline-start: 1.25rem;
    font-size: 0.84rem;
    line-height: 1.5;
  }
</style>
