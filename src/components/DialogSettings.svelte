<!-- PC 2 ペイン／モバイル画面遷移自動対応の環境設定ダイアログ（aquarim SettingsDialog 採用） -->
<script lang="ts">
  import {
    Badge,
    Button,
    Callout,
    Card,
    Progress,
    SegmentedButton,
    SettingsDialog,
    Switch,
  } from "aquarim/svelte";
  import type { SegmentedItem, SettingsCategoryItem } from "aquarim/svelte";
  import { onDestroy } from "svelte";
  import type { AppSettings, CachedNgWordList } from "../core/types.ts";
  import { SettingsState } from "../states/settingsState.svelte.ts";
  import DialogSettingsGuide from "./DialogSettingsGuide.svelte";
  import FieldAiFilterSettings from "./FieldAiFilterSettings.svelte";
  import FieldImageConvertSettings from "./FieldImageConvertSettings.svelte";
  import FieldNgWordSettings from "./FieldNgWordSettings.svelte";
  import FieldTargetSettings from "./FieldTargetSettings.svelte";

  interface SettingsModalProps {
    open?: boolean;
    activeCategoryId?: string;
    suspendEscape?: boolean;
    settings: AppSettings;
    storagePersisted: boolean;
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onNgWordCachesUpdated?: (caches: Record<string, CachedNgWordList>) => void;
    onOpenOnboarding: () => void;
    onRequestDiscardConfirm: (
      onDiscard: () => void,
      onKeepEditing: () => void,
    ) => void;
    onClose: () => void;
  }

  let {
    open = $bindable(false),
    activeCategoryId = $bindable("targets"),
    suspendEscape = false,
    settings,
    storagePersisted,
    onSave,
    onPersistSilently,
    onNgWordCachesUpdated,
    onOpenOnboarding,
    onRequestDiscardConfirm,
    onClose,
  }: SettingsModalProps = $props();

  let closingExplicitly = false;

  const settingsState = new SettingsState({
    onSave: (next) => onSave(next),
    onPersistSilently: (next) => onPersistSilently(next),
    onClose: () => {
      closingExplicitly = true;
      open = false;
      onClose();
    },
    onNgWordCachesUpdated: (caches) => onNgWordCachesUpdated?.(caches),
  });

  onDestroy(settingsState.destroy);

  let wasOpen = false;
  let reopenPreservingDraft = false;
  $effect(() => {
    if (open && !wasOpen) {
      closingExplicitly = false;
      if (reopenPreservingDraft) {
        reopenPreservingDraft = false;
      } else {
        settingsState.openFrom(settings);
      }
    }
    wasOpen = open;
  });

  const categories = $derived<readonly SettingsCategoryItem[]>([
    {
      id: "targets",
      label: "投稿先アカウント",
      icon: "send",
      badge: settingsState.draft.targets.filter((t) => t.enabled).length,
    },
    {
      id: "media",
      label: "画像変換・ファイル名",
      icon: "image",
    },
    {
      id: "ngwords",
      label: "NGワード辞書",
      icon: "verified_user",
    },
    {
      id: "ai",
      label: "AI文面フィルタ",
      icon: "auto_awesome",
      badge:
        settingsState.draft.enableAiFilter &&
        settingsState.draft.aiProvider !== "none"
          ? "ON"
          : undefined,
    },
    {
      id: "appearance",
      label: "外観・ストレージ",
      icon: "palette",
    },
    {
      id: "guide",
      label: "使い方・アプリ情報",
      icon: "info",
    },
  ]);

  const themeOptions: readonly SegmentedItem[] = [
    { value: "auto", label: "システム自動", icon: "brightness_auto" },
    { value: "dark", label: "ダーク", icon: "dark_mode" },
    { value: "light", label: "ライト", icon: "light_mode" },
  ];

  function handleThemeChange(val: string): void {
    if (val === "auto" || val === "dark" || val === "light") {
      settingsState.setThemePreference(val);
    }
  }

  function handleDialogClosed(): void {
    if (closingExplicitly) {
      closingExplicitly = false;
      return;
    }
    if (!settingsState.isDirty) {
      onClose();
      return;
    }
    onRequestDiscardConfirm(
      () => {
        closingExplicitly = true;
        open = false;
        onClose();
      },
      () => {
        reopenPreservingDraft = true;
        open = true;
      },
    );
  }
