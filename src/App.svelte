<script lang="ts">
  import { BarTitle } from "@ankred/toolkit-ui/svelte";
  import { onDestroy, onMount } from "svelte";
  import BarTarget from "./components/BarTarget.svelte";
  import DialogConfirm from "./components/DialogConfirm.svelte";
  import DialogSettings from "./components/DialogSettings.svelte";
  import { AppState } from "./states/appState.svelte.ts";
  import Compose from "./views/Compose.svelte";
  import Onboarding from "./views/Onboarding.svelte";
  import PrivateLogs from "./views/PrivateLogs.svelte";

  const app = new AppState();

  onMount(() => {
    void app.initialize();
  });

  onDestroy(app.destroy);
</script>

<!-- インストール版 PWA（Window Controls Overlay 有効時）向け共通アプリタイトルバー -->
<BarTitle
  title={__APP_TITLE__}
  version={__APP_VERSION__}
  icon="send"
  titleAlign="left"
  visibility="auto"
/>

<!-- アプリケーション全体レイアウト -->
<div
  class="app-shell poto-stack"
  inert={app.settingsOpen || app.confirmDialog !== null}
>
  <!-- ヘッダーおよび投稿先ターゲットバー -->
  <BarTarget
    chips={app.targetChips}
    activeView={app.activeView}
    privateLogCount={app.privateLogCount}
    enableAiFilter={app.isAiFilterEffectivelyEnabled}
    themeIcon={app.themeIcon}
    themeLabel={app.themeLabel}
    onToggleChip={app.handleToggleChip}
    onToggleAiFilter={app.handleToggleAiFilter}
    onCycleTheme={app.handleCycleTheme}
    onChangeView={app.handleChangeView}
    onOpenSettings={app.openSettings}
  />

  <!-- メインコンテンツ領域 -->
  <main class="main-content poto-stack">
    <!-- 通知バナー -->
    {#if app.noticeBanner}
      <article
        class="border row wrap tiny-space notice-banner"
        class:is-warning={app.noticeBanner.tone === "warning"}
        class:is-success={app.noticeBanner.tone === "success"}
        role="status"
      >
        <span class="max notice-text">{app.noticeBanner.text}</span>
        {#if app.noticeBanner.actionLabel && app.noticeBanner.onAction}
          <button
            type="button"
            class="border small notice-action"
            onclick={app.noticeBanner.onAction}
          >
            <i aria-hidden="true">undo</i>
            <span>{app.noticeBanner.actionLabel}</span>
          </button>
        {/if}
        <button
          type="button"
          class="circle transparent small"
          aria-label="通知を閉じる"
          onclick={app.handleDismissNotice}
        >
          <i aria-hidden="true">close</i>
        </button>
      </article>
    {/if}

    <!-- 画面ビュー切替 -->
    {#if app.activeView === "onboarding"}
      {#key app.onboardingKey}
        <Onboarding {app} initialStep={app.onboardingInitialStep} />
      {/key}
    {:else if app.activeView === "compose"}
      <Compose {app} />
    {:else}
      <PrivateLogs {app} />
    {/if}
  </main>
</div>

<!-- 設定モーダル -->
<DialogSettings
  open={app.settingsOpen}
  suspendEscape={app.confirmDialog !== null}
  settings={app.settings}
  storagePersisted={app.storagePersisted}
  onSave={app.handleSaveSettings}
  onPersistSilently={app.handlePersistSettingsSilently}
  onNgWordCachesUpdated={app.handleNgWordCachesUpdated}
  onOpenOnboarding={() => app.openOnboarding("ai")}
  onRequestClose={app.requestCloseSettings}
  onClose={app.closeSettings}
/>

<!-- 枚数上限超過・全削除の確認ダイアログ -->
<DialogConfirm
  open={app.confirmDialog !== null}
  title={app.confirmDialog?.title ?? ""}
  message={app.confirmDialog?.message ?? ""}
  details={app.confirmDialog?.details ?? []}
  confirmLabel={app.confirmDialog?.confirmLabel ?? "続行する"}
  tone={app.confirmDialog?.tone ?? "warning"}
  onConfirm={app.handleConfirmDialog}
  onCancel={app.handleCancelDialog}
/>

<style>
  .app-shell {
    inline-size: 100%;
    max-inline-size: 780px;
    margin: 0 auto;
    min-block-size: 100dvh;
    min-width: 0;
    overflow-x: clip;
    /* ノッチ・ステータスバーと、ウィンドウ操作部を重ねた PWA 表示（Window Controls Overlay）のタイトルバー領域を避ける */
    padding-block-start: max(
      1rem,
      env(safe-area-inset-top),
      calc(var(--ank-titlebar-height, 0px) + 0.5rem),
      env(titlebar-area-height, 0px)
    );
    padding-block-end: max(2rem, env(safe-area-inset-bottom));
    padding-inline-start: max(1rem, env(safe-area-inset-left));
    padding-inline-end: max(1rem, env(safe-area-inset-right));
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .main-content {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    min-width: 0;
    padding: 0;
    overflow: visible;
  }

  .notice-banner {
    padding: 0.55rem 0.75rem 0.55rem 0.95rem;
    border-radius: 0.85rem;
    font-size: 0.86rem;
    color: var(--on-surface-variant);
  }

  .notice-text {
    min-width: 0;
  }

  .notice-action {
    flex-shrink: 0;
  }

  .notice-banner.is-success {
    border-color: var(--primary);
    background: color-mix(
      in srgb,
      var(--primary-container) 32%,
      var(--surface-container-low)
    );
    color: var(--on-surface);
  }

  .notice-banner.is-warning {
    border-color: var(--poto-amber);
    background: color-mix(
      in srgb,
      var(--poto-amber) 12%,
      var(--surface-container-low)
    );
    color: var(--poto-amber);
  }
</style>
