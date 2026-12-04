<script lang="ts">
  import type { AppState } from "../states/appState.svelte.ts";

  interface PrivateLogsViewProps {
    app: AppState;
  }

  let { app }: PrivateLogsViewProps = $props();
</script>

<!-- 非公開ログ（Tuck Off）一覧画面 -->
<section class="logs-section" aria-label="非公開ログ一覧">
  <!-- 画面ヘッダーとJSONLエクスポート操作 -->
  <div class="row wrap logs-header">
    <div class="max header-text">
      <h5>非公開ログ（Tuck Off）</h5>
      <p class="logs-sub">
        AIフィルタでカットされた文面や手元にしまったメモが IndexedDB (<code
          >poto-db</code
        >) に保管されます。
      </p>
    </div>

    <div class="row tiny-space wrap">
      <button
        type="button"
        class="small export-button"
        disabled={app.privateLogCount === 0}
        onclick={app.handleExportPrivateLogs}
      >
        <i>download</i>
        <span>JSONL エクスポート ({app.privateLogCount})</span>
      </button>

      {#if app.privateLogCount > 0}
        <button
          type="button"
          class="border small clear-button"
          onclick={app.handleRequestClearPrivateLogs}
        >
          <i>delete_sweep</i>
          <span>すべて削除</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- 空状態またはログカード一覧 -->
  {#if app.privateLogItems.length === 0}
    <article class="border round empty-state">
      <i>inventory_2</i>
      <p>まだ非公開ログはありません。</p>
      <span>
        AIフィルタで <code>drop</code> 判定された投稿を退避すると、ここに蓄積されます。
      </span>
    </article>
  {:else}
    <ul class="log-list">
      {#each app.privateLogItems as item (item.id)}
        <li>
          <article class="border round log-card">
            <div class="row wrap tiny-space log-meta">
              <span class="status-tag" class:is-drop={item.isDrop}>
                {item.statusLabel}
              </span>
              <time datetime={item.createdAt}>{item.formattedDate}</time>

              <div class="row tiny-space card-actions">
                <button
                  type="button"
                  class="transparent small"
                  onclick={() => void app.handleCopyPrivateLog(item.id)}
                >
                  <i>{item.isCopied ? "check" : "content_copy"}</i>
                  <span>{item.isCopied ? "コピー済み" : "コピー"}</span>
                </button>
                <button
                  type="button"
                  class="transparent small delete-btn"
                  onclick={() => void app.handleRemovePrivateLog(item.id)}
                >
                  <i>delete</i>
                  <span>削除</span>
                </button>
              </div>
            </div>

            <p class="log-text">{item.text}</p>

            {#if item.reason}
              <p class="log-reason">理由: {item.reason}</p>
            {/if}

            {#if item.filesSummary}
              <p class="log-files">
                添付されていたファイル: {item.filesSummary}
              </p>
            {/if}
          </article>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .logs-section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .logs-header {
    align-items: flex-start;
    gap: 0.75rem;
  }

  .header-text {
    min-width: 0;
  }

  .header-text h5 {
    font-size: 1.12rem;
    font-weight: 700;
  }

  .logs-sub {
    margin-top: 0.25rem;
    font-size: 0.84rem;
    color: var(--on-surface-variant);
  }

  .export-button {
    background: var(--poto-plum);
    color: var(--poto-on-plum);
  }

  .clear-button {
    color: var(--error);
    border-color: color-mix(in srgb, var(--error) 45%, transparent);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.4rem;
    padding: 2.25rem 1.25rem;
    text-align: center;
    border-style: dashed;
    color: var(--on-surface-variant);
  }

  .empty-state p {
    font-weight: 600;
    color: var(--on-surface);
  }

  .empty-state span {
    font-size: 0.84rem;
  }

  .log-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .log-card {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    padding: 0.95rem 1rem;
  }

  .log-meta {
    font-size: 0.78rem;
    color: var(--on-surface-variant);
  }

  .status-tag {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.14rem 0.5rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .status-tag.is-drop {
    background: color-mix(in srgb, var(--poto-plum) 24%, transparent);
    color: var(--poto-plum);
  }

  .card-actions {
    margin-left: auto;
  }

  .delete-btn {
    color: var(--error);
  }

  .log-text {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 0.95rem;
    line-height: 1.65;
  }

  .log-reason {
    font-size: 0.82rem;
    color: var(--on-surface-variant);
    padding-top: 0.45rem;
    border-top: 1px solid var(--outline-variant);
  }

  .log-files {
    font-size: 0.76rem;
    font-family: var(--font-mono);
    color: var(--on-surface-variant);
  }
</style>
