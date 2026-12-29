<!-- アプリ全体の各種設定モーダル（AIフィルタ・NGワード・画像変換・投稿先・外観・ストレージ） -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import type { AppSettings, CachedNgWordList } from "../core/types.ts";
  import { activateModalFocus } from "../core/uiDialogFocus.ts";
  import { SettingsState } from "../states/settingsState.svelte.ts";
  import AppGuideSection from "./DialogSettingsGuide.svelte";
  import AiFilterSettingsSection from "./FieldAiFilterSettings.svelte";
  import ImageConvertSettingsSection from "./FieldImageConvertSettings.svelte";
  import NgWordSettingsSection from "./FieldNgWordSettings.svelte";
  import TargetSettingsSection from "./FieldTargetSettings.svelte";

  interface SettingsModalProps {
    open: boolean;
    suspendEscape?: boolean;
    settings: AppSettings;
    storagePersisted: boolean;
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
    onOpenOnboarding: () => void;
    onRequestClose: (isDirty: boolean) => void;
    onClose: () => void;
  }

  let {
    open,
    suspendEscape = false,
    settings,
    storagePersisted,
    onSave,
    onPersistSilently,
    onNgWordCachesUpdated,
    onOpenOnboarding,
    onRequestClose,
    onClose,
  }: SettingsModalProps = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let activeTab = $state<"settings" | "guide">("settings");

  const settingsState = new SettingsState({
    onSave: (next) => onSave(next),
    onPersistSilently: (next) => onPersistSilently(next),
    onClose: () => onClose(),
    onNgWordCachesUpdated: (caches) => onNgWordCachesUpdated?.(caches),
  });

  onDestroy(settingsState.destroy);

  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      activeTab = "settings";
      settingsState.openFrom(settings);
    }
    wasOpen = open;
  });

  $effect(() => {
    if (!open || !dialogEl) {
      return;
    }
    return activateModalFocus(dialogEl);
  });

  function requestClose(): void {
    onRequestClose(settingsState.isDirty);
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (open && !suspendEscape && event.key === "Escape") {
      event.preventDefault();
      requestClose();
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="overlay blur" class:active={open} onclick={requestClose}></div>

<dialog
  bind:this={dialogEl}
  tabindex={-1}
  class="settings-dialog"
  class:active={open}
  inert={!open || suspendEscape}
  aria-hidden={!open}
  aria-modal="true"
  aria-labelledby="poto-settings-title"
>
  <div class="modal-header poto-stack">
    <div class="row wrap modal-header-top">
      <h5 id="poto-settings-title" class="max">設定</h5>
      <button type="button" class="border small" onclick={onOpenOnboarding}>
        <i aria-hidden="true">assistant_direction</i>
        <span>セットアップガイド</span>
      </button>
      <button
        type="button"
        class="circle transparent small"
        aria-label="設定を閉じる"
        onclick={requestClose}
      >
        <i aria-hidden="true">close</i>
      </button>
    </div>
    <div
      class="group connected modal-tab-nav"
      role="tablist"
      aria-label="設定モーダル表示切替"
    >
      <button
        type="button"
        role="tab"
        class="small"
        class:active={activeTab === "settings"}
        aria-selected={activeTab === "settings"}
        onclick={() => (activeTab = "settings")}
      >
        <i aria-hidden="true">tune</i>
        <span>各種設定</span>
      </button>
      <button
        type="button"
        role="tab"
        class="small"
        class:active={activeTab === "guide"}
        aria-selected={activeTab === "guide"}
        onclick={() => (activeTab = "guide")}
      >
        <i aria-hidden="true">menu_book</i>
        <span>使い方 / ガイド</span>
      </button>
    </div>
    {#if activeTab === "settings"}
      <p class="modal-subtitle">
        APIキー・投稿先設定は端末内の LocalStorage に保存されます。
      </p>
    {/if}
  </div>

  {#if activeTab === "guide"}
    <div class="modal-guide-body poto-stack" role="tabpanel">
      <AppGuideSection />
    </div>
  {/if}

  <form
    id="poto-settings-form"
    class="modal-form poto-stack"
    hidden={activeTab !== "settings"}
    onsubmit={settingsState.handleSubmit}
  >
    <section class="settings-section poto-stack">
      <div class="row wrap section-heading">
        <h6 class="max">AI文面フィルタ</h6>
        {#if settingsState.draft.aiProvider !== "none"}
          <label class="switch poto-switch">
            <input
              type="checkbox"
              bind:checked={settingsState.draft.enableAiFilter}
            />
            <span>送信前フィルタを有効にする</span>
          </label>
        {/if}
      </div>

      <AiFilterSettingsSection
        draft={settingsState.draft}
        aiConfig={settingsState.aiConfig}
        showGeminiKey={settingsState.showGeminiKey}
        geminiCheck={settingsState.geminiCheck}
        idPrefix="settings-ai"
        onSelectProvider={settingsState.selectAiProvider}
        onSelectStrictness={settingsState.setAiStrictness}
        onSelectThinkingLevel={settingsState.setAiThinkingLevel}
        onToggleGeminiKeyVisibility={settingsState.toggleGeminiKeyVisibility}
        onVerifyGeminiKey={() => void settingsState.verifyGeminiApiKey()}
      />
    </section>

    <section class="settings-section poto-stack">
      <div class="row wrap section-heading">
        <div class="max heading-text poto-stack">
          <h6>前段ローカル NG ワード辞書</h6>
          <p class="field-hint">
            AI
            判定より前に端末内で同期・オフライン照合します（NFKC＋大小文字正規化）。
          </p>
        </div>
      </div>

      <NgWordSettingsSection
        ngWords={settingsState.draft.ngWords}
        ngConfig={settingsState.ngConfig}
        idPrefix="settings-ng"
      />
    </section>

    <section class="settings-section poto-stack">
      <div class="row wrap section-heading">
        <div class="max heading-text poto-stack">
          <h6>画像変換オプション</h6>
          <p class="field-hint">
            ブラウザ内の WASM + Web Worker で送信前に WebP / AVIF
            へ変換できます。
          </p>
        </div>
      </div>

      <ImageConvertSettingsSection
        imageConvert={settingsState.draft.imageConvert}
        idPrefix="settings-media"
        onSelectFormat={settingsState.selectImageConvertFormat}
        onSelectQualityMode={settingsState.selectImageQualityMode}
      />
    </section>

    <TargetSettingsSection {settingsState} />

    <section class="settings-section poto-stack">
      <div class="field-block poto-stack">
        <span class="mini-label">外観テーマ</span>
        <nav class="group connected mode-nav" aria-label="外観テーマ選択">
          <button
            type="button"
            class="small"
            class:active={settingsState.draft.themePreference === "auto"}
            aria-pressed={settingsState.draft.themePreference === "auto"}
            onclick={() => settingsState.setThemePreference("auto")}
          >
            システム自動
          </button>
          <button
            type="button"
            class="small"
            class:active={settingsState.draft.themePreference === "dark"}
            aria-pressed={settingsState.draft.themePreference === "dark"}
            onclick={() => settingsState.setThemePreference("dark")}
          >
            ダーク
          </button>
          <button
            type="button"
            class="small"
            class:active={settingsState.draft.themePreference === "light"}
            aria-pressed={settingsState.draft.themePreference === "light"}
            onclick={() => settingsState.setThemePreference("light")}
          >
            ライト
          </button>
        </nav>
      </div>

      <div class="field-block poto-stack">
        <label class="switch poto-switch">
          <input
            type="checkbox"
            bind:checked={settingsState.draft.reduceMotion}
          />
          <span>ウィザード等の画面遷移アニメーションを抑える</span>
        </label>
        <p class="field-hint">
          OS
          の「視差効果を減らす（prefers-reduced-motion）」が有効な場合は自動的にアニメーションが無効になります。
        </p>
      </div>

      <div class="storage-card poto-stack">
        <div class="row wrap storage-banner">
          <span class="max">
            永続ストレージ保護 (<code>navigator.storage.persist()</code>)
          </span>
          <strong class:is-persisted={storagePersisted}>
            {storagePersisted
              ? "保護済み (Persisted)"
              : "未保護（ブラウザ判断）"}
          </strong>
        </div>

        <div class="storage-usage-box poto-stack">
          <div class="row wrap tiny-space storage-usage-head">
            <span class="mini-label max">
              キャッシュ／IndexedDB ストレージ使用量
            </span>
            <button
              type="button"
              class="border small"
              disabled={settingsState.storageEstimateLoading}
              onclick={() => void settingsState.refreshStorageEstimate()}
            >
              <i aria-hidden="true">refresh</i>
              <span>
                {settingsState.storageEstimateLoading ? "計測中…" : "再計測"}
              </span>
            </button>
          </div>

          {#if settingsState.storageEstimate.supported}
            <div class="row wrap tiny-space storage-metrics">
              <strong class="mono-val max">
                {settingsState.storageUsageSummary}
              </strong>
              {#if settingsState.storageUsagePercent !== null}
                <span class="mono-meta">
                  ({settingsState.storageUsagePercent.toFixed(1)}%)
                </span>
              {/if}
            </div>
            {#if settingsState.storageUsagePercent !== null}
              <progress value={settingsState.storageUsagePercent} max={100}
              ></progress>
            {/if}
            {#if settingsState.storageBreakdownSummary}
              <span class="mono-meta">
                {settingsState.storageBreakdownSummary}
              </span>
            {/if}
          {:else}
            <p class="field-hint">
              このブラウザ環境ではストレージ使用量 API（<code
                >navigator.storage.estimate()</code
              >）を利用できません。
            </p>
          {/if}

          <div class="row wrap tiny-space storage-actions">
            {#if settingsState.storageClearConfirming}
              <span class="field-hint max">
                再取得可能なキャッシュ（NGワード辞書・モデルキャッシュ等）を削除しますか？（PWA起動キャッシュ・下書き・非公開ログ・設定は保持されます）
              </span>
              <button
                type="button"
                class="border small"
                disabled={settingsState.storageClearing}
                onclick={settingsState.cancelClearCaches}
              >
                キャンセル
              </button>
              <button
                type="button"
                class="small danger-btn"
                disabled={settingsState.storageClearing}
                onclick={() => void settingsState.confirmClearCaches()}
              >
                <i aria-hidden="true">delete_sweep</i>
                <span>
                  {settingsState.storageClearing ? "削除中…" : "削除を実行"}
                </span>
              </button>
            {:else}
              <span class="field-hint max">
                PWA起動キャッシュ・下書き・非公開ログは消さずに、再取得可能なキャッシュのみを空けられます。
              </span>
              <button
                type="button"
                class="border small"
                disabled={settingsState.storageClearing}
                onclick={settingsState.requestClearCaches}
              >
                <i aria-hidden="true">cleaning_services</i>
                <span>キャッシュを削除</span>
              </button>
            {/if}
          </div>

          {#if settingsState.storageStatusMessage}
            <p class="field-hint is-ok">{settingsState.storageStatusMessage}</p>
          {/if}
        </div>
      </div>
    </section>
  </form>

  <div class="row tiny-space modal-footer">
    {#if settingsState.isDirty}
      <span class="dirty-indicator">未保存の変更あり</span>
    {/if}
    <span class="max"></span>
    <button type="button" class="transparent" onclick={requestClose}>
      {activeTab === "guide" ? "閉じる" : "キャンセル"}
    </button>
    {#if activeTab === "guide"}
      <button
        type="button"
        class="border"
        onclick={() => (activeTab = "settings")}
      >
        <i aria-hidden="true">tune</i>
        <span>設定へ戻る</span>
      </button>
    {:else}
      <button type="submit" form="poto-settings-form">
        <i aria-hidden="true">save</i>
        <span>設定を保存</span>
      </button>
    {/if}
  </div>
</dialog>

<style>
  .settings-dialog {
    inset: 50% auto auto 50%;
    display: flex;
    flex-direction: column;
    inline-size: min(720px, calc(100vw - 1.25rem));
    max-block-size: min(
      calc(
        100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      ),
      860px
    );
    padding: 0;
    overflow: hidden;
    transform: translate(-50%, calc(-50% - 1.5rem));
  }

  .settings-dialog.active {
    transform: translate(-50%, -50%);
  }

  .modal-header {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.95rem 1.15rem;
    background: var(--surface-container-high);
    border-bottom: 1px solid var(--outline-variant);
    border-radius: 0;
  }

  .modal-header-top {
    align-items: center;
    gap: 0.5rem;
  }

  .modal-header-top h5 {
    min-width: 0;
    font-size: 1.12rem;
    font-weight: 700;
  }

  .modal-tab-nav {
    display: flex;
    flex-wrap: wrap;
    max-inline-size: 100%;
  }

  .modal-subtitle {
    font-size: 0.78rem;
    line-height: 1.45;
    color: var(--on-surface-variant);
  }

  .modal-guide-body,
  .modal-form {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1.15rem;
    min-height: 0;
    padding: 1.1rem 1.15rem;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .modal-form[hidden] {
    display: none;
  }

  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    min-width: 0;
  }

  .section-heading {
    align-items: flex-start;
    gap: 0.5rem;
  }

  .heading-text {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .section-heading h6 {
    font-size: 0.95rem;
    font-weight: 700;
  }

  .field-block {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    min-width: 0;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .field-hint {
    max-inline-size: 100%;
    min-width: 0;
    font-size: 0.76rem;
    line-height: 1.5;
    white-space: normal;
    word-break: break-word;
    color: var(--on-surface-variant);
  }

  .field-hint.is-ok {
    color: var(--primary);
  }

  .storage-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.8rem 0.9rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: 0.75rem;
  }

  .storage-banner {
    font-size: 0.82rem;
    color: var(--on-surface-variant);
  }

  .storage-banner strong.is-persisted {
    color: var(--primary);
  }

  .storage-usage-box {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--outline-variant);
    border-radius: 0;
  }

  .storage-usage-head,
  .storage-metrics,
  .storage-actions {
    align-items: center;
  }

  .storage-usage-box progress {
    inline-size: 100%;
  }

  .mono-val {
    font-family: var(--font-mono);
    font-size: 0.84rem;
    color: var(--on-surface);
  }

  .mono-meta {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .danger-btn {
    color: var(--on-error);
    background: var(--error);
  }

  .modal-footer {
    flex-shrink: 0;
    align-items: center;
    padding: 0.75rem 1.15rem;
    background: var(--surface-container-high);
    border-top: 1px solid var(--outline-variant);
    border-radius: 0;
  }

  .dirty-indicator {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--poto-amber);
  }

  @media (max-width: 600px) {
    .modal-header {
      padding: 0.8rem 0.9rem;
    }

    .modal-form,
    .modal-guide-body {
      padding: 0.9rem;
    }

    .modal-footer {
      padding: 0.65rem 0.9rem;
    }
  }
</style>
