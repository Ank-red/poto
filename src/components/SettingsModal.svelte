<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    AppSettings,
    CachedNgWordList,
    XOAuthSessionStatus,
  } from "../core/types";
  import { activateModalFocus } from "../core/ui/modalFocus";
  import { SettingsState } from "../states/settingsState.svelte.ts";
  import AiFilterSettingsSection from "./settings/AiFilterSettingsSection.svelte";
  import AppGuideSection from "./settings/AppGuideSection.svelte";
  import ImageConvertSettingsSection from "./settings/ImageConvertSettingsSection.svelte";
  import NgWordSettingsSection from "./settings/NgWordSettingsSection.svelte";

  interface SettingsModalProps {
    open: boolean;
    suspendEscape?: boolean;
    settings: AppSettings;
    storagePersisted: boolean;
    xOAuthSession: XOAuthSessionStatus;
    onSave: (nextSettings: AppSettings) => void;
    onPersistSilently: (nextSettings: AppSettings) => void;
    onRefreshXOAuth: () => Promise<XOAuthSessionStatus>;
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
    xOAuthSession,
    onSave,
    onPersistSilently,
    onRefreshXOAuth,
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
    onRefreshXOAuth: () => onRefreshXOAuth(),
    onNgWordCachesUpdated: (caches) => onNgWordCachesUpdated?.(caches),
  });

  onDestroy(settingsState.destroy);

  // open が false -> true に変わった瞬間だけドラフトを初期化する（非同期セッション更新による編集消失を防止）
  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      activeTab = "settings";
      settingsState.openFrom(settings, xOAuthSession);
    }
    wasOpen = open;
  });

  // モーダル開放中の X OAuth セッション更新はドラフトを壊さずセッション情報のみ同期する
  $effect(() => {
    if (open) {
      settingsState.syncXOAuthSession(xOAuthSession);
    }
  });

  // モーダル開放時のフォーカス移動・Tab トラップ・閉時フォーカス復帰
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

