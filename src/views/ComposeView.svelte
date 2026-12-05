<script lang="ts">
  import FilterResult from "../components/FilterResult.svelte";
  import PostHistoryList from "../components/PostHistoryList.svelte";
  import Send from "../components/Send.svelte";
  import SetupGuideBanner from "../components/SetupGuideBanner.svelte";
  import type { AppState } from "../states/appState.svelte.ts";

  interface ComposeViewProps {
    app: AppState;
  }

  let { app }: ComposeViewProps = $props();
</script>

<!-- 未設定項目・投稿先不備の案内カード -->
<SetupGuideBanner
  issues={app.setupIssues}
  onOpenSettings={app.openSettings}
  onOpenOnboarding={() => app.openOnboarding(1)}
/>

<!-- AI判定結果・修正比較・退避確認エリア -->
<FilterResult
  view={app.filterView}
  bind:editableRevisedText={app.editableRevisedText}
  disabled={app.isBusy}
  onPostOriginal={app.handlePostOriginal}
  onPostRevised={app.handlePostRevised}
  onTuckOff={() => void app.handleTuckOffFromDecision()}
  onPostWithoutFilter={app.handlePostWithoutFilter}
  onOpenSettings={app.openSettings}
  onDismiss={app.handleDismissFilter}
/>

<!-- 並列送信中の進捗インジケータ -->
{#if app.isDispatching}
  <article
    class="border round row tiny-space dispatching-bar"
    aria-live="polite"
  >
    <progress class="circle small"></progress>
    <span>有効な投稿先（{app.enabledTargets.length}件）へ並列送信中…</span>
  </article>
{/if}

<!-- 汎用入力コンポーネント（下書き復元・リセット時に再マウント） -->
{#if app.draftReady}
  {#key app.composerKey}
    <Send
      maxFiles={20}
      disabled={app.isBusy}
      initialText={app.initialDraftText}
      initialFiles={app.initialDraftFiles}
      onDraftChange={app.handleDraftChange}
      onSubmit={app.handleSendSubmit}
    />
  {/key}
{:else}
  <article class="border round composer-skeleton">
    <progress class="circle small"></progress>
    <span>下書きを読み込み中…</span>
  </article>
{/if}

<!-- 下書き自動保存案内と手動退避ショートカット -->
<div class="row wrap tiny-space composer-subbar">
  <span class="max draft-status">
    下書きは IndexedDB に自動保存されます（AVIF画像も無変換で保持）
  </span>
  <button
    type="button"
    class="border small tuck-shortcut"
    disabled={!app.canTuckOffManually}
    onclick={() => void app.handleManualTuckOff()}
  >
    <i>inventory_2</i>
    <span>投稿せず非公開ログへしまう</span>
  </button>
</div>

<!-- 最新送信結果および最近の投稿履歴 -->
<PostHistoryList
  latestResults={app.latestResults}
  historyItems={app.visibleHistory}
  totalHistoryCount={app.postHistory.length}
  showAllHistory={app.showAllHistory}
  canToggleHistory={app.canToggleHistory}
  onDismissLatest={app.handleDismissLatestResults}
  onToggleShowAll={app.toggleShowAllHistory}
/>

<style>
  .dispatching-bar {
    padding: 0.75rem 1rem;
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
    color: var(--on-surface-variant);
    font-size: 0.88rem;
  }

  .composer-subbar {
    padding: 0 0.2rem;
  }

  .draft-status {
    min-width: 0;
    font-size: 0.76rem;
    color: var(--on-surface-variant);
  }

  .tuck-shortcut {
    color: var(--poto-plum);
    border-color: color-mix(in srgb, var(--poto-plum) 45%, transparent);
  }
</style>
