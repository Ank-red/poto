<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
  import { Badge, Button, Card, Chip } from "aquarim/svelte";
  import type { ToneRole } from "aquarim/svelte";
  import type { PostHistoryViewModel } from "../core/appVmTypes.ts";
  import type { StoredFilterStatus, TargetPostResult } from "../core/types.ts";
  import ComposeXSharePanel from "./ComposeXSharePanel.svelte";

  interface PostHistoryListProps {
    latestResults: TargetPostResult[] | null;
    failedRetryCount: number;
    isDispatching: boolean;
    historyItems: PostHistoryViewModel[];
    totalHistoryCount: number;
    showAllHistory: boolean;
    canToggleHistory: boolean;
    onRetryFailed: () => void;
    onDismissLatest: () => void;
    onToggleShowAll: () => void;
    onCopyHistory: (id: string) => void;
    onReuseHistory: (id: string) => void;
    onRequestClearHistory: () => void;
  }

  let {
    latestResults,
    failedRetryCount,
    isDispatching,
    historyItems,
    totalHistoryCount,
    showAllHistory,
    canToggleHistory,
    onRetryFailed,
    onDismissLatest,
    onToggleShowAll,
    onCopyHistory,
    onReuseHistory,
    onRequestClearHistory,
  }: PostHistoryListProps = $props();

  function filterBadgeTone(status: StoredFilterStatus): ToneRole {
    if (status === "pass") return "success";
    if (status === "revise") return "warning";
    if (status === "drop") return "info";
    return "neutral";
  }

  function resolveResultBadgeLabel(result: TargetPostResult): string {
    if (!result.ok) return "失敗";
    return result.share ? "共有待ち" : "成功";
  }
</script>

