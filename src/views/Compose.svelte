<script lang="ts">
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

<!-- 未設定項目・投稿先不備の案内カード -->
<ComposeSetupGuideBanner
  issues={app.setupIssues}
  collapsed={app.setupGuideCollapsed}
  onToggleCollapse={app.toggleSetupGuide}
  onOpenSettings={app.openSettings}
  onOpenOnboarding={() => app.openOnboarding("ai")}
/>

<!-- 前段ローカルNGワード辞書ヒット時の確認パネル -->
<ComposeNgWordAlert
  result={app.ngWordCheckResult}
  disabled={app.isBusy}
  hasAiStepNext={app.isAiFilterEffectivelyEnabled}
  onTuckOff={() => void app.handleTuckOffFromNgWord()}
  onContinue={() => void app.handleContinueAfterNgWord()}
  onBackToEdit={app.handleDismissNgWordAlert}
/>

<!-- AI判定結果・修正比較・退避確認エリア -->
<ComposeFilterResult
  view={app.filterView}
  bind:editableRevisedText={app.editableRevisedText}
  disabled={app.isBusy}
  onPostOriginal={app.handlePostOriginal}
  onPostRevised={app.handlePostRevised}
  onTuckOff={() => void app.handleTuckOffFromDecision()}
  onPostWithoutFilter={app.handlePostWithoutFilter}
  onCancelFilter={app.handleCancelFilter}
  onOpenSettings={app.openSettings}
  onDismiss={app.handleDismissFilter}
/>

<!-- 画像変換（WASM+WebWorker）中の進捗プログレスバー -->
{#if app.isConvertingMedia && app.mediaConvertProgress}
  {@const progress = app.mediaConvertProgress}
  <article
    class="border poto-stack converting-bar"
    aria-live="polite"
    aria-label="画像を変換中"
  >
    <div class="row tiny-space wrap converting-head">
      <strong class="max">
        画像を {app.settings.imageConvert.format.toUpperCase()} へ変換中…（{progress.currentIndex}
        / {progress.totalCount} 件）
      </strong>
      <span class="converting-percent">{progress.percent}%</span>
      <button
        type="button"
        class="border small"
        onclick={app.handleCancelMediaConvert}
      >
        <i aria-hidden="true">close</i>
        <span>キャンセル</span>
      </button>
    </div>
    <progress value={progress.percent} max={100}></progress>
    <span class="converting-file" title={progress.fileName}>
      処理中: {progress.fileName}
    </span>
  </article>
{/if}

<!-- 並列送信中の進捗インジケータ -->
{#if app.isDispatching}
  <article class="border row tiny-space dispatching-bar" aria-live="polite">
    <progress class="circle small"></progress>
    <span>有効な投稿先（{app.enabledTargets.length}件）へ並列送信中…</span>
  </article>
{/if}

<!-- 汎用入力コンポーネント（下書き復元・リセット時に再マウント） -->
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
  <article class="border composer-skeleton">
    <progress class="circle small"></progress>
    <span>下書きを読み込み中…</span>
  </article>
{/if}

<!-- 有効ターゲット別のリアルタイム文字数・枚数ステータス（Send.svelte と疎結合に親側で表示） -->
{#if app.targetMeters.length > 0 && (app.currentDraftText.length > 0 || app.currentDraftFiles.length > 0)}
  <div
    class="row wrap tiny-space meter-strip"
    aria-label="投稿先ごとの上限状況"
  >
    {#each app.targetMeters as meter (meter.id)}
      <span class="meter-pill" class:is-over={meter.textOver || meter.fileOver}>
        <span class="meter-name">
          {#if meter.groupName}
            [{meter.groupName}]
          {/if}
          {meter.name}
        </span>
        <span class="meter-val">
          {meter.textLength} / {meter.maxTextLength}文字
        </span>
        {#if meter.fileCount > 0}
          <span class="meter-val">
            ・{meter.fileCount} / {meter.maxFiles}枚
          </span>
        {/if}
      </span>
    {/each}
  </div>
{/if}

<!-- 下書き自動保存案内と手動退避ショートカット -->
<div class="composer-subbar">
  <span class="draft-status">
    下書きは IndexedDB に自動保存されます（AVIF画像も無変換で保持）
  </span>
  <button
    type="button"
    class="border small tuck-shortcut"
    disabled={!app.canTuckOffManually}
    onclick={() => void app.handleManualTuckOff()}
  >
    <i aria-hidden="true">inventory_2</i>
    <span>投稿せず非公開ログへしまう</span>
  </button>
</div>

<!-- 最新送信結果および最近の投稿履歴 -->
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

<style>
  .converting-bar {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.8rem 1rem;
    border-radius: 0.9rem;
    border-color: var(--primary);
    background: color-mix(
      in srgb,
      var(--primary-container) 24%,
      var(--surface-container-low)
    );
    font-size: 0.86rem;
  }

  .converting-head {
    align-items: center;
  }

  .converting-head strong {
    min-width: 0;
  }

  .converting-percent {
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--primary);
  }

  .converting-bar progress {
    inline-size: 100%;
  }

  .converting-file {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: 0.76rem;
    color: var(--on-surface-variant);
  }

  .dispatching-bar {
    padding: 0.75rem 1rem;
    border-radius: 0.9rem;
    border-color: var(--primary);
    background: color-mix(
      in srgb,
      var(--primary-container) 28%,
      var(--surface-container-low)
    );
    font-size: 0.88rem;
  }

  .composer-skeleton {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.65rem;
    padding: 2rem;
    border-radius: 1rem;
    color: var(--on-surface-variant);
    font-size: 0.88rem;
  }

  .meter-strip {
    gap: 0.4rem;
    padding: 0 0.15rem;
    min-width: 0;
    max-inline-size: 100%;
  }

  .meter-pill {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.25rem 0.35rem;
    max-inline-size: 100%;
    min-width: 0;
    padding: 0.22rem 0.6rem;
    border-radius: 0.9rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .meter-pill.is-over {
    border-color: var(--poto-amber);
    background: color-mix(in srgb, var(--poto-amber) 14%, transparent);
    color: var(--poto-amber);
    font-weight: 600;
  }

  .meter-name {
    font-weight: 600;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .meter-val {
    font-family: var(--font-mono);
    white-space: nowrap;
  }

  .composer-subbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.55rem;
    padding: 0 0.15rem;
  }

  .draft-status {
    min-width: 0;
    flex: 1 1 220px;
    font-size: 0.76rem;
    line-height: 1.45;
    color: var(--on-surface-variant);
  }

  .tuck-shortcut {
    flex-shrink: 0;
    color: var(--poto-plum);
    border-color: color-mix(in srgb, var(--poto-plum) 45%, transparent);
  }

  @media (max-width: 600px) {
    .composer-subbar {
      flex-direction: column;
      align-items: stretch;
    }

    .draft-status {
      flex: none;
    }

    .tuck-shortcut {
      align-self: flex-end;
    }
  }
</style>
