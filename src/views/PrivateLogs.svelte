<script lang="ts">
  import type { AppState } from "../states/appState.svelte.ts";

  interface PrivateLogsViewProps {
    app: AppState;
  }

  let { app }: PrivateLogsViewProps = $props();
  let importInputEl = $state<HTMLInputElement | null>(null);

  function openImportPicker(): void {
    importInputEl?.click();
  }

  function handleImportFileChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void app.handleImportPrivateLogs(file);
    }
    input.value = "";
  }
</script>

<!-- 非公開ログ（Tuck Off）一覧画面 -->
<section class="logs-section poto-stack" aria-label="非公開ログ一覧">
  <!-- 画面ヘッダーとJSONLインポート・エクスポート操作 -->
  <div class="row wrap logs-header">
    <div class="max header-text poto-stack">
      <h5>非公開ログ（Tuck Off）</h5>
      <p class="logs-sub">
        AIフィルタでカットされた文面や手元にしまったメモが IndexedDB (<code
          >poto-db</code
        >) に保管されます。
      </p>
    </div>

    <div class="row tiny-space wrap">
      <input
        bind:this={importInputEl}
        type="file"
        accept=".jsonl,.ndjson,.txt,application/x-ndjson,text/plain"
        class="hidden-file-input"
        tabindex={-1}
        onchange={handleImportFileChange}
      />

      <button type="button" class="border small" onclick={openImportPicker}>
        <i aria-hidden="true">upload</i>
        <span>JSONL 読込</span>
      </button>

      <button
        type="button"
        class="small export-button"
        disabled={app.privateLogCount === 0}
        onclick={app.handleExportPrivateLogs}
      >
        <i aria-hidden="true">download</i>
        <span>JSONL 出力 ({app.privateLogCount})</span>
      </button>

      {#if app.privateLogCount > 0}
        <button
          type="button"
          class="border small clear-button"
          onclick={app.handleRequestClearPrivateLogs}
        >
          <i aria-hidden="true">delete_sweep</i>
          <span>すべて削除</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- 検索バーおよび種別フィルタ（1件以上保存されている場合） -->
  {#if app.privateLogCount > 0}
    <div class="filter-toolbar">
      <div class="field label border search-field">
        <input
          id="poto-log-search"
          class="active"
          type="search"
          placeholder="本文・理由・ファイル名で検索…"
          bind:value={app.privateLogQuery}
        />
        <label class="active" for="poto-log-search">非公開ログを検索</label>
      </div>

      <nav class="group connected filter-nav" aria-label="種別フィルタ">
        <button
          type="button"
          class="small"
          class:active={app.privateLogFilter === "all"}
          aria-pressed={app.privateLogFilter === "all"}
          onclick={() => app.handleChangePrivateLogFilter("all")}
        >
          すべて
        </button>
        <button
          type="button"
          class="small"
          class:active={app.privateLogFilter === "drop"}
          aria-pressed={app.privateLogFilter === "drop"}
          onclick={() => app.handleChangePrivateLogFilter("drop")}
        >
          AI DROP
        </button>
        <button
          type="button"
          class="small"
          class:active={app.privateLogFilter === "manual"}
          aria-pressed={app.privateLogFilter === "manual"}
          onclick={() => app.handleChangePrivateLogFilter("manual")}
        >
          TUCK OFF
        </button>
      </nav>
    </div>
  {/if}

  <!-- 空状態・絞り込み0件・ログカード一覧 -->
  {#if app.privateLogCount === 0}
    <article class="border empty-state poto-stack">
      <i aria-hidden="true">inventory_2</i>
      <p>まだ非公開ログはありません。</p>
      <span>
        AIフィルタで <code>drop</code> 判定された投稿を退避すると、ここに蓄積されます。
      </span>
    </article>
  {:else if app.privateLogItems.length === 0}
    <article class="border empty-state poto-stack">
      <i aria-hidden="true">search_off</i>
      <p>条件に一致する非公開ログが見つかりませんでした。</p>
      {#if app.hasActiveLogFilter}
        <button
          type="button"
          class="border small"
          onclick={app.handleClearPrivateLogFilter}
        >
          検索・絞り込みを解除
        </button>
      {/if}
    </article>
  {:else}
    <ul class="log-list poto-stack">
      {#each app.privateLogItems as item (item.id)}
        <li>
          <article class="border log-card poto-stack">
            <div class="row wrap tiny-space log-meta">
              <span class="status-tag" class:is-drop={item.isDrop}>
                {item.statusLabel}
              </span>
              <time datetime={item.createdAt}>{item.formattedDate}</time>

              <div class="row wrap tiny-space card-actions">
                <button
                  type="button"
                  class="transparent small"
                  onclick={() => app.handleRestorePrivateLogToComposer(item.id)}
                >
                  <i aria-hidden="true">edit_note</i>
                  <span>投稿欄へ戻す</span>
                </button>
                <button
                  type="button"
                  class="transparent small"
                  onclick={() => void app.handleCopyPrivateLog(item.id)}
                >
                  <i aria-hidden="true"
                    >{item.isCopied ? "check" : "content_copy"}</i
                  >
                  <span>{item.isCopied ? "コピー済み" : "コピー"}</span>
                </button>
                <button
                  type="button"
                  class="transparent small delete-btn"
                  onclick={() => void app.handleRemovePrivateLog(item.id)}
                >
                  <i aria-hidden="true">delete</i>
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
    gap: 0.9rem;
  }

  .logs-header {
    align-items: flex-start;
    gap: 0.75rem;
  }

  .header-text {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .header-text h5 {
    font-size: 1.12rem;
    font-weight: 700;
  }

  .logs-sub {
    font-size: 0.84rem;
    color: var(--on-surface-variant);
  }

  .hidden-file-input {
    display: none;
  }

  .export-button {
    background: var(--poto-plum);
    color: var(--poto-on-plum);
  }

  .clear-button {
    color: var(--error);
    border-color: color-mix(in srgb, var(--error) 45%, transparent);
  }

  .filter-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.65rem;
  }

  .search-field {
    flex: 1 1 240px;
    min-width: 0;
    margin: 0;
  }

  .filter-nav {
    flex-shrink: 0;
    max-inline-size: 100%;
    flex-wrap: wrap;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2.25rem 1.25rem;
    border-radius: 1rem;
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
    border-radius: 0.95rem;
  }

  .log-meta {
    font-size: 0.78rem;
    color: var(--on-surface-variant);
    align-items: center;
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
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
  }

  .log-files {
    font-size: 0.76rem;
    font-family: var(--font-mono);
    color: var(--on-surface-variant);
    word-break: break-word;
  }
</style>