{#if latestResults && latestResults.length > 0}
  <div aria-live="polite">
    <Card title="最新の送信結果" headingLevel={2}>
      {#snippet headerActions()}
        <div class="aq-cluster aq-gap-2">
          {#if failedRetryCount > 0}
            <Button
              variant="filled"
              tone="warning"
              size="sm"
              icon="refresh"
              loading={isDispatching}
              onClick={onRetryFailed}
            >
              失敗した投稿先（{failedRetryCount}件）へ再送信
            </Button>
          {/if}
          <Button variant="text" size="sm" onClick={onDismissLatest}>
            閉じる
          </Button>
        </div>
      {/snippet}

      <ul class="plain-list aq-stack aq-gap-2">
        {#each latestResults as result (result.targetId)}
          <li
            class={[
              "result-item aq-stack aq-gap-2",
              result.ok ? "is-ok" : "is-fail",
            ]}
          >
            <div class="aq-cluster result-main">
              <div class="aq-cluster aq-gap-2">
                <Badge
                  value={resolveResultBadgeLabel(result)}
                  tone={result.ok ? "success" : "error"}
                />
                <strong>{result.targetName}</strong>
                {#if result.uploadedFileCount > 0}
                  <span class="aq-muted mini-meta">
                    添付 {result.uploadedFileCount}件
                    {#if result.truncatedFromCount}
                      （元 {result.truncatedFromCount}件から上限切り詰め）
                    {/if}
                  </span>
                {/if}
              </div>

              {#if sanitizeExternalHttpUrl(result.postUrl) && !result.share}
                <Chip
                  label="投稿を開く"
                  icon="open_in_new"
                  tone="primary"
                  href={sanitizeExternalHttpUrl(result.postUrl)}
                  external
                />
              {/if}
            </div>

            {#if result.note}
              <p class="aq-muted note-text">{result.note}</p>
            {/if}
            {#if result.ok && result.share}
              <ComposeXSharePanel
                text={result.share.text}
                files={result.share.files}
                intentUrl={result.postUrl}
              />
            {/if}
            {#if result.error}
              <p class="error-text">{result.error}</p>
            {/if}
          </li>
        {/each}
      </ul>
    </Card>
  </div>
{/if}

{#if historyItems.length > 0}
  <section class="aq-stack aq-gap-2" aria-label="最近の投稿履歴">
    <div class="aq-cluster history-head">
      <h2 class="history-heading aq-muted">
        最近の投稿履歴 ({totalHistoryCount})
      </h2>
      <div class="aq-cluster aq-gap-1">
        {#if canToggleHistory}
          <Button variant="text" size="sm" onClick={onToggleShowAll}>
            {showAllHistory
              ? "折りたたむ"
              : `すべて表示 (${totalHistoryCount})`}
          </Button>
        {/if}
        <Button
          variant="text"
          size="sm"
          icon="delete_sweep"
          onClick={onRequestClearHistory}
        >
          履歴クリア
        </Button>
      </div>
    </div>

    <ul class="plain-list aq-stack aq-gap-2">
      {#each historyItems as item (item.id)}
        <li>
          <Card as="article" variant="outlined">
            <div class="aq-stack aq-gap-2">
              <div class="aq-cluster history-meta">
                <div class="aq-cluster aq-gap-2">
                  <time class="aq-mono aq-muted" datetime={item.createdAt}>
                    {item.formattedDate}
                  </time>
                  {#if item.filterStatus !== "skipped"}
                    <Badge
                      value={item.filterStatusLabel}
                      tone={filterBadgeTone(item.filterStatus)}
                    />
                  {/if}
                </div>

                <div class="aq-cluster aq-gap-1">
                  {#each item.results as res (res.targetId)}
                    {#if sanitizeExternalHttpUrl(res.postUrl)}
                      <Chip
                        label={`${res.targetName}: ${res.ok ? "OK" : "NG"}`}
                        icon="open_in_new"
                        tone={res.ok ? "success" : "error"}
                        href={sanitizeExternalHttpUrl(res.postUrl)}
                        external
                        title={`${res.targetName} の投稿を開く`}
                      />
                    {:else}
                      <Badge
                        value={`${res.targetName}: ${res.ok ? "OK" : "NG"}`}
                        tone={res.ok ? "success" : "error"}
                      />
                    {/if}
                  {/each}
                </div>
              </div>

              <p class={["history-text", item.isEmptyText && "is-muted"]}>
                {item.previewText}
              </p>

              {#if !item.isEmptyText}
                <div class="aq-cluster history-actions">
                  <Button
                    variant="text"
                    size="sm"
                    icon={item.isCopied ? "check" : "content_copy"}
                    onClick={() => onCopyHistory(item.id)}
                  >
                    {item.isCopied ? "コピー済み" : "コピー"}
                  </Button>
                  <Button
                    variant="text"
                    size="sm"
                    icon="edit_note"
                    onClick={() => onReuseHistory(item.id)}
                  >
                    本文を再利用
                  </Button>
                </div>
              {/if}
            </div>
          </Card>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .plain-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .result-item {
    padding: var(--aq-space-3);
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
  }

  .result-item.is-ok {
    border-color: var(--primary);
  }

  .result-item.is-fail {
    border-color: var(--error);
  }

  .result-main,
  .history-head,
  .history-meta {
    justify-content: space-between;
    align-items: center;
  }

  .mini-meta {
    font-size: 0.78rem;
  }

  .note-text {
    margin: 0;
    font-size: 0.8rem;
  }

  .error-text {
    margin: 0;
    font-size: 0.82rem;
    color: var(--error);
  }

  .history-heading {
    margin: 0;
    font-size: 0.88rem;
    font-weight: 600;
  }

  .history-text {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    font-size: 0.86rem;
    line-height: 1.55;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--on-surface-variant);
    -webkit-box-orient: vertical;
  }

  .history-text.is-muted {
    font-style: italic;
    opacity: 0.75;
  }

  .history-actions {
    justify-content: flex-end;
    padding-block-start: var(--aq-space-1);
    border-block-start: 1px solid
      color-mix(in srgb, var(--outline-variant) 55%, transparent);
  }
</style>