</script>

<SettingsDialog
  bind:open
  bind:activeCategoryId
  {categories}
  title="設定"
  dismissible={!suspendEscape}
  onClose={handleDialogClosed}
>
  {#snippet headerActions()}
    <div class="aq-cluster aq-gap-2">
      {#if settingsState.isDirty}
        <Badge value="未保存" tone="warning" />
      {/if}
      <Button
        variant="outlined"
        size="sm"
        icon="assistant_direction"
        onClick={onOpenOnboarding}
      >
        セットアップガイド
      </Button>
      <Button
        variant="filled"
        size="sm"
        icon="save"
        disabled={!settingsState.isDirty}
        onClick={settingsState.saveAndClose}
      >
        設定を保存
      </Button>
    </div>
  {/snippet}

  {#snippet panel(category)}
    <div class="aq-stack aq-gap-4">
      {#if category.id === "targets"}
        <FieldTargetSettings {settingsState} />
      {:else if category.id === "media"}
        <div class="aq-stack aq-gap-2">
          <h3 class="panel-heading">画像変換・送信ファイル名オプション</h3>
          <p class="aq-muted panel-lead">
            ブラウザ内の WASM + Web Worker による WebP / AVIF 変換と、Exif
            ローカル撮影日時を用いた送信ファイル名フォーマットを設定できます。
          </p>
        </div>
        <FieldImageConvertSettings
          bind:imageConvert={settingsState.draft.imageConvert}
          idPrefix="settings-media"
          onSelectFormat={settingsState.selectImageConvertFormat}
          onSelectQualityMode={settingsState.selectImageQualityMode}
          onSelectFileNameMode={settingsState.selectImageFileNameMode}
        />
      {:else if category.id === "ngwords"}
        <div class="aq-stack aq-gap-2">
          <h3 class="panel-heading">ローカル NG ワード辞書</h3>
          <p class="aq-muted panel-lead">
            送信前に端末内で同期・オフライン照合します（NFKC＋大小文字正規化）。
          </p>
        </div>
        <FieldNgWordSettings
          bind:ngWords={settingsState.draft.ngWords}
          ngConfig={settingsState.ngConfig}
          idPrefix="settings-ng"
        />
      {:else if category.id === "ai"}
        <div class="aq-stack aq-gap-2">
          <h3 class="panel-heading">AI 文面フィルタ（実験的機能・既定 OFF）</h3>
          <p class="aq-muted panel-lead">
            既定では無効です。利用したい場合のみプロバイダを選択して有効化してください（APIキー等は端末内の
            LocalStorage にのみ保存されます）。
          </p>
        </div>
        {#if settingsState.draft.aiProvider !== "none"}
          <Switch
            bind:checked={settingsState.draft.enableAiFilter}
            label="送信前 AI 文面フィルタを有効にする"
            description="OFF にするとプロバイダ設定を残したまま AI 判定をスキップできます"
          />
        {/if}
        <FieldAiFilterSettings
          bind:draft={settingsState.draft}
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
      {:else if category.id === "appearance"}
        <div class="aq-stack aq-gap-4">
          <h3 class="panel-heading">外観・ストレージ</h3>

          <Card title="テーマ・アニメーション" headingLevel={4}>
            <div class="aq-stack aq-gap-4">
              <SegmentedButton
                value={settingsState.draft.themePreference}
                options={themeOptions}
                label="外観カラーモード"
                onChange={handleThemeChange}
              />

              <Switch
                bind:checked={settingsState.draft.reduceMotion}
                label="画面遷移アニメーションを抑える"
                description="OS の「視差効果を減らす（prefers-reduced-motion）」が有効な場合は自動的にアニメーションが無効になります"
              />
            </div>
          </Card>

          <Card title="ブラウザストレージ診断" headingLevel={4}>
            {#snippet headerActions()}
              <Button
                variant="outlined"
                size="sm"
                icon="refresh"
                loading={settingsState.storageEstimateLoading}
                onClick={() => void settingsState.refreshStorageEstimate()}
              >
                再計測
              </Button>
            {/snippet}

            <div class="aq-stack aq-gap-3">
              <div class="aq-cluster storage-persist-row">
                <span class="aq-muted">
                  永続ストレージ保護 (<code>navigator.storage.persist()</code>)
                </span>
                <Badge
                  value={storagePersisted
                    ? "保護済み (Persisted)"
                    : "未保護（ブラウザ判断）"}
                  tone={storagePersisted ? "success" : "neutral"}
                />
              </div>

              {#if settingsState.storageEstimate.supported}
                <div class="aq-stack aq-gap-2">
                  <div class="aq-cluster">
                    <strong class="aq-mono">
                      {settingsState.storageUsageSummary}
                    </strong>
                    {#if settingsState.storageUsagePercent !== null}
                      <span class="aq-mono aq-muted">
                        ({settingsState.storageUsagePercent.toFixed(1)}%)
                      </span>
                    {/if}
                  </div>
                  {#if settingsState.storageUsagePercent !== null}
                    <Progress
                      value={settingsState.storageUsagePercent}
                      max={100}
                      ariaLabel="ストレージ使用率"
                    />
                  {/if}
                  {#if settingsState.storageBreakdownSummary}
                    <span class="aq-mono aq-muted breakdown-text">
                      {settingsState.storageBreakdownSummary}
                    </span>
                  {/if}
                </div>
              {:else}
                <p class="aq-muted panel-lead">
                  このブラウザ環境ではストレージ使用量 API（<code
                    >navigator.storage.estimate()</code
                  >）を利用できません。
                </p>
              {/if}

              {#if settingsState.storageClearConfirming}
                <Callout
                  tone="warning"
                  title="再取得可能なキャッシュを削除しますか？"
                >
                  NGワード辞書キャッシュ・モデルキャッシュ等を削除します（PWA起動キャッシュ・下書き・非公開ログ・設定は保持されます）。
                  {#snippet actions()}
                    <div class="aq-cluster aq-gap-2">
                      <Button
                        variant="outlined"
                        size="sm"
                        disabled={settingsState.storageClearing}
                        onClick={settingsState.cancelClearCaches}
                      >
                        キャンセル
                      </Button>
                      <Button
                        variant="filled"
                        tone="error"
                        size="sm"
                        icon="delete_sweep"
                        loading={settingsState.storageClearing}
                        onClick={() => void settingsState.confirmClearCaches()}
                      >
                        削除を実行
                      </Button>
                    </div>
                  {/snippet}
                </Callout>
              {:else}
                <div class="aq-cluster storage-persist-row">
                  <span class="aq-muted breakdown-text">
                    下書き・非公開ログは消さずに、再取得可能なキャッシュのみを空けられます。
                  </span>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon="cleaning_services"
                    disabled={settingsState.storageClearing}
                    onClick={settingsState.requestClearCaches}
                  >
                    キャッシュを削除
                  </Button>
                </div>
              {/if}

              {#if settingsState.storageStatusMessage}
                <Callout tone="success">
                  {settingsState.storageStatusMessage}
                </Callout>
              {/if}
            </div>
          </Card>
        </div>
      {:else}
        <DialogSettingsGuide />
      {/if}

      {#if category.id !== "guide"}
        <div class="aq-cluster panel-save-bar">
          <span class="aq-muted breakdown-text">
            {settingsState.isDirty
              ? "未保存の変更があります。「設定を保存」で反映されます。"
              : "設定は端末内の LocalStorage に保存されます。"}
          </span>
          <Button
            variant="filled"
            icon="save"
            disabled={!settingsState.isDirty}
            onClick={settingsState.saveAndClose}
          >
            設定を保存
          </Button>
        </div>
      {/if}
    </div>
  {/snippet}
</SettingsDialog>

<style>
  .panel-heading {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
  }

  .panel-lead {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.55;
  }

  .storage-persist-row {
    justify-content: space-between;
    align-items: center;
  }

  .breakdown-text {
    font-size: 0.8rem;
  }

  .panel-save-bar {
    justify-content: space-between;
    align-items: center;
    padding-block-start: var(--aq-space-3);
    border-block-start: 1px solid var(--outline-variant);
  }
</style>
