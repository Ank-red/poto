<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
  import type { TargetPostResult } from "../core/types.ts";
  import type { PostHistoryViewModel } from "../states/appState.svelte.ts";
  import XSharePanel from "./ComposeXSharePanel.svelte";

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
</script>

<!-- 直近の並列投稿結果バナー -->
{#if latestResults && latestResults.length > 0}
  <article class="border latest-banner poto-stack" aria-live="polite">
    <div class="row wrap tiny-space latest-head">
      <strong class="max">最新の送信結果</strong>
      {#if failedRetryCount > 0}
        <button
          type="button"
          class="small retry-button"
          disabled={isDispatching}
          onclick={onRetryFailed}
        >
          <i aria-hidden="true">refresh</i>
          <span>失敗した投稿先（{failedRetryCount}件）へ再送信</span>
        </button>
      {/if}
      <button type="button" class="transparent small" onclick={onDismissLatest}>
        閉じる
      </button>
    </div>

    <ul class="result-list poto-stack">
      {#each latestResults as result (result.targetId)}
        {@const safePostUrl = sanitizeExternalHttpUrl(result.postUrl)}
        <li
          class="result-item poto-stack"
          class:is-ok={result.ok}
          class:is-fail={!result.ok}
        >
          <div class="row wrap tiny-space result-main">
            <span class="result-badge"
              >{result.ok ? (result.share ? "共有待ち" : "成功") : "失敗"}</span
            >
            <span class="result-name">{result.targetName}</span>
            {#if result.uploadedFileCount > 0}
              <span class="result-files">
                添付 {result.uploadedFileCount}件
                {#if result.truncatedFromCount}
                  （元 {result.truncatedFromCount}件から上限切り詰め）
                {/if}
              </span>
            {/if}
            {#if safePostUrl && !result.share}
              <a
                class="result-link"
                href={safePostUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>投稿を開く</span>
                <i aria-hidden="true">open_in_new</i>
              </a>
            {/if}
          </div>
          {#if result.note}
            <p class="result-note">{result.note}</p>
          {/if}
          {#if result.ok && result.share}
            <XSharePanel
              text={result.share.text}
              files={result.share.files}
              intentUrl={result.postUrl}
            />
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
  <section class="history-section poto-stack" aria-label="最近の投稿履歴">
    <div class="row wrap tiny-space history-head">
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
      <button
        type="button"
        class="transparent small clear-history-btn"
        onclick={onRequestClearHistory}
      >
        <i aria-hidden="true">delete_sweep</i>
        <span>履歴クリア</span>
      </button>
    </div>

    <ul class="history-list poto-stack">
      {#each historyItems as item (item.id)}
        <li>
          <article class="border history-card poto-stack">
            <div class="row wrap tiny-space history-meta">
              <div class="row tiny-space history-meta-left">
                <time datetime={item.createdAt}>{item.formattedDate}</time>
                <span
                  class="filter-tag"
                  class:is-pass={item.filterStatus === "pass"}
                  class:is-revise={item.filterStatus === "revise"}
                  class:is-drop={item.filterStatus === "drop"}
                >
                  {item.filterStatusLabel}
                </span>
              </div>

              <span class="row wrap tiny-space history-targets">
                {#each item.results as res (res.targetId)}
                  {@const safeResUrl = sanitizeExternalHttpUrl(res.postUrl)}
                  {#if safeResUrl}
                    <a
                      class="mini-status is-link"
                      class:is-ok={res.ok}
                      class:is-fail={!res.ok}
                      href={safeResUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${res.targetName} の投稿を開く`}
                    >
                      <span>{res.targetName}: {res.ok ? "OK" : "NG"}</span>
                      <i aria-hidden="true">open_in_new</i>
                    </a>
                  {:else}
                    <span
                      class="mini-status"
                      class:is-ok={res.ok}
                      class:is-fail={!res.ok}
                    >
                      {res.targetName}: {res.ok ? "OK" : "NG"}
                    </span>
                  {/if}
                {/each}
              </span>
            </div>

            <p class="history-text" class:is-muted={item.isEmptyText}>
              {item.previewText}
            </p>

            {#if !item.isEmptyText}
              <div class="row tiny-space history-actions">
                <button
                  type="button"
                  class="transparent small"
                  onclick={() => onCopyHistory(item.id)}
                >
                  <i aria-hidden="true"
                    >{item.isCopied ? "check" : "content_copy"}</i
                  >
                  <span>{item.isCopied ? "コピー済み" : "コピー"}</span>
                </button>
                <button
                  type="button"
                  class="transparent small"
                  onclick={() => onReuseHistory(item.id)}
                >
                  <i aria-hidden="true">edit_note</i>
                  <span>本文を再利用</span>
                </button>
              </div>
            {/if}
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

  .latest-head {
    align-items: center;
  }

  .retry-button {
    color: var(--poto-on-amber);
    background: var(--poto-amber);
  }

  .history-head {
    align-items: center;
  }

  .history-head h6 {
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .clear-history-btn {
    color: var(--on-surface-variant);
  }

  .result-list,
  .history-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    list-style: none;
  }

  .result-item {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.65rem 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: 0.7rem;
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
    padding: 0.14rem 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    border-radius: 999px;
  }

  .result-item.is-ok .result-badge {
    color: var(--on-primary-container);
    background: var(--primary-container);
  }

  .result-item.is-fail .result-badge {
    color: var(--on-error-container);
    background: var(--error-container);
  }

  .result-name {
    font-weight: 600;
  }

  .result-files {
    font-size: 0.78rem;
    color: var(--on-surface-variant);
  }

  .result-link {
    gap: 0.25rem;
    margin-left: auto;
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
    gap: 0.45rem;
    padding: 0.75rem 0.9rem;
    border-radius: 0.85rem;
  }

  .history-meta {
    justify-content: space-between;
    align-items: center;
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .history-meta-left {
    align-items: center;
  }

  .filter-tag {
    padding: 0.08rem 0.4rem;
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    color: var(--on-surface-variant);
    background: var(--surface-container-highest);
    border-radius: 999px;
  }

  .filter-tag.is-pass {
    color: var(--on-primary-container);
    background: var(--primary-container);
  }

  .filter-tag.is-revise {
    color: var(--poto-amber);
    background: color-mix(in srgb, var(--poto-amber) 22%, transparent);
  }

  .filter-tag.is-drop {
    color: var(--poto-plum);
    background: color-mix(in srgb, var(--poto-plum) 24%, transparent);
  }

  .mini-status {
    gap: 0.2rem;
    padding: 0.1rem 0.45rem;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    border-radius: 999px;
  }

  .mini-status.is-link:hover {
    text-decoration: underline;
  }

  .mini-status i {
    font-size: 0.78rem;
  }

  .mini-status.is-ok {
    color: var(--on-primary-container);
    background: var(--primary-container);
  }

  .mini-status.is-fail {
    color: var(--on-error-container);
    background: var(--error-container);
  }

  .history-text {
    display: -webkit-box;
    overflow: hidden;
    font-size: 0.86rem;
    line-height: 1.5;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--on-surface-variant);
    -webkit-box-orient: vertical;
  }

  .history-text.is-muted {
    font-style: italic;
    opacity: 0.75;
  }

  .history-actions {
    justify-content: flex-end;
    padding-top: 0.2rem;
    border-top: 1px solid
      color-mix(in srgb, var(--outline-variant) 55%, transparent);
    border-radius: 0;
  }
</style>
