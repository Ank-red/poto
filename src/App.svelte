<script lang="ts">
  import { isEditableTarget, isImeComposing } from "aquarim";
  import { BarTitle, TectPane, TectShell, ToastRegion } from "aquarim/svelte";
  import type { TitlebarAction, TitlebarBadge } from "aquarim/svelte";
  import { onDestroy, onMount } from "svelte";
  import BarTarget from "./components/BarTarget.svelte";
  import DialogConfirm from "./components/DialogConfirm.svelte";
  import DialogSettings from "./components/DialogSettings.svelte";
  import { preferenceToThemeMode } from "./core/themeService.ts";
  import { AppState } from "./states/appState.svelte.ts";
  import Compose from "./views/Compose.svelte";
  import Onboarding from "./views/Onboarding.svelte";
  import PrivateLogs from "./views/PrivateLogs.svelte";

  const app = new AppState();

  const resolvedThemeMode = $derived(
    preferenceToThemeMode(app.settings.themePreference),
  );

  // AI プロバイダを明示選択している利用者のみタイトルバーにワンクリック切替バッジを表示する（既定 OFF 時は非表示）
  const titlebarBadges = $derived<readonly TitlebarBadge[]>(
    app.settings.aiProvider === "none"
      ? []
      : [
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
        ],
  );

  const titlebarActions = $derived<readonly TitlebarAction[]>([
    {
      id: "open-settings",
      icon: "settings",
      label: "設定",
      variant: "chip",
      title: "設定を開く (Ctrl+,)",
      ariaLabel: "設定を開く",
      active: app.settingsOpen,
      onClick: () => app.openSettings(),
    },
  ]);

  function handleGlobalKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || isImeComposing(event)) {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key === ",") {
      if (app.confirmDialog !== null) return;
      event.preventDefault();
      if (app.settingsOpen) {
        app.closeSettings();
      } else {
        app.openSettings();
      }
      return;
    }

    if (
      event.key === "/" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !app.settingsOpen &&
      app.confirmDialog === null &&
      !isEditableTarget(event.target)
    ) {
      if (app.activeView === "private_logs") {
        const searchInput = document.querySelector<HTMLInputElement>(
          'input[type="search"]',
        );
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
      }
    }
  }

  onMount(() => {
    void app.initialize();
  });

  onDestroy(app.destroy);
</script>

<svelte:window onkeydown={handleGlobalKeyDown} />

<TectShell skipToId="poto-main">
  {#snippet titlebar()}
    <BarTitle
      title={__APP_TITLE__}
      subtitle="Poto Or Tuck Off"
      version={__APP_VERSION__}
      icon="send"
      titleAlign="left"
      visibility="always"
      position="flow"
      badges={titlebarBadges}
      actions={titlebarActions}
      showThemeToggle={true}
      themeMode={resolvedThemeMode}
      onToggleTheme={app.handleCycleTheme}
    />
  {/snippet}

  <TectPane id="poto-main" as="main" maxWidth="standard">
    <div class="poto-workspace aq-stack aq-gap-4">
      {#if app.activeView !== "onboarding"}
        <BarTarget
          chips={app.targetChips}
          activeView={app.activeView}
          privateLogCount={app.privateLogCount}
          onToggleChip={app.handleToggleChip}
          onChangeView={app.handleChangeView}
          onOpenSettings={() => app.openSettings("targets")}
        />
      {/if}

      {#if app.activeView === "onboarding"}
        {#key app.onboardingKey}
          <Onboarding {app} initialStep={app.onboardingInitialStep} />
        {/key}
      {:else if app.activeView === "compose"}
        <Compose {app} />
      {:else}
        <PrivateLogs {app} />
      {/if}
    </div>
  </TectPane>
</TectShell>

<DialogSettings
  bind:open={app.settingsOpen}
  bind:activeCategoryId={app.settingsCategoryId}
  suspendEscape={app.confirmDialog !== null}
  settings={app.settings}
  storagePersisted={app.storagePersisted}
  onSave={app.handleSaveSettings}
  onPersistSilently={app.handlePersistSettingsSilently}
  onNgWordCachesUpdated={app.handleNgWordCachesUpdated}
  onOpenOnboarding={() => app.openOnboarding("ngwords")}
  onRequestDiscardConfirm={(onDiscard, onKeepEditing) => {
    app.confirmDialog = {
      title: "未保存の設定変更を破棄しますか？",
      message:
        "設定ダイアログ内に保存されていない変更があります。このまま閉じると編集内容は失われます。",
      details: [],
      confirmLabel: "変更を破棄して閉じる",
      tone: "warning",
      onConfirm: () => {
        app.confirmDialog = null;
        onDiscard();
      },
    };
    onKeepEditing();
  }}
  onClose={app.closeSettings}
/>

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

<ToastRegion store={app.toasts} />

<style>
  .poto-workspace {
    inline-size: 100%;
    min-inline-size: 0;
    max-inline-size: 48rem;
    margin-inline: auto;
    padding-block: var(--aq-space-3)
      max(var(--aq-space-8), env(safe-area-inset-bottom, 0px));
    padding-inline: max(var(--aq-space-3), env(safe-area-inset-left, 0px))
      max(var(--aq-space-3), env(safe-area-inset-right, 0px));
  }
</style>
