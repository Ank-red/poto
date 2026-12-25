<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";

  const appTitle = typeof __APP_TITLE__ === "string" ? __APP_TITLE__ : "poto";
  const appVersion =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
  const appLicense =
    typeof __APP_LICENSE__ === "string" ? __APP_LICENSE__ : "GPL-3.0-only";
  const appRepositoryUrl = sanitizeExternalHttpUrl(
    typeof __APP_REPOSITORY_URL__ === "string" ? __APP_REPOSITORY_URL__ : "",
  );
  const readmeHtml =
    typeof __APP_README_HTML__ === "string" ? __APP_README_HTML__ : "";
  const readmeToc = Array.isArray(__APP_README_TOC__)
    ? __APP_README_TOC__.filter((item) => item.level >= 2 && item.level <= 3)
    : [];

  let contentEl = $state<HTMLElement | null>(null);

  function scrollToHeading(id: string): void {
    if (!contentEl) {
      return;
    }
    const headings = contentEl.querySelectorAll<HTMLElement>("[id]");
    for (const heading of headings) {
      if (heading.id === id) {
        heading.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }
  }

  function handleContentClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const anchor = target.closest("a");
    if (!anchor) {
      return;
    }
    const rawHref = anchor.getAttribute("href")?.trim() ?? "";
    if (!rawHref) {
      return;
    }

    if (rawHref.startsWith("#")) {
      event.preventDefault();
      scrollToHeading(rawHref.slice(1));
      return;
    }

    if (!/^https?:\/\//i.test(rawHref) && appRepositoryUrl) {
      event.preventDefault();
      const cleanedPath = rawHref.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
      if (!cleanedPath || cleanedPath.includes("..")) {
        return;
      }
      const resolvedUrl = sanitizeExternalHttpUrl(
        `${appRepositoryUrl.replace(/\/+$/, "")}/blob/prime/${cleanedPath}`,
      );
      if (resolvedUrl) {
        window.open(resolvedUrl, "_blank", "noopener,noreferrer");
      }
    }
  }
</script>

