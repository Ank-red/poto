<!-- 設定モーダル内の投稿先アカウント（Misskey / Mastodon / X）追加・並べ替え・グループ化・認証設定部品 -->
<script lang="ts">
  import type { SettingsState } from "../states/settingsState.svelte.ts";

  interface Props {
    settingsState: SettingsState;
  }

  let { settingsState }: Props = $props();
</script>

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
                  onclick={() => settingsState.setTargetGroup(target.id, "")}
                >
                  グループ解除
                </button>
              {/if}
            </div>
          {/if}

          {#if target.type === "misskey"}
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
                  onclick={() => void settingsState.verifyMisskeyTarget(target)}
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
                  onclick={() => settingsState.toggleTokenVisibility(target.id)}
                >
                  <i aria-hidden="true">
                    {settingsState.visibleTokens[target.id]
                      ? "visibility_off"
                      : "visibility"}
                  </i>
                  <span>
                    {settingsState.visibleTokens[target.id] ? "隠す" : "表示"}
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
                      settingsState.setMisskeyVisibility(target.id, "public")}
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
                  onclick={() => void settingsState.startMastodonOAuth(target)}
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
                  onclick={() => settingsState.toggleTokenVisibility(target.id)}
                >
                  <i aria-hidden="true">
                    {settingsState.visibleTokens[target.id]
                      ? "visibility_off"
                      : "visibility"}
                  </i>
                  <span>
                    {settingsState.visibleTokens[target.id] ? "隠す" : "表示"}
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
                    settingsState.setMastodonVisibility(target.id, "public")}
                >
                  パブリック
                </button>
                <button
                  type="button"
                  class="small"
                  class:active={target.mastodonVisibility === "unlisted"}
                  aria-pressed={target.mastodonVisibility === "unlisted"}
                  onclick={() =>
                    settingsState.setMastodonVisibility(target.id, "unlisted")}
                >
                  未収載
                </button>
                <button
                  type="button"
                  class="small"
                  class:active={target.mastodonVisibility === "private"}
                  aria-pressed={target.mastodonVisibility === "private"}
                  onclick={() =>
                    settingsState.setMastodonVisibility(target.id, "private")}
                >
                  フォロワー
                </button>
                <button
                  type="button"
                  class="small"
                  class:active={target.mastodonVisibility === "direct"}
                  aria-pressed={target.mastodonVisibility === "direct"}
                  onclick={() =>
                    settingsState.setMastodonVisibility(target.id, "direct")}
                >
                  ダイレクト
                </button>
              </nav>
            </div>
          {:else}
            <div class="field-block poto-stack">
              <span class="mini-label">X への投稿方法</span>
              <p class="field-hint">
                ログインや API キーは不要です。送信後に表示される「X
                で共有」から、端末の共有メニューで本文と画像を X
                へ渡します。共有メニューで画像を渡せない端末では X
                の投稿画面を開き、画像を保存・コピーして添付できます。
              </p>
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
                {target.mastodonSupportedMimeTypes.length > 6 ? " ほか" : ""}
              {/if}
            </p>
          {:else}
            <p class="field-hint">
              X は日本語など全角文字を 2 ウェイト・URL を 23
              文字として換算します（上限 280 = 日本語 140 文字・既定添付上限 4
              枚）。
            </p>
          {/if}
        </article>
      {/each}
    </div>
  {/if}
</section>

<style>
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

  @media (max-width: 600px) {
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
