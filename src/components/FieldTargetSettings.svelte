<!-- 設定ダイアログ内の投稿先アカウント（Misskey / Mastodon / X）追加・並べ替え・グループ化・認証設定部品 -->
<script lang="ts">
  import {
    Badge,
    Button,
    Callout,
    Card,
    Chip,
    NumberInput,
    SegmentedButton,
    Switch,
    TextInput,
  } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import type { TargetType } from "../core/types.ts";
  import type { SettingsState } from "../states/settingsState.svelte.ts";

  interface Props {
    settingsState: SettingsState;
  }

  let { settingsState }: Props = $props();

  const TARGET_TYPE_LABELS: Readonly<Record<TargetType, string>> = {
    misskey: "Misskey",
    mastodon: "Mastodon",
    x: "X",
  };

  const TARGET_PLACEHOLDERS: Readonly<Record<TargetType, string>> = {
    misskey: "Misskey.io",
    mastodon: "Mastodon",
    x: "X",
  };

  const misskeyVisibilityOptions: readonly SegmentedItem[] = [
    { value: "public", label: "パブリック" },
    { value: "home", label: "ホーム" },
    { value: "followers", label: "フォロワー" },
  ];

  const mastodonVisibilityOptions: readonly SegmentedItem[] = [
    { value: "public", label: "パブリック" },
    { value: "unlisted", label: "未収載" },
    { value: "private", label: "フォロワー" },
    { value: "direct", label: "ダイレクト" },
  ];

  function resolveCurrentSubfolderTarget(
    targetId: string,
    selectedFolderId: string | undefined,
  ): { id: string; name: string } | null {
    if (!selectedFolderId) return null;
    const list = settingsState.misskeyFolders[targetId] ?? [];
    const found = list.find((f) => f.id === selectedFolderId);
    return found ? { id: found.id, name: found.name } : null;
  }
</script>

