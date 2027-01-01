<script lang="ts">
  import {
    Badge,
    Button,
    Card,
    FileTrigger,
    Icon,
    SegmentedButton,
    TextInput,
  } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import type { PrivateLogFilterMode } from "../core/appVmTypes.ts";
  import type { AppState } from "../states/appState.svelte.ts";

  interface PrivateLogsViewProps {
    app: AppState;
  }

  let { app }: PrivateLogsViewProps = $props();

  const filterOptions: readonly SegmentedItem[] = [
    { value: "all", label: "すべて" },
    { value: "manual", label: "TUCK OFF" },
    { value: "drop", label: "FILTER DROP" },
  ];

  function handleImportFiles(files: File[]): void {
    const first = files[0];
    if (first) {
      void app.handleImportPrivateLogs(first);
    }
  }
</script>

<section class="aq-stack aq-gap-4" aria-label="非公開ログ一覧">
  <div class="aq-cluster logs-header">
    <div class="aq-stack aq-gap-1 header-text">
      <h1 class="logs-heading">非公開ログ（Tuck Off）</h1>
      <p class="aq-muted logs-sub">
        投稿せずに手元へしまったメモや退避文面が IndexedDB (<code>poto-db</code
        >) に保管されます。
      </p>
    </div>

    <div class="aq-cluster aq-gap-2">
      <FileTrigger
        mode="button"
        accept=".jsonl,.ndjson,.txt,application/x-ndjson,text/plain"
        buttonLabel="JSONL 読込"
        icon="upload"
        variant="outlined"
        size="sm"
        onFiles={handleImportFiles}
      />

      <Button
        variant="tonal"
        size="sm"
        icon="download"
        disabled={app.privateLogCount === 0}
        onClick={app.handleExportPrivateLogs}
      >
        JSONL 出力 ({app.privateLogCount})
      </Button>

      {#if app.privateLogCount > 0}
        <Button
          variant="outlined"
          tone="error"
          size="sm"
          icon="delete_sweep"
          onClick={app.handleRequestClearPrivateLogs}
        >
          すべて削除
        </Button>
      {/if}
    </div>
  </div>

  {#if app.privateLogCount > 0}
    <div class="filter-toolbar">
      <div class="search-field">
        <TextInput
          type="search"
          bind:value={app.privateLogQuery}
          placeholder="本文・理由・ファイル名で検索… (/ キー)"
          ariaLabel="非公開ログを検索"
          clearable
          searchLandmark
        />
      </div>

      <SegmentedButton
        value={app.privateLogFilter}
        options={filterOptions}
        size="sm"
        ariaLabel="種別フィルタ"
        onChange={(v) => {
          if (v === "all" || v === "drop" || v === "manual") {
            app.handleChangePrivateLogFilter(v as PrivateLogFilterMode);
          }
        }}
      />
    </div>
  {/if}

  {#if app.privateLogCount === 0}
    <Card variant="outlined">
      <div class="empty-state aq-stack aq-gap-2">
        <Icon name="inventory_2" size="2rem" />
        <p class="empty-title">まだ非公開ログはありません。</p>
        <span class="aq-muted empty-sub">
          投稿画面の「投稿せず非公開ログへしまう」やフィルタ退避で保存した文面がここに蓄積されます。
        </span>
      </div>
    </Card>
  {:else if app.privateLogItems.length === 0}
    <Card variant="outlined">
      <div class="empty-state aq-stack aq-gap-3">
        <Icon name="search_off" size="2rem" />
        <p class="empty-title">
          条件に一致する非公開ログが見つかりませんでした。
        </p>
        {#if app.hasActiveLogFilter}
          <Button
            variant="outlined"
            size="sm"
            onClick={app.handleClearPrivateLogFilter}
          >
            検索・絞り込みを解除
          </Button>
        {/if}
      </div>
    </Card>
  {:else}
    <ul class="log-list aq-stack aq-gap-3">
      {#each app.privateLogItems as item (item.id)}
        <li>
          <Card as="article" variant="outlined">
            <div class="aq-stack aq-gap-2">
              <div class="aq-cluster log-meta">
                <div class="aq-cluster aq-gap-2">
                  <Badge
                    value={item.statusLabel}
                    tone={item.isDrop ? "warning" : "neutral"}
                  />
                  <time class="aq-mono aq-muted" datetime={item.createdAt}>
                    {item.formattedDate}
                  </time>
                </div>

                <div class="aq-cluster aq-gap-1">
                  <Button
                    variant="text"
                    size="sm"
                    icon="edit_note"
                    onClick={() =>
                      app.handleRestorePrivateLogToComposer(item.id)}
                  >
                    投稿欄へ戻す
                  </Button>
                  <Button
                    variant="text"
                    size="sm"
                    icon={item.isCopied ? "check" : "content_copy"}
                    onClick={() => void app.handleCopyPrivateLog(item.id)}
                  >
                    {item.isCopied ? "コピー済み" : "コピー"}
                  </Button>
                  <Button
                    variant="text"
                    tone="error"
                    size="sm"
                    icon="delete"
                    onClick={() => void app.handleRemovePrivateLog(item.id)}
                  >
                    削除
                  </Button>
                </div>
              </div>

              <p class="log-text">{item.text}</p>

              {#if item.reason}
                <p class="aq-muted log-reason">理由: {item.reason}</p>
              {/if}

              {#if item.filesSummary}
                <p class="aq-mono aq-muted log-files">
                  添付されていたファイル: {item.filesSummary}
                </p>
              {/if}
            </div>
          </Card>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .logs-header {
    justify-content: space-between;
    align-items: flex-start;
  }

  .header-text {
    flex: 1 1 15rem;
    min-inline-size: 0;
  }

  .logs-heading {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 700;
  }

  .logs-sub {
    margin: 0;
    font-size: 0.84rem;
  }

  .filter-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aq-space-2);
  }

  .search-field {
    flex: 1 1 15rem;
    min-inline-size: 0;
  }

  .empty-state {
    align-items: center;
    padding-block: var(--aq-space-6);
    text-align: center;
  }

  .empty-title {
    margin: 0;
    font-weight: 600;
  }

  .empty-sub {
    font-size: 0.84rem;
  }

  .log-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .log-meta {
    justify-content: space-between;
    align-items: center;
    font-size: 0.78rem;
  }

  .log-text {
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .log-reason {
    margin: 0;
    padding-block-start: var(--aq-space-2);
    font-size: 0.82rem;
    border-block-start: 1px solid var(--outline-variant);
  }

  .log-files {
    margin: 0;
    font-size: 0.76rem;
    overflow-wrap: anywhere;
  }
</style>