<!-- ビルド時に安全 HTML 化されたルート README.md の内蔵ガイド表示 -->
<div class="guide-shell poto-stack">
  <article class="border meta-card poto-stack">
    <div class="row wrap tiny-space meta-head">
      <strong class="meta-title">{appTitle}</strong>
      <span class="meta-pill">v{appVersion}</span>
      <span class="meta-pill">{appLicense}</span>
      {#if appRepositoryUrl}
        <a
          class="meta-repo-link"
          href={appRepositoryUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>GitHub</span>
          <i aria-hidden="true">open_in_new</i>
        </a>
      {/if}
    </div>
    <p class="meta-note">
      ルート <code>README.md</code> からビルド時に安全 HTML 化された機能概要・使い方ガイドです。
    </p>
  </article>

  {#if readmeToc.length > 0}
    <nav class="toc-box poto-stack" aria-label="ガイド目次">
      <span class="toc-label">目次</span>
      <div class="row wrap tiny-space toc-chips">
        {#each readmeToc as item (item.id)}
          <button
            type="button"
            class="toc-chip"
            class:is-sub={item.level === 3}
            onclick={() => scrollToHeading(item.id)}
          >
            {item.text}
          </button>
        {/each}
      </div>
    </nav>
  {/if}

  {#if readmeHtml}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <article
      bind:this={contentEl}
      class="border readme-body"
      aria-label="poto 使い方ガイド本文"
      onclick={handleContentClick}
    >
      <!-- @ankred/toolkit-dev/readme によりビルド時に全 HTML エスケープ・URL サニタイズ済み -->
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html readmeHtml}
    </article>
  {:else}
    <p class="empty-guide">ガイド本文を読み込めませんでした。</p>
  {/if}
</div>

<style>
  .guide-shell {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    min-width: 0;
  }

  .meta-card {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.8rem 0.95rem;
    border-radius: 0.85rem;
    background: var(--surface-container);
  }

  .meta-head {
    align-items: center;
  }

  .meta-title {
    font-size: 0.96rem;
    font-weight: 700;
  }

  .meta-pill {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0.1rem 0.48rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface-variant);
  }

  .meta-repo-link {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--primary);
  }

  .meta-repo-link i {
    font-size: 0.95rem;
  }

  .meta-note {
    font-size: 0.76rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }

  .toc-box {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.75rem 0.9rem;
    border-radius: 0.85rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    min-width: 0;
  }

  .toc-label {
    font-size: 0.74rem;
    font-weight: 700;
    color: var(--on-surface-variant);
  }

  .toc-chips {
    gap: 0.35rem;
  }

  .toc-chip {
    display: inline-flex;
    align-items: center;
    block-size: auto;
    min-block-size: 1.85rem;
    padding: 0.2rem 0.6rem;
    margin: 0;
    border-radius: 999px;
    border: 1px solid var(--outline-variant);
    background: var(--surface-container-high);
    color: var(--on-surface);
    font-size: 0.74rem;
    white-space: normal;
    text-align: left;
  }

  .toc-chip:active {
    border-radius: 999px !important;
  }

  .toc-chip.is-sub {
    color: var(--on-surface-variant);
    background: var(--surface-container-low);
  }

  .readme-body {
    padding: 1rem 1.05rem;
    border-radius: 0.85rem;
    background: var(--surface-container-low);
    color: var(--on-surface);
    font-size: 0.86rem;
    line-height: 1.65;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .readme-body :global(h1),
  .readme-body :global(h2),
  .readme-body :global(h3),
  .readme-body :global(h4) {
    margin-block: 1.1rem 0.5rem;
    font-weight: 700;
    line-height: 1.35;
    color: var(--on-surface);
    scroll-margin-top: 0.75rem;
  }

  .readme-body :global(h1:first-child),
  .readme-body :global(h2:first-child) {
    margin-block-start: 0;
  }

  .readme-body :global(h1) {
    font-size: 1.24rem;
  }

  .readme-body :global(h2) {
    font-size: 1.04rem;
    padding-bottom: 0.3rem;
    border-bottom: 1px solid var(--outline-variant);
  }

  .readme-body :global(h3) {
    font-size: 0.94rem;
  }

  .readme-body :global(p) {
    margin-block: 0.5rem;
    color: var(--on-surface-variant);
  }

  .readme-body :global(ul),
  .readme-body :global(ol) {
    margin-block: 0.5rem;
    padding-inline-start: 1.35rem;
    color: var(--on-surface-variant);
  }

  .readme-body :global(li) {
    margin-block: 0.25rem;
  }

  .readme-body :global(a) {
    color: var(--primary);
    text-decoration: underline;
  }

  .readme-body :global(code) {
    padding: 0.08rem 0.32rem;
    border-radius: 0.32rem;
    background: var(--surface-container-highest);
    color: var(--on-surface);
    font-size: 0.84em;
  }

  .readme-body :global(pre) {
    margin-block: 0.65rem;
    padding: 0.75rem 0.85rem;
    border-radius: 0.65rem;
    background: var(--surface-container-highest);
    border: 1px solid var(--outline-variant);
    overflow-x: auto;
    max-inline-size: 100%;
  }

  .readme-body :global(pre code) {
    padding: 0;
    background: transparent;
    font-size: 0.8rem;
  }

  .readme-body :global(blockquote) {
    margin-block: 0.65rem;
    margin-inline: 0;
    padding: 0.6rem 0.85rem;
    border-inline-start: 3px solid var(--primary);
    border-radius: 0 0.6rem 0.6rem 0;
    background: var(--surface-container);
  }

  .readme-body :global(table) {
    display: block;
    max-inline-size: 100%;
    overflow-x: auto;
    border-collapse: collapse;
    margin-block: 0.65rem;
    font-size: 0.8rem;
  }

  .readme-body :global(th),
  .readme-body :global(td) {
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--outline-variant);
    text-align: left;
    vertical-align: top;
  }

  .readme-body :global(th) {
    background: var(--surface-container-high);
    color: var(--on-surface);
    font-weight: 700;
  }

  .readme-body :global(img) {
    max-inline-size: 100%;
    height: auto;
    border-radius: 0.65rem;
  }

  .readme-body :global(.markdown-alert) {
    margin-block: 0.65rem;
    padding: 0.65rem 0.85rem;
    border-radius: 0.65rem;
    border-inline-start: 3px solid var(--primary);
    background: var(--surface-container);
  }

  .readme-body :global(.markdown-alert-title) {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    margin-block: 0 0.25rem;
    color: var(--primary);
  }

  .empty-guide {
    font-size: 0.86rem;
    color: var(--on-surface-variant);
  }
</style>