<!-- BeerCSS 標準オーバーレイ＋設定モーダル -->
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
  <!-- 固定モーダルヘッダー -->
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
        APIキー・投稿先設定は端末内の LocalStorage に保存されます（X OAuth
        のみ暗号化 HttpOnly Cookie）。
      </p>
    {/if}
  </div>

  <!-- 内蔵 README ガイドタブ -->
  {#if activeTab === "guide"}
    <div class="modal-guide-body poto-stack" role="tabpanel">
      <AppGuideSection />
    </div>
  {/if}

  <!-- スクロール可能な設定入力フォーム -->
  <form
    id="poto-settings-form"
    class="modal-form poto-stack"
    hidden={activeTab !== "settings"}
    onsubmit={settingsState.handleSubmit}
  >
    <!-- AI文面フィルタ設定（プロバイダ抽象化・選択UI） -->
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

    <!-- 前段ローカル共有 NG ワード辞書 -->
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

    <!-- 送信前の画像変換オプション（WASM + Web Worker） -->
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

    <!-- 投稿先ターゲット管理（並べ替え・グループ化対応） -->
    <section class="settings-section poto-stack">
      <div class="row wrap section-heading">
        <div class="max heading-text poto-stack">
          <h6>投稿先アカウント（PostTarget）</h6>
          <p class="field-hint">
            上下ボタンで表示・送信順を並べ替えできます。同じグループ名を設定したアカウントは投稿画面のターゲットバーで1つにまとまります。
          </p>
        </div>
        <div class="row wrap tiny-space">
          <button
            type="button"
            class="border small"
            onclick={settingsState.addMisskeyTarget}
          >
            <i aria-hidden="true">add</i>
            <span>Misskey追加</span>
          </button>
          <button
            type="button"
            class="border small"
            onclick={settingsState.addMastodonTarget}
          >
            <i aria-hidden="true">add</i>
            <span>Mastodon追加</span>
          </button>
          <button
            type="button"
            class="border small"
            onclick={settingsState.addXTarget}
          >
            <i aria-hidden="true">add</i>
            <span>X追加</span>
          </button>
        </div>
      </div>

      <datalist id="poto-group-suggestions">
        {#each settingsState.existingGroups as groupName (groupName)}
          <option value={groupName}></option>
        {/each}
      </datalist>

      {#if !settingsState.hasTargets}
        <p class="empty-note">
          投稿先がありません。上のボタンから追加してください。
        </p>
      {:else}
        <div class="target-cards poto-stack">
          {#each settingsState.draft.targets as target, index (target.id)}
            {@const status = settingsState.metaStatus[target.id]}
            <article class="border target-card poto-stack">
              <div class="row wrap tiny-space target-card-head">
                <span class="type-tag">
                  {target.type === "misskey"
                    ? "Misskey"
                    : target.type === "mastodon"
                      ? "Mastodon"
                      : "X"}
                </span>
                <label class="switch poto-switch">
                  <input type="checkbox" bind:checked={target.enabled} />
                  <span>有効</span>
                </label>
                {#if target.accountHandle}
                  <span class="handle-badge">@{target.accountHandle}</span>
                {/if}
                <span class="max"></span>

                <div class="row tiny-space card-order-actions">
                  <button
                    type="button"
                    class="border small order-btn"
                    aria-label={`${target.name || target.type} を上へ移動`}
                    title="上へ移動"
                    disabled={index === 0}
                    onclick={() => settingsState.moveTarget(target.id, -1)}
                  >
                    <i aria-hidden="true">arrow_upward</i>
                  </button>
                  <button
                    type="button"
                    class="border small order-btn"
                    aria-label={`${target.name || target.type} を下へ移動`}
                    title="下へ移動"
                    disabled={index === settingsState.draft.targets.length - 1}
                    onclick={() => settingsState.moveTarget(target.id, 1)}
                  >
                    <i aria-hidden="true">arrow_downward</i>
                  </button>
                  <button
                    type="button"
                    class="transparent small delete-btn"
                    onclick={() => settingsState.removeTarget(target.id)}
                  >
                    <i aria-hidden="true">delete</i>
                    <span>削除</span>
                  </button>
                </div>
              </div>

              <div class="identity-row">
                <div class="field label border">
                  <input
                    id={`name-${target.id}`}
                    class="active"
                    type="text"
                    bind:value={target.name}
                    placeholder={target.type === "misskey"
                      ? "Misskey.io"
                      : target.type === "mastodon"
                        ? "Mastodon"
                        : "X"}
                  />
                  <label class="active" for={`name-${target.id}`}>表示名</label>
                </div>

                <div class="field label border">
                  <input
                    id={`group-${target.id}`}
                    class="active"
                    type="text"
                    list="poto-group-suggestions"
                    bind:value={target.group}
                    placeholder="例: 活動用 / プライベート（空欄で単体）"
                  />
                  <label class="active" for={`group-${target.id}`}>
                    グループ名（任意）
                  </label>
                </div>
              </div>

              {#if settingsState.existingGroups.length > 0}
                <div class="row wrap tiny-space group-quick-row">
                  <span class="group-quick-label">既存グループ:</span>
                  {#each settingsState.existingGroups as groupName (groupName)}
                    <button
                      type="button"
                      class="group-quick-chip"
                      class:is-selected={target.group?.trim() === groupName}
                      aria-pressed={target.group?.trim() === groupName}
                      onclick={() =>
                        settingsState.setTargetGroup(target.id, groupName)}
                    >
                      {groupName}
                    </button>
                  {/each}
                  {#if target.group?.trim()}
                    <button
                      type="button"
                      class="group-quick-chip is-clear"
                      onclick={() =>
                        settingsState.setTargetGroup(target.id, "")}
                    >
                      グループ解除
                    </button>
                  {/if}
                </div>
              {/if}

              {#if target.type === "misskey"}
                <!-- Misskey 固有設定（MiAuth + 接続確認 + 手動トークン + 公開範囲） -->
                <div class="field-block poto-stack">
                  <div class="row wrap tiny-space endpoint-row">
                    <div class="field label border input-grow">
                      <input
                        id={`endpoint-${target.id}`}
                        class="active"
                        type="url"
                        bind:value={target.endpoint}
                        placeholder="https://misskey.io"
                      />
                      <label class="active" for={`endpoint-${target.id}`}>
                        Misskey インスタンスURL
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      disabled={status?.loading}
                      onclick={() =>
                        void settingsState.verifyMisskeyTarget(target)}
                    >
                      <i aria-hidden="true">refresh</i>
                      <span>
                        {status?.loading ? "確認中…" : "接続確認 / 上限取得"}
                      </span>
                    </button>
                  </div>

                  <div class="row wrap tiny-space auth-row">
                    <button
                      type="button"
                      class="small"
                      onclick={() => settingsState.startMisskeyMiAuth(target)}
                    >
                      <i aria-hidden="true">login</i>
                      <span>MiAuth でワンクリック連携</span>
                    </button>
                    <span class="field-hint">
                      おすすめ: Misskey
                      画面で「許可」を押すだけで必要権限付きトークンを自動取得します。
                    </span>
                  </div>

                  {#if status?.message}
                    <p
                      class="field-hint"
                      class:is-error={status.isError}
                      class:is-ok={!status.isError}
                    >
                      {status.message}
                    </p>
                  {/if}
                </div>

                <div class="field-block poto-stack">
                  <div class="row wrap tiny-space secret-row">
                    <div class="field label border input-grow">
                      <input
                        id={`token-${target.id}`}
                        class="active"
                        type={settingsState.visibleTokens[target.id]
                          ? "text"
                          : "password"}
                        autocomplete="off"
                        bind:value={target.token}
                        placeholder="MiAuth連携で自動入力（手動発行トークンも可）"
                      />
                      <label class="active" for={`token-${target.id}`}>
                        Misskey APIトークン
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      onclick={() =>
                        settingsState.toggleTokenVisibility(target.id)}
                    >
                      <i aria-hidden="true">
                        {settingsState.visibleTokens[target.id]
                          ? "visibility_off"
                          : "visibility"}
                      </i>
                      <span>
                        {settingsState.visibleTokens[target.id]
                          ? "隠す"
                          : "表示"}
                      </span>
                    </button>
                  </div>
                  <p class="field-hint">
                    手動発行時の必須権限: <strong>ドライブを操作する</strong>
                    (<code>write:drive</code>)・<strong
                      >ノートを作成・削除する</strong
                    >
                    (<code>write:notes</code>)。ユーザー名表示には任意で
                    <strong>アカウントの情報を見る</strong>
                    (<code>read:account</code>)。
                  </p>
                </div>

                <div class="field-block poto-stack">
                  <span class="mini-label">ノート公開範囲</span>
                  <div class="row wrap tiny-space visibility-row">
                    <nav
                      class="group connected mode-nav"
                      aria-label="Misskey公開範囲"
                    >
                      <button
                        type="button"
                        class="small"
                        class:active={(target.misskeyVisibility ?? "public") ===
                          "public"}
                        aria-pressed={(target.misskeyVisibility ?? "public") ===
                          "public"}
                        onclick={() =>
                          settingsState.setMisskeyVisibility(
                            target.id,
                            "public",
                          )}
                      >
                        パブリック
                      </button>
                      <button
                        type="button"
                        class="small"
                        class:active={target.misskeyVisibility === "home"}
                        aria-pressed={target.misskeyVisibility === "home"}
                        onclick={() =>
                          settingsState.setMisskeyVisibility(target.id, "home")}
                      >
                        ホーム
                      </button>
                      <button
                        type="button"
                        class="small"
                        class:active={target.misskeyVisibility === "followers"}
                        aria-pressed={target.misskeyVisibility === "followers"}
                        onclick={() =>
                          settingsState.setMisskeyVisibility(
                            target.id,
                            "followers",
                          )}
                      >
                        フォロワー
                      </button>
                    </nav>

                    <label class="switch poto-switch">
                      <input
                        type="checkbox"
                        bind:checked={target.misskeyLocalOnly}
                      />
                      <span>連合なし（ローカルのみ）</span>
                    </label>
                  </div>
                </div>
              {:else if target.type === "mastodon"}
                <!-- Mastodon 固有設定（OAuth 2.0 PKCE + 接続確認 + 手動トークン + 公開範囲） -->
                <div class="field-block poto-stack">
                  <div class="row wrap tiny-space endpoint-row">
                    <div class="field label border input-grow">
                      <input
                        id={`endpoint-${target.id}`}
                        class="active"
                        type="url"
                        bind:value={target.endpoint}
                        placeholder="https://mastodon.social"
                      />
                      <label class="active" for={`endpoint-${target.id}`}>
                        Mastodon インスタンスURL
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      disabled={status?.loading}
                      onclick={() =>
                        void settingsState.verifyMastodonTarget(target)}
                    >
                      <i aria-hidden="true">refresh</i>
                      <span>
                        {status?.loading ? "確認中…" : "接続確認 / 上限取得"}
                      </span>
                    </button>
                  </div>

                  <div class="row wrap tiny-space auth-row">
                    <button
                      type="button"
                      class="small"
                      disabled={settingsState.mastodonOAuthLoading[target.id]}
                      onclick={() =>
                        void settingsState.startMastodonOAuth(target)}
                    >
                      <i aria-hidden="true">login</i>
                      <span>
                        {settingsState.mastodonOAuthLoading[target.id]
                          ? "OAuth 準備中…"
                          : "OAuth 2.0 でログインして連携"}
                      </span>
                    </button>
                    <span class="field-hint">
                      おすすめ:
                      動的アプリ登録（PKCE）でブラウザ完結・安全にアクセストークンを取得します。
                    </span>
                  </div>

                  {#if status?.message}
                    <p
                      class="field-hint"
                      class:is-error={status.isError}
                      class:is-ok={!status.isError}
                    >
                      {status.message}
                    </p>
                  {/if}
                </div>

                <div class="field-block poto-stack">
                  <div class="row wrap tiny-space secret-row">
                    <div class="field label border input-grow">
                      <input
                        id={`token-${target.id}`}
                        class="active"
                        type={settingsState.visibleTokens[target.id]
                          ? "text"
                          : "password"}
                        autocomplete="off"
                        bind:value={target.token}
                        placeholder="OAuth連携で自動入力（手動アクセストークンも可）"
                      />
                      <label class="active" for={`token-${target.id}`}>
                        Mastodon アクセストークン
                      </label>
                    </div>
                    <button
                      type="button"
                      class="border small"
                      onclick={() =>
                        settingsState.toggleTokenVisibility(target.id)}
                    >
                      <i aria-hidden="true">
                        {settingsState.visibleTokens[target.id]
                          ? "visibility_off"
                          : "visibility"}
                      </i>
                      <span>
                        {settingsState.visibleTokens[target.id]
                          ? "隠す"
                          : "表示"}
                      </span>
                    </button>
                  </div>
                  <p class="field-hint">
                    手動発行時の必須スコープ: <code>write:statuses</code>・
                    <code>write:media</code>（ユーザー名確認に任意で
                    <code>read:accounts</code>）。
                  </p>
                </div>

                <div class="field-block poto-stack">
                  <span class="mini-label">投稿公開範囲</span>
                  <nav
                    class="group connected mode-nav"
                    aria-label="Mastodon公開範囲"
                  >
                    <button
                      type="button"
                      class="small"
                      class:active={(target.mastodonVisibility ?? "public") ===
                        "public"}
                      aria-pressed={(target.mastodonVisibility ?? "public") ===
                        "public"}
                      onclick={() =>
                        settingsState.setMastodonVisibility(
                          target.id,
                          "public",
                        )}
                    >
                      パブリック
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={target.mastodonVisibility === "unlisted"}
                      aria-pressed={target.mastodonVisibility === "unlisted"}
                      onclick={() =>
                        settingsState.setMastodonVisibility(
                          target.id,
                          "unlisted",
                        )}
                    >
                      未収載
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={target.mastodonVisibility === "private"}
                      aria-pressed={target.mastodonVisibility === "private"}
                      onclick={() =>
                        settingsState.setMastodonVisibility(
                          target.id,
                          "private",
                        )}
                    >
                      フォロワー
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={target.mastodonVisibility === "direct"}
                      aria-pressed={target.mastodonVisibility === "direct"}
                      onclick={() =>
                        settingsState.setMastodonVisibility(
                          target.id,
                          "direct",
                        )}
                    >
                      ダイレクト
                    </button>
                  </nav>
                </div>
              {:else}
                <!-- X 固有設定（3モード選択: Web Intent / Workers OAuth / 外部中継URL） -->
                {@const xMode = target.xMode ?? "intent"}
                <div class="field-block poto-stack">
                  <span class="mini-label">X 連携方式</span>
                  <nav class="group connected mode-nav" aria-label="X連携方式">
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "intent"}
                      aria-pressed={xMode === "intent"}
                      onclick={() =>
                        settingsState.setXMode(target.id, "intent")}
                    >
                      無料 Web Intent
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "oauth"}
                      aria-pressed={xMode === "oauth"}
                      onclick={() => settingsState.setXMode(target.id, "oauth")}
                    >
                      OAuth 自動投稿
                    </button>
                    <button
                      type="button"
                      class="small"
                      class:active={xMode === "relay"}
                      aria-pressed={xMode === "relay"}
                      onclick={() => settingsState.setXMode(target.id, "relay")}
                    >
                      外部中継URL
                    </button>
                  </nav>

                  {#if xMode === "intent"}
                    <p class="field-hint">
                      APIキー・課金不要。送信時に X
                      の公式投稿画面へ本文を自動入力して開きます（添付ファイルは
                      X 側画面で手動追加します）。
                    </p>
                  {:else if xMode === "oauth"}
                    <div class="row wrap tiny-space auth-row">
                      {#if settingsState.xOAuthSession.connected}
                        <span class="field-hint is-ok">
                          連携済み:
                          {settingsState.xOAuthSession.username
                            ? `@${settingsState.xOAuthSession.username}`
                            : "ログイン中"}
                        </span>
                        <button
                          type="button"
                          class="border small"
                          onclick={() =>
                            void settingsState.logoutXOAuth(target.id)}
                        >
                          <i aria-hidden="true">logout</i>
                          <span>連携解除</span>
                        </button>
                      {:else if settingsState.xOAuthSession.configured}
                        <button
                          type="button"
                          class="small"
                          onclick={() => settingsState.startXOAuth(target)}
                        >
                          <i aria-hidden="true">login</i>
                          <span>X でログインして連携（OAuth 2.0）</span>
                        </button>
                      {:else}
                        <p class="field-hint is-error">
                          Cloudflare Workers に <code>X_CLIENT_ID</code>
                          が未設定です。Worker Secrets に設定（Callback URL:
                          <code>https://poto.ank.red/api/x/callback</code
                          >）するか、無料の Web Intent をご利用ください。
                        </p>
                      {/if}
                    </div>
                    <p class="field-hint">
                      Cloudflare Workers 同居の <code>/api/x/*</code> を利用します（X
                      API の従量課金クレジットが必要。X宛ての AVIF のみ JPEG へ自動変換）。
                    </p>
                  {:else}
                    <div class="field label border">
                      <input
                        id={`endpoint-${target.id}`}
                        class="active"
                        type="url"
                        bind:value={target.endpoint}
                        placeholder="https://your-worker.workers.dev/x/post"
                      />
                      <label class="active" for={`endpoint-${target.id}`}>
                        中継エンドポイントURL
                      </label>
                    </div>
                    <p class="field-hint">
                      <code>POST multipart/form-data</code>（<code>text</code>,
                      <code>files</code>）を受け取り
                      <code>{"{ id, url }"}</code> を返す中継プロキシURLを指定します。
                    </p>

                    <div class="row wrap tiny-space secret-row">
                      <div class="field label border input-grow">
                        <input
                          id={`token-${target.id}`}
                          class="active"
                          type={settingsState.visibleTokens[target.id]
                            ? "text"
                            : "password"}
                          autocomplete="off"
                          bind:value={target.token}
                          placeholder="Authorization: Bearer に付与するトークン（任意）"
                        />
                        <label class="active" for={`token-${target.id}`}>
                          中継用 Bearer トークン（任意）
                        </label>
                      </div>
                      <button
                        type="button"
                        class="border small"
                        onclick={() =>
                          settingsState.toggleTokenVisibility(target.id)}
                      >
                        <i aria-hidden="true">
                          {settingsState.visibleTokens[target.id]
                            ? "visibility_off"
                            : "visibility"}
                        </i>
                        <span>
                          {settingsState.visibleTokens[target.id]
                            ? "隠す"
                            : "表示"}
                        </span>
                      </button>
                    </div>
                  {/if}
                </div>
              {/if}

              <div class="numeric-row">
                <div class="field label border">
                  <input
                    id={`max-text-${target.id}`}
                    class="active"
                    type="number"
                    min={1}
                    bind:value={target.maxTextLength}
                  />
                  <label class="active" for={`max-text-${target.id}`}>
                    最大文字数
                  </label>
                </div>

                <div class="field label border">
                  <input
                    id={`max-files-${target.id}`}
                    class="active"
                    type="number"
                    min={1}
                    max={20}
                    bind:value={target.maxFiles}
                  />
                  <label class="active" for={`max-files-${target.id}`}>
                    最大添付枚数
                  </label>
                </div>
              </div>
              {#if target.type === "misskey"}
                <p class="field-hint">
                  Misskey は API
                  から最大添付枚数を取得できないため、インスタンス上限に合わせて手動調整できます（既定:
                  16枚）。
                </p>
              {:else if target.type === "mastodon"}
                <p class="field-hint">
                  「接続確認 /
                  上限取得」でインスタンスの最大文字数・最大添付枚数・対応形式を自動反映できます（既定:
                  500文字・4枚）。
                  {#if target.mastodonSupportedMimeTypes && target.mastodonSupportedMimeTypes.length > 0}
                    対応形式: {target.mastodonSupportedMimeTypes
                      .slice(0, 6)
                      .join(", ")}
                    {target.mastodonSupportedMimeTypes.length > 6
                      ? " ほか"
                      : ""}
                  {/if}
                </p>
              {:else}
                <p class="field-hint">
                  X は日本語など全角文字を 2 ウェイト・URL を 23
                  文字として換算します（上限 280 = 日本語 140 文字・既定添付上限
                  4 枚）。
                </p>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <!-- 外観テーマ・アニメーション設定・永続ストレージ保護ステータス -->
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
              このブラウザ環境ではストレージ使用量 API （<code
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

  <!-- モーダル下部に常時固定するフッターボタン -->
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
    inline-size: min(720px, calc(100vw - 1.25rem));
    max-block-size: min(
      calc(
        100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      ),
      860px
    );
    transform: translate(-50%, calc(-50% - 1.5rem));
    padding: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .settings-dialog.active {
    transform: translate(-50%, -50%);
  }

  .modal-header {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.95rem 1.15rem;
    border-radius: 0;
    border-bottom: 1px solid var(--outline-variant);
    background: var(--surface-container-high);
  }

  .modal-header-top {
    align-items: center;
    gap: 0.5rem;
  }

  .modal-header-top h5 {
    font-size: 1.12rem;
    font-weight: 700;
    min-width: 0;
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

  .modal-guide-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 1.1rem 1.15rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .modal-form {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 1.1rem 1.15rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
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

  .secret-row,
  .endpoint-row,
  .auth-row,
  .visibility-row {
    align-items: center;
    gap: 0.5rem;
  }

  .input-grow {
    flex: 1 1 240px;
    min-width: 0;
    inline-size: 100%;
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .target-cards {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .target-card {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.95rem;
    border-radius: 0.9rem;
    background: var(--surface-container);
    min-width: 0;
  }

  .target-card-head {
    padding-bottom: 0.25rem;
    align-items: center;
  }

  .card-order-actions {
    align-items: center;
  }

  .order-btn {
    padding-inline: 0.42rem;
    min-inline-size: 2rem;
  }

  .order-btn i {
    font-size: 1.05rem;
  }

  .type-tag {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    padding: 0.16rem 0.5rem;
    border-radius: 0.4rem;
    background: var(--surface-container-highest);
    color: var(--on-surface);
  }

  .handle-badge {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    padding: 0.12rem 0.5rem;
    border-radius: 999px;
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .delete-btn {
    color: var(--error);
  }

  .identity-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .group-quick-row {
    align-items: center;
    gap: 0.35rem;
  }

  .group-quick-label {
    font-size: 0.74rem;
    color: var(--on-surface-variant);
  }

  .group-quick-chip {
    block-size: 1.65rem;
    padding: 0 0.6rem;
    font-size: 0.74rem;
    border-radius: 999px;
    background: var(--surface-container-high);
    color: var(--on-surface-variant);
    border: 1px solid var(--outline-variant);
  }

  .group-quick-chip:active {
    border-radius: 999px !important;
  }

  .group-quick-chip.is-selected {
    background: var(--primary-container);
    color: var(--on-primary-container);
    border-color: var(--primary);
  }

  .group-quick-chip.is-clear {
    background: transparent;
    color: var(--error);
    border-color: color-mix(in srgb, var(--error) 40%, transparent);
  }

  .numeric-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .field-hint {
    font-size: 0.76rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
    white-space: normal;
    min-width: 0;
    max-inline-size: 100%;
    word-break: break-word;
  }

  .field-hint.is-ok {
    color: var(--primary);
  }

  .field-hint.is-error {
    color: var(--error);
  }

  .empty-note {
    font-size: 0.85rem;
    color: var(--on-surface-variant);
  }

  .storage-card {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.8rem 0.9rem;
    border-radius: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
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
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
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
    background: var(--error);
    color: var(--on-error);
  }

  .modal-footer {
    flex-shrink: 0;
    padding: 0.75rem 1.15rem;
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
    background: var(--surface-container-high);
    align-items: center;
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

    .identity-row {
      grid-template-columns: 1fr;
    }

    .input-grow {
      flex-basis: 100%;
    }
  }

  @media (max-width: 420px) {
    .numeric-row {
      grid-template-columns: 1fr;
    }
  }
</style>
