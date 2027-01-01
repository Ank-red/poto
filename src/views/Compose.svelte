<script lang="ts">
  import { Badge, Button, Card, Progress } from "aquarim/svelte";
  import FieldSend from "../components/FieldSend.svelte";
  import type { AppState } from "../states/appState.svelte.ts";
  import ComposeFilterResult from "./ComposeFilterResult.svelte";
  import ComposeNgWordAlert from "./ComposeNgWordAlert.svelte";
  import ComposePostHistoryList from "./ComposePostHistoryList.svelte";
  import ComposeSetupGuideBanner from "./ComposeSetupGuideBanner.svelte";

  interface ComposeViewProps {
    app: AppState;
  }

  let { app }: ComposeViewProps = $props();
</script>

<div class="aq-stack aq-gap-3">
  <ComposeSetupGuideBanner
    issues={app.setupIssues}
    collapsed={app.setupGuideCollapsed}
    onToggleCollapse={app.toggleSetupGuide}
    onOpenSettings={() => app.openSettings("targets")}
    onOpenOnboarding={() => app.openOnboarding("ngwords")}
  />

  <ComposeNgWordAlert
    result={app.ngWordCheckResult}
    disabled={app.isBusy}
    hasAiStepNext={app.isAiFilterEffectivelyEnabled}
    onTuckOff={() => void app.handleTuckOffFromNgWord()}
    onContinue={() => void app.handleContinueAfterNgWord()}
    onBackToEdit={app.handleDismissNgWordAlert}
  />

  <ComposeFilterResult
    view={app.filterView}
    bind:editableRevisedText={app.editableRevisedText}
    disabled={app.isBusy}
    onPostOriginal={app.handlePostOriginal}
    onPostRevised={app.handlePostRevised}
    onTuckOff={() => void app.handleTuckOffFromDecision()}
    onPostWithoutFilter={app.handlePostWithoutFilter}
    onCancelFilter={app.handleCancelFilter}
    onOpenSettings={() => app.openSettings("ai")}
    onDismiss={app.handleDismissFilter}
  />

  {#if app.isConvertingMedia && app.mediaConvertProgress}
    <div aria-live="polite" aria-label="画像を変換中">
      <Card variant="outlined">
        <div class="aq-stack aq-gap-2">
          <div class="aq-cluster converting-head">
            <strong>
              画像を {app.settings.imageConvert.format.toUpperCase()} へ変換中…（{app
                .mediaConvertProgress.currentIndex}
              / {app.mediaConvertProgress.totalCount} 件）
            </strong>
            <div class="aq-cluster aq-gap-2">
              <Badge
                value={`${app.mediaConvertProgress.percent}%`}
                tone="primary"
              />
              <Button
                variant="outlined"
                size="sm"
                icon="close"
                onClick={app.handleCancelMediaConvert}
              >
                キャンセル
              </Button>
            </div>
          </div>
          <Progress
            value={app.mediaConvertProgress.percent}
            max={100}
            ariaLabel="画像変換進捗"
          />
          <span
            class="aq-mono aq-muted aq-truncate file-note"
            title={app.mediaConvertProgress.fileName}
          >
            処理中: {app.mediaConvertProgress.fileName}
          </span>
        </div>
      </Card>
    </div>
  {/if}

  {#if app.isDispatching}
    <div aria-live="polite">
      <Card variant="outlined">
        <div class="aq-cluster aq-gap-3">
          <Progress variant="ring" size="1.4rem" ariaLabel="並列送信中" />
          <span>有効な投稿先（{app.enabledTargets.length}件）へ並列送信中…</span
          >
        </div>
      </Card>
    </div>
  {/if}

  {#if app.draftReady}
    {#key app.composerKey}
      <FieldSend
        maxFiles={20}
        disabled={app.isBusy}
        initialText={app.initialDraftText}
        initialFiles={app.initialDraftFiles}
        onDraftChange={app.handleDraftChange}
        onSubmit={app.handleSendSubmit}
      />
    {/key}
  {:else}
    <Card variant="outlined">
      <div class="aq-cluster skeleton-row">
        <Progress variant="ring" size="1.5rem" ariaLabel="下書き読み込み中" />
        <span class="aq-muted">下書きを読み込み中…</span>
      </div>
    </Card>
  {/if}

  {#if app.targetMeters.length > 0 && (app.currentDraftText.length > 0 || app.currentDraftFiles.length > 0)}
    <div class="aq-cluster aq-gap-2" aria-label="投稿先ごとの上限状況">
      {#each app.targetMeters as meter (meter.id)}
        <span
          class={[
            "meter-pill",
            (meter.textOver || meter.fileOver) && "is-over",
          ]}
        >
          <span class="meter-name">
            {#if meter.groupName}
              [{meter.groupName}]
            {/if}
            {meter.name}
          </span>
          <span class="aq-mono">
            {meter.textLength} / {meter.maxTextLength}文字
          </span>
          {#if meter.fileCount > 0}
            <span class="aq-mono">
              ・{meter.fileCount} / {meter.maxFiles}枚
            </span>
          {/if}
        </span>
      {/each}
    </div>
  {/if}

  <div class="composer-subbar">
    <span class="aq-muted draft-status">
      下書きは IndexedDB に自動保存されます（AVIF画像も無変換で保持）
    </span>
    <Button
      variant="outlined"
      size="sm"
      icon="inventory_2"
      disabled={!app.canTuckOffManually}
      onClick={() => void app.handleManualTuckOff()}
    >
      投稿せず非公開ログへしまう
    </Button>
  </div>

  <ComposePostHistoryList
    latestResults={app.latestResults}
    failedRetryCount={app.failedRetryCount}
    isDispatching={app.isDispatching}
    historyItems={app.visibleHistory}
    totalHistoryCount={app.postHistory.length}
    showAllHistory={app.showAllHistory}
    canToggleHistory={app.canToggleHistory}
    onRetryFailed={() => void app.handleRetryFailedTargets()}
    onDismissLatest={app.handleDismissLatestResults}
    onToggleShowAll={app.toggleShowAllHistory}
    onCopyHistory={(id) => void app.handleCopyHistoryText(id)}
    onReuseHistory={app.handleReuseHistoryText}
    onRequestClearHistory={app.handleRequestClearPostHistory}
  />
</div>

<style>
  .converting-head {
    justify-content: space-between;
    align-items: center;
  }

  .file-note {
    font-size: 0.76rem;
  }

  .skeleton-row {
    justify-content: center;
    align-items: center;
    padding-block: var(--aq-space-5);
  }

  .meter-pill {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.35rem;
    min-inline-size: 0;
    max-inline-size: 100%;
    padding: 0.22rem 0.65rem;
    font-size: 0.75rem;
    color: var(--on-surface-variant);
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
  }

  .meter-pill.is-over {
    font-weight: 600;
    color: var(--on-warning-container);
    background-color: var(--warning-container);
    border-color: var(--warning);
  }

  .meter-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .composer-subbar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: var(--aq-space-2);
  }

  .draft-status {
    flex: 1 1 14rem;
    min-inline-size: 0;
    font-size: 0.78rem;
  }
</style>
