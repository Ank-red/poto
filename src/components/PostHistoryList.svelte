<script lang="ts">
  import type { TargetPostResult } from "../core/types";
  import type { PostHistoryViewModel } from "../states/appState.svelte.ts";

  interface PostHistoryListProps {
    latestResults: TargetPostResult[] | null;
    historyItems: PostHistoryViewModel[];
    totalHistoryCount: number;
    showAllHistory: boolean;
    canToggleHistory: boolean;
    onDismissLatest: () => void;
    onToggleShowAll: () => void;
  }

  let {
    latestResults,
    historyItems,
    totalHistoryCount,
    showAllHistory,
    canToggleHistory,
    onDismissLatest,
    onToggleShowAll,
  }: PostHistoryListProps = $props();
</script>

<!-- 直近の並列投稿結果バナー -->
{#if latestResults && latestResults.length > 0}
  <article class="border round latest-banner" aria-live="polite">
    <div class="row latest-head">
      <strong class="max">最新の送信結果</strong>
      <button type="button" class="transparent small" onclick={onDismissLatest}>
        閉じる
      </button>
    </div>

    <ul class="result-list">
      {#each latestResults as result (result.targetId)}
        <li
          class="result-item"
          class:is-ok={result.ok}
          class:is-fail={!result.ok}
        >
          <div class="row wrap tiny-space result-main">
            <span class="result-badge">{result.ok ? "成功" : "失敗"}</span>
            <span class="result-name">{result.targetName}</span>
            {#if result.uploadedFileCount > 0}
              <span class="result-files">
                添付 {result.uploadedFileCount}件
                {#if result.truncatedFromCount}
                  （元 {result.truncatedFromCount}件から上限切り詰め）
                {/if}
              </span>
            {/if}
            {#if result.postUrl}
              <a
                class="result-link"
                href={result.postUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>投稿を開く</span>
                <i>open_in_new</i>
              </a>
            {/if}
          </div>
          {#if result.note}
            <p class="result-note">{result.note}</p>
          {/if}
          {#if result.error}
            <p class="result-error">{result.error}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </article>
{/if}

<!-- 最近の投稿履歴リスト -->
{#if historyItems.length > 0}
  <section class="history-section" aria-label="最近の投稿履歴">
    <div class="row history-head">
      <h6 class="max">最近の投稿履歴 ({totalHistoryCount})</h6>
      {#if canToggleHistory}
        <button
          type="button"
          class="transparent small"
          onclick={onToggleShowAll}
        >
          {showAllHistory ? "折りたたむ" : `すべて表示 (${totalHistoryCount})`}
        </button>
      {/if}
    </div>

    <ul class="history-list">
      {#each historyItems as item (item.id)}
        <li>
          <article class="border round history-card">
            <div class="row wrap tiny-space history-meta">
              <time datetime={item.createdAt}>{item.formattedDate}</time>
              <span class="row wrap tiny-space history-targets">
                {#each item.results as res (res.targetId)}
                  <span
                    class="mini-status"
                    class:is-ok={res.ok}
                    class:is-fail={!res.ok}
                  >
                    {res.targetName}: {res.ok ? "OK" : "NG"}
                  </span>
                {/each}
              </span>
            </div>
            <p class="history-text" class:is-muted={item.isEmptyText}>
              {item.previewText}
            </p>
          </article>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .latest-banner {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.9rem 1rem;
    border-radius: 1rem;
  }

  .history-head h6 {
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .result-list,
  .history-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .result-item {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.65rem 0.75rem;
    border-radius: 0.7rem;
    border: 1px solid var(--outline-variant);
    background: var(--surface-container);
  }

  .result-item.is-ok {
    border-color: var(--primary);
  }

  .result-item.is-fail {
    border-color: var(--error);
  }

  .result-main {
    font-size: 0.86rem;
  }

  .result-badge {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    padding: 0.14rem 0.5rem;
    border-radius: 999px;
  }

  .result-item.is-ok .result-badge {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .result-item.is-fail .result-badge {
    background: var(--error-container);
    color: var(--on-error-container);
  }

  .result-name {
    font-weight: 600;
  }

  .result-files {
    font-size: 0.78rem;
    color: var(--on-surface-variant);
  }

  .result-link {
    margin-left: auto;
    gap: 0.25rem;
    font-size: 0.8rem;
    color: var(--primary);
  }

  .result-link i {
    font-size: 1rem;
  }

  .result-note {
    font-size: 0.8rem;
    color: var(--on-surface-variant);
  }

  .result-error {
    font-size: 0.82rem;
    color: var(--error);
  }

  .history-section {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    padding-top: 0.25rem;
  }

  .history-card {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.75rem 0.9rem;
  }

  .history-meta {
    justify-content: space-between;
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .mini-status {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
  }

  .mini-status.is-ok {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .mini-status.is-fail {
    background: var(--error-container);
    color: var(--on-error-container);
  }

  .history-text {
    font-size: 0.86rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .history-text.is-muted {
    font-style: italic;
    opacity: 0.75;
  }
</style>