<section class="aq-stack aq-gap-4" aria-label="投稿先アカウント設定">
  <div class="aq-cluster section-header">
    <div class="aq-stack aq-gap-1 header-lead">
      <h3 class="section-heading">投稿先アカウント</h3>
      <p class="aq-muted hint-text">
        上下ボタンで表示・送信順を並べ替えできます。同じグループ名を設定したアカウントは投稿画面のターゲットバーで1つにまとまります。
      </p>
    </div>
    <div class="aq-cluster aq-gap-2">
      <Button
        variant="outlined"
        size="sm"
        icon="add"
        onClick={settingsState.addMisskeyTarget}
      >
        Misskey追加
      </Button>
      <Button
        variant="outlined"
        size="sm"
        icon="add"
        onClick={settingsState.addMastodonTarget}
      >
        Mastodon追加
      </Button>
      <Button
        variant="outlined"
        size="sm"
        icon="add"
        onClick={settingsState.addXTarget}
      >
        X追加
      </Button>
    </div>
  </div>

  {#if !settingsState.hasTargets}
    <Callout tone="info" title="投稿先がありません">
      上の追加ボタンから Misskey / Mastodon / X の投稿先を追加してください。
    </Callout>
  {:else}
    <div class="aq-stack aq-gap-3">
      {#each settingsState.draft.targets as target, index (target.id)}
        <Card as="article" variant="outlined">
          <div class="aq-stack aq-gap-3">
            <div class="aq-cluster card-head">
              <div class="aq-cluster aq-gap-2">
                <Badge value={TARGET_TYPE_LABELS[target.type]} tone="neutral" />
                {#if target.accountHandle}
                  <Badge value={`@${target.accountHandle}`} tone="primary" />
                {/if}
                <Switch
                  bind:checked={target.enabled}
                  label="有効"
                  ariaLabel={`${target.name || TARGET_TYPE_LABELS[target.type]} を有効にする`}
                />
              </div>

              <div class="aq-cluster aq-gap-1">
                <Button
                  variant="outlined"
                  size="sm"
                  icon="arrow_upward"
                  ariaLabel={`${target.name || TARGET_TYPE_LABELS[target.type]} を上へ移動`}
                  disabled={index === 0}
                  onClick={() => settingsState.moveTarget(target.id, -1)}
                />
                <Button
                  variant="outlined"
                  size="sm"
                  icon="arrow_downward"
                  ariaLabel={`${target.name || TARGET_TYPE_LABELS[target.type]} を下へ移動`}
                  disabled={index === settingsState.draft.targets.length - 1}
                  onClick={() => settingsState.moveTarget(target.id, 1)}
                />
                <Button
                  variant="text"
                  tone="error"
                  size="sm"
                  icon="delete"
                  onClick={() => settingsState.removeTarget(target.id)}
                >
                  削除
                </Button>
              </div>
            </div>

            <div class="two-col-grid">
              <TextInput
                bind:value={target.name}
                label="表示名"
                placeholder={TARGET_PLACEHOLDERS[target.type]}
              />
              <TextInput
                bind:value={target.group}
                label="グループ名（任意）"
                placeholder="例: 活動用 / プライベート（空欄で単体）"
                clearable
              />
            </div>

            {#if settingsState.existingGroups.length > 0}
              <div class="aq-cluster aq-gap-2">
                <span class="aq-muted mini-caption">既存グループ:</span>
                {#each settingsState.existingGroups as groupName (groupName)}
                  <Chip
                    label={groupName}
                    selected={target.group?.trim() === groupName}
                    onClick={() =>
                      settingsState.setTargetGroup(target.id, groupName)}
                  />
                {/each}
                {#if target.group?.trim()}
                  <Chip
                    label="グループ解除"
                    tone="error"
                    onClick={() => settingsState.setTargetGroup(target.id, "")}
                  />
                {/if}
              </div>
            {/if}

            {#if target.type === "misskey"}
              <div class="aq-stack aq-gap-3">
                <div class="input-with-action">
                  <div class="grow-field">
                    <TextInput
                      type="url"
                      bind:value={target.endpoint}
                      label="Misskey インスタンスURL"
                      placeholder="https://misskey.io"
                    />
                  </div>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon="refresh"
                    loading={Boolean(
                      settingsState.metaStatus[target.id]?.loading,
                    )}
                    onClick={() =>
                      void settingsState.verifyMisskeyTarget(target)}
                  >
                    接続確認 / 上限取得
                  </Button>
                </div>

                <div class="aq-cluster aq-gap-2">
                  <Button
                    variant="tonal"
                    size="sm"
                    icon="login"
                    onClick={() => settingsState.startMisskeyMiAuth(target)}
                  >
                    MiAuth でワンクリック連携
                  </Button>
                  <span class="aq-muted hint-text">
                    Misskey
                    画面で「許可」を押すだけで必要権限付きトークンを自動取得します。
                  </span>
                </div>

                {#if settingsState.metaStatus[target.id]?.message}
                  <Callout
                    tone={settingsState.metaStatus[target.id]?.isError
                      ? "error"
                      : "success"}
                  >
                    {settingsState.metaStatus[target.id]?.message}
                  </Callout>
                {/if}

                <div class="input-with-action">
                  <div class="grow-field">
                    <TextInput
                      type={settingsState.visibleTokens[target.id]
                        ? "text"
                        : "password"}
                      autocomplete="off"
                      bind:value={target.token}
                      label="Misskey APIトークン"
                      placeholder="MiAuth連携で自動入力（手動発行トークンも可）"
                      description="手動発行時の必須権限: write:drive（ドライブ操作）・write:notes（ノート作成）。任意: read:drive（フォルダ一覧取得）・read:account"
                    />
                  </div>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={settingsState.visibleTokens[target.id]
                      ? "visibility_off"
                      : "visibility"}
                    onClick={() =>
                      settingsState.toggleTokenVisibility(target.id)}
                  >
                    {settingsState.visibleTokens[target.id] ? "隠す" : "表示"}
                  </Button>
                </div>

                <div class="folder-box aq-stack aq-gap-2">
                  <div class="aq-cluster folder-head">
                    <div class="aq-cluster aq-gap-2">
                      <span class="folder-title">
                        ドライブ保存先フォルダ（任意）
                      </span>
                      {#if target.misskeyFolderId?.trim()}
                        <Badge
                          value={`保存先: ${target.misskeyFolderName?.trim() || target.misskeyFolderId}`}
                          tone="primary"
                        />
                      {:else}
                        <Badge value="ルート直下" tone="neutral" />
                      {/if}
                    </div>
                    <Button
                      variant="outlined"
                      size="sm"
                      icon="folder"
                      loading={Boolean(
                        settingsState.misskeyFolderStatus[target.id]?.loading,
                      )}
                      onClick={() =>
                        void settingsState.loadMisskeyFolders(target, null)}
                    >
                      フォルダ一覧を取得
                    </Button>
                  </div>

                  <TextInput
                    bind:value={target.misskeyFolderId}
                    label="フォルダID または Misskey ドライブフォルダURL"
                    placeholder="空欄でルート直下（.../drive/folder/ID のURL貼り付けにも対応）"
                    clearable
                    onInput={(v) => {
                      if (
                        v.includes("/drive/folder/") ||
                        v.trim().length === 0
                      ) {
                        settingsState.setMisskeyFolderInput(target.id, v);
                      }
                    }}
                    onChange={(v) =>
                      settingsState.setMisskeyFolderInput(target.id, v)}
                    onClear={() =>
                      settingsState.setMisskeyFolderInput(target.id, "")}
                  />

                  {#if (settingsState.misskeyFolders[target.id]?.length ?? 0) > 0 || (settingsState.misskeyFolderTrail[target.id]?.length ?? 0) > 0}
                    <div class="aq-stack aq-gap-2">
                      <div class="aq-cluster aq-gap-2">
                        <span class="aq-muted mini-caption">
                          表示中の階層:
                          {(settingsState.misskeyFolderTrail[target.id]
                            ?.length ?? 0) > 0
                            ? `ルート / ${(settingsState.misskeyFolderTrail[target.id] ?? []).map((t) => t.name).join(" / ")}`
                            : "ルート"}
                        </span>
                        {#if (settingsState.misskeyFolderTrail[target.id]?.length ?? 0) > 0}
                          <Button
                            variant="text"
                            size="sm"
                            icon="arrow_back"
                            onClick={() =>
                              void settingsState.navigateMisskeyFolderUp(
                                target,
                              )}
                          >
                            上の階層へ
                          </Button>
                        {/if}
                        {#if resolveCurrentSubfolderTarget(target.id, target.misskeyFolderId)}
                          <Button
                            variant="text"
                            size="sm"
                            icon="folder"
                            onClick={() =>
                              void settingsState.loadMisskeyFolders(
                                target,
                                resolveCurrentSubfolderTarget(
                                  target.id,
                                  target.misskeyFolderId,
                                ),
                              )}
                          >
                            選択フォルダ内を開く
                          </Button>
                        {/if}
                      </div>

                      <div class="aq-cluster aq-gap-2">
                        <Chip
                          label="指定なし（ルート直下）"
                          selected={!target.misskeyFolderId?.trim()}
                          onClick={() =>
                            settingsState.selectMisskeyFolder(target.id, null)}
                        />
                        {#each settingsState.misskeyFolders[target.id] ?? [] as folder (folder.id)}
                          <Chip
                            label={folder.name}
                            icon="folder"
                            selected={target.misskeyFolderId === folder.id}
                            title={`ID: ${folder.id}`}
                            onClick={() =>
                              settingsState.selectMisskeyFolder(
                                target.id,
                                folder,
                              )}
                          />
                        {/each}
                      </div>
                    </div>
                  {/if}

                  <div class="input-with-action">
                    <div class="grow-field">
                      <TextInput
                        value={settingsState.newMisskeyFolderNames[target.id] ??
                          ""}
                        label="新しいフォルダを作成して保存先にする（write:drive 権限のみで作成可）"
                        placeholder="例: poto"
                        clearable
                        onInput={(v) => {
                          settingsState.newMisskeyFolderNames = {
                            ...settingsState.newMisskeyFolderNames,
                            [target.id]: v,
                          };
                        }}
                        onClear={() => {
                          settingsState.newMisskeyFolderNames = {
                            ...settingsState.newMisskeyFolderNames,
                            [target.id]: "",
                          };
                        }}
                        onEnter={() =>
                          void settingsState.createAndSelectMisskeyFolder(
                            target,
                          )}
                      />
                    </div>
                    <Button
                      variant="tonal"
                      size="sm"
                      icon="add"
                      loading={Boolean(
                        settingsState.misskeyFolderStatus[target.id]?.loading,
                      )}
                      disabled={!(
                        settingsState.newMisskeyFolderNames[target.id] ?? ""
                      ).trim()}
                      onClick={() =>
                        void settingsState.createAndSelectMisskeyFolder(target)}
                    >
                      作成して選択
                    </Button>
                  </div>

                  {#if settingsState.misskeyFolderStatus[target.id]?.message}
                    <Callout
                      tone={settingsState.misskeyFolderStatus[target.id]
                        ?.isError
                        ? "error"
                        : "info"}
                    >
                      {settingsState.misskeyFolderStatus[target.id]?.message}
                    </Callout>
                  {/if}
                </div>

                <div class="aq-cluster aq-gap-3">
                  <SegmentedButton
                    value={target.misskeyVisibility ?? "public"}
                    options={misskeyVisibilityOptions}
                    size="sm"
                    label="ノート公開範囲"
                    onChange={(v) => {
                      if (v === "public" || v === "home" || v === "followers") {
                        settingsState.setMisskeyVisibility(target.id, v);
                      }
                    }}
                  />
                  <Switch
                    bind:checked={target.misskeyLocalOnly}
                    label="連合なし（ローカルのみ）"
                  />
                </div>
              </div>
            {:else if target.type === "mastodon"}
              <div class="aq-stack aq-gap-3">
                <div class="input-with-action">
                  <div class="grow-field">
                    <TextInput
                      type="url"
                      bind:value={target.endpoint}
                      label="Mastodon インスタンスURL"
                      placeholder="https://mastodon.social"
                    />
                  </div>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon="refresh"
                    loading={Boolean(
                      settingsState.metaStatus[target.id]?.loading,
                    )}
                    onClick={() =>
                      void settingsState.verifyMastodonTarget(target)}
                  >
                    接続確認 / 上限取得
                  </Button>
                </div>

                <div class="aq-cluster aq-gap-2">
                  <Button
                    variant="tonal"
                    size="sm"
                    icon="login"
                    loading={Boolean(
                      settingsState.mastodonOAuthLoading[target.id],
                    )}
                    onClick={() =>
                      void settingsState.startMastodonOAuth(target)}
                  >
                    OAuth 2.0 でログインして連携
                  </Button>
                  <span class="aq-muted hint-text">
                    動的アプリ登録（PKCE）でブラウザ完結・安全にアクセストークンを取得します。
                  </span>
                </div>

                {#if settingsState.metaStatus[target.id]?.message}
                  <Callout
                    tone={settingsState.metaStatus[target.id]?.isError
                      ? "error"
                      : "success"}
                  >
                    {settingsState.metaStatus[target.id]?.message}
                  </Callout>
                {/if}

                <div class="input-with-action">
                  <div class="grow-field">
                    <TextInput
                      type={settingsState.visibleTokens[target.id]
                        ? "text"
                        : "password"}
                      autocomplete="off"
                      bind:value={target.token}
                      label="Mastodon アクセストークン"
                      placeholder="OAuth連携で自動入力（手動アクセストークンも可）"
                      description="手動発行時の必須スコープ: write:statuses・write:media（任意: read:accounts）"
                    />
                  </div>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={settingsState.visibleTokens[target.id]
                      ? "visibility_off"
                      : "visibility"}
                    onClick={() =>
                      settingsState.toggleTokenVisibility(target.id)}
                  >
                    {settingsState.visibleTokens[target.id] ? "隠す" : "表示"}
                  </Button>
                </div>

                <SegmentedButton
                  value={target.mastodonVisibility ?? "public"}
                  options={mastodonVisibilityOptions}
                  size="sm"
                  label="投稿公開範囲"
                  onChange={(v) => {
                    if (
                      v === "public" ||
                      v === "unlisted" ||
                      v === "private" ||
                      v === "direct"
                    ) {
                      settingsState.setMastodonVisibility(target.id, v);
                    }
                  }}
                />
              </div>
            {:else}
              <p class="aq-muted hint-text">
                ログインや API キーは不要です。送信後に表示される「X
                で共有」から、端末の共有メニューで本文と画像を X
                へ渡します。共有メニュー非対応環境では X
                の投稿画面を開き、画像を保存・コピーして添付できます。
              </p>
            {/if}

            <div class="two-col-grid">
              <NumberInput
                bind:value={target.maxTextLength}
                min={1}
                unit="文字"
                label="最大文字数"
              />
              <NumberInput
                bind:value={target.maxFiles}
                min={1}
                max={20}
                unit="枚"
                label="最大添付枚数"
              />
            </div>

            {#if target.type === "misskey"}
              <p class="aq-muted hint-text">
                Misskey
                はインスタンス上限に合わせて添付枚数を調整できます（既定:
                16枚）。
              </p>
            {:else if target.type === "mastodon"}
              <p class="aq-muted hint-text">
                「接続確認 /
                上限取得」でインスタンスの文字数・枚数・対応形式を自動反映できます（既定:
                500文字・4枚）。
                {#if target.mastodonSupportedMimeTypes && target.mastodonSupportedMimeTypes.length > 0}
                  対応形式: {target.mastodonSupportedMimeTypes
                    .slice(0, 6)
                    .join(", ")}
                  {target.mastodonSupportedMimeTypes.length > 6 ? " ほか" : ""}
                {/if}
              </p>
            {:else}
              <p class="aq-muted hint-text">
                X は全角文字を 2 ウェイト・URL を 23 文字として換算します（上限
                280 = 日本語 140 文字・既定添付上限 4 枚）。
              </p>
            {/if}
          </div>
        </Card>
      {/each}
    </div>
  {/if}
</section>

<style>
  .section-header {
    justify-content: space-between;
    align-items: flex-start;
  }

  .header-lead {
    flex: 1 1 16rem;
    min-inline-size: 0;
  }

  .section-heading {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
  }

  .card-head {
    justify-content: space-between;
    align-items: center;
  }

  .two-col-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: var(--aq-space-3);
  }

  .input-with-action {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--aq-space-2);
  }

  .grow-field {
    flex: 1 1 15rem;
    min-inline-size: 0;
  }

  .mini-caption {
    font-size: 0.78rem;
  }

  .hint-text {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .folder-box {
    padding: var(--aq-space-3);
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
  }

  .folder-head {
    justify-content: space-between;
    align-items: center;
  }

  .folder-title {
    font-size: 0.86rem;
    font-weight: 600;
  }
</style>
