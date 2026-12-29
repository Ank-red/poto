<script lang="ts">
  import { BarTitle } from "@ankred/toolkit-ui/svelte";
  import type { TitlebarAction, TitlebarBadge } from "@ankred/toolkit-ui/types";
  import { onDestroy, onMount } from "svelte";
  import BarTarget from "./components/BarTarget.svelte";
  import DialogConfirm from "./components/DialogConfirm.svelte";
  import DialogSettings from "./components/DialogSettings.svelte";
  import { AppState } from "./states/appState.svelte.ts";
  import Compose from "./views/Compose.svelte";
  import Onboarding from "./views/Onboarding.svelte";
  import PrivateLogs from "./views/PrivateLogs.svelte";

  const app = new AppState();

  const resolvedThemeMode = $derived(
    app.settings.themePreference === "auto"
      ? "system"
      : app.settings.themePreference,
  );

  const titlebarBadges = $derived<readonly TitlebarBadge[]>([
    {
      id: "ai-filter-toggle",
      label: app.isAiFilterEffectivelyEnabled ? "AI ON" : "AI OFF",
      icon: app.isAiFilterEffectivelyEnabled ? "auto_awesome" : "block",
      tone: app.isAiFilterEffectivelyEnabled ? "primary" : "neutral",
      title: app.isAiFilterEffectivelyEnabled
        ? "AIフィルタ ON（クリックでOFFに切替）"
        : "AIフィルタ OFF（クリックでONに切替）",
      ariaLabel: app.isAiFilterEffectivelyEnabled
        ? "AIフィルタを OFF に切り替える"
        : "AIフィルタを ON に切り替える",
      onClick: app.handleToggleAiFilter,
    },
  ]);

  const titlebarActions = $derived<readonly TitlebarAction[]>([
    {
      id: "open-settings",
      icon: "settings",
      label: "設定",
      variant: "chip",
      title: "設定を開く",
      ariaLabel: "設定を開く",
      active: app.settingsOpen,
      onClick: app.openSettings,
    },
  ]);

  onMount(() => {
    void app.initialize();
  });

  onDestroy(app.destroy);
</script>

<!-- 共通アプリタイトルバー（ブランド・AIフィルタ切替・テーマ切替・設定起動を集約） -->
<BarTitle
  title={__APP_TITLE__}
  subtitle="Poto Or Tuck Off"
  version={__APP_VERSION__}
  icon="send"
  titleAlign="left"
  visibility="always"
  position="sticky"
  badges={titlebarBadges}
  actions={titlebarActions}
  showThemeToggle={true}
  themeMode={resolvedThemeMode}
  onToggleTheme={app.handleCycleTheme}
/>

<!-- アプリケーション全体レイアウト -->
<div
  class="app-shell poto-stack"
  inert={app.settingsOpen || app.confirmDialog !== null}
>
  <!-- 画面切替ナビゲーションおよび投稿先ターゲットバー -->
  <BarTarget
    chips={app.targetChips}
    activeView={app.activeView}
    privateLogCount={app.privateLogCount}
    onToggleChip={app.handleToggleChip}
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
    display: flex;
    flex-direction: column;
    gap: 1rem;
    inline-size: 100%;
    max-inline-size: 780px;
    min-width: 0;
    min-block-size: calc(100dvh - var(--ank-titlebar-height, 2.25rem));
    margin: 0 auto;
    padding-block-start: 0.85rem;
    padding-block-end: max(2rem, env(safe-area-inset-bottom));
    padding-inline-start: max(1rem, env(safe-area-inset-left));
    padding-inline-end: max(1rem, env(safe-area-inset-right));
    overflow-x: clip;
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
    font-size: 0.86rem;
    color: var(--on-surface-variant);
    border-radius: 0.85rem;
  }

  .notice-text {
    min-width: 0;
  }

  .notice-action {
    flex-shrink: 0;
  }

  .notice-banner.is-success {
    color: var(--on-surface);
    background: color-mix(
      in srgb,
      var(--primary-container) 32%,
      var(--surface-container-low)
    );
    border-color: var(--primary);
  }

  .notice-banner.is-warning {
    color: var(--poto-amber);
    background: color-mix(
      in srgb,
      var(--poto-amber) 12%,
      var(--surface-container-low)
    );
    border-color: var(--poto-amber);
  }
</style>
