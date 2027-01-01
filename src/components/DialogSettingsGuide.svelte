<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
  import { AboutPanel, Card, Chip } from "aquarim/svelte";
  import type { ReleaseChangeGroup, ReleaseNoteEntry } from "aquarim/svelte";

  const appTitle = typeof __APP_TITLE__ === "string" ? __APP_TITLE__ : "poto";
  const appVersion =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
  const appDescription =
    typeof __APP_DESCRIPTION__ === "string" ? __APP_DESCRIPTION__ : "";
  const appLicense =
    typeof __APP_LICENSE__ === "string" ? __APP_LICENSE__ : "GPL-3.0-only";
  const appAuthorName =
    typeof __APP_AUTHOR_NAME__ === "string" ? __APP_AUTHOR_NAME__ : "ANKRED";
  const appAuthorUrl =
    typeof __APP_AUTHOR_URL__ === "string"
      ? __APP_AUTHOR_URL__
      : "https://ank.red";
  const appRepositoryUrl = sanitizeExternalHttpUrl(
    typeof __APP_REPOSITORY_URL__ === "string" ? __APP_REPOSITORY_URL__ : "",
  );

  const CATEGORY_LABELS: Readonly<Record<AppChangelogCategory, string>> = {
    add: "追加",
    change: "変更・改善",
    fix: "修正",
    remove: "削除",
    other: "その他",
  };
  const CATEGORY_ORDER: readonly AppChangelogCategory[] = [
    "add",
    "change",
    "fix",
    "remove",
    "other",
  ];

  function mapChangelogReleases(): ReleaseNoteEntry[] {
    if (!Array.isArray(__APP_CHANGELOG__)) return [];
    return __APP_CHANGELOG__.map((rel) => {
      const bucket = new Map<AppChangelogCategory, string[]>();
      for (const commit of rel.commits) {
        const list = bucket.get(commit.category) ?? [];
        list.push(commit.summary || commit.message);
        bucket.set(commit.category, list);
      }
      const groups: ReleaseChangeGroup[] = [];
      for (const cat of CATEGORY_ORDER) {
        const items = bucket.get(cat);
        if (items && items.length > 0) {
          groups.push({ label: CATEGORY_LABELS[cat], items });
        }
      }
      return {
        version: rel.version,
        date: rel.date,
        groups,
      };
    });
  }

  const releases = mapChangelogReleases();
  const readmeHtml =
    typeof __APP_README_HTML__ === "string" ? __APP_README_HTML__ : "";
  const readmeToc = Array.isArray(__APP_README_TOC__)
    ? __APP_README_TOC__.filter((item) => item.level >= 2 && item.level <= 3)
    : [];

  let contentEl = $state<HTMLElement | null>(null);

  function scrollToHeading(id: string): void {
    if (!contentEl) return;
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
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a");
    if (!anchor) return;
    const rawHref = anchor.getAttribute("href")?.trim() ?? "";
    if (!rawHref) return;

    if (rawHref.startsWith("#")) {
      event.preventDefault();
      scrollToHeading(rawHref.slice(1));
      return;
    }

    if (!/^https?:\/\//i.test(rawHref) && appRepositoryUrl) {
      event.preventDefault();
      const cleanedPath = rawHref.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
      if (!cleanedPath || cleanedPath.includes("..")) return;
      const resolvedUrl = sanitizeExternalHttpUrl(
        `${appRepositoryUrl.replace(/\/+$/, "")}/blob/prime/${cleanedPath}`,
      );
      if (resolvedUrl) {
        window.open(resolvedUrl, "_blank", "noopener,noreferrer");
      }
    }
  }
</script>

<div class="aq-stack aq-gap-4">
  <AboutPanel
    appName={appTitle}
    version={appVersion}
    description={appDescription}
    license={appLicense}
    author={appAuthorName}
    authorUrl={appAuthorUrl}
    repositoryUrl={appRepositoryUrl}
    icon="send"
    {releases}
  />

  {#if readmeToc.length > 0}
    <Card title="使い方ガイド目次" icon="menu_book" headingLevel={3}>
      <nav aria-label="ガイド目次" class="aq-cluster aq-gap-2">
        {#each readmeToc as item (item.id)}
          <Chip
            label={item.text}
            tone={item.level === 2 ? "primary" : "neutral"}
            onClick={() => scrollToHeading(item.id)}
          />
        {/each}
      </nav>
    </Card>
  {/if}

  {#if readmeHtml}
    <Card variant="outlined">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <article
        bind:this={contentEl}
        class="readme-body"
        aria-label="poto 使い方ガイド本文"
        onclick={handleContentClick}
      >
        <!-- @ankred/toolkit-dev/readme によりビルド時に全 HTML エスケープ・URL サニタイズ済み -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html readmeHtml}
      </article>
    </Card>
  {:else}
    <p class="aq-muted">ガイド本文を読み込めませんでした。</p>
  {/if}
</div>

<style>
  .readme-body {
    min-inline-size: 0;
    font-size: 0.88rem;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }

  .readme-body :global(:is(h1, h2, h3, h4)) {
    margin-block: 1.1rem 0.45rem;
    font-weight: 700;
    line-height: 1.35;
    scroll-margin-block-start: 0.75rem;
  }

  .readme-body :global(:is(h1, h2):first-child) {
    margin-block-start: 0;
  }

  .readme-body :global(h1) {
    font-size: 1.2rem;
  }

  .readme-body :global(h2) {
    padding-block-end: 0.3rem;
    font-size: 1.04rem;
    border-block-end: 1px solid var(--outline-variant);
  }

  .readme-body :global(h3) {
    font-size: 0.94rem;
  }

  .readme-body :global(p) {
    margin-block: 0.5rem;
    color: var(--on-surface-variant);
  }

  .readme-body :global(:is(ul, ol)) {
    margin-block: 0.5rem;
    padding-inline-start: 1.35rem;
    color: var(--on-surface-variant);
  }

  .readme-body :global(a) {
    text-decoration: underline;
    color: var(--primary);
  }

  .readme-body :global(code) {
    padding: 0.08rem 0.32rem;
    font-size: 0.84em;
    background-color: var(--surface-container-highest);
    border-radius: var(--aq-radius-xs);
  }

  .readme-body :global(pre) {
    max-inline-size: 100%;
    margin-block: 0.65rem;
    padding: 0.75rem 0.85rem;
    overflow-x: auto;
    background-color: var(--surface-container-highest);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .readme-body :global(pre code) {
    padding: 0;
    background-color: transparent;
  }

  .readme-body :global(:is(blockquote, .markdown-alert)) {
    margin-block: 0.65rem;
    margin-inline: 0;
    padding: 0.6rem 0.85rem;
    background-color: var(--surface-container);
    border-inline-start: 3px solid var(--primary);
    border-radius: var(--aq-radius-sm);
  }

  .readme-body :global(table) {
    display: block;
    max-inline-size: 100%;
    margin-block: 0.65rem;
    overflow-x: auto;
    font-size: 0.82rem;
    border-collapse: collapse;
  }

  .readme-body :global(:is(th, td)) {
    padding: 0.45rem 0.6rem;
    text-align: left;
    vertical-align: top;
    border: 1px solid var(--outline-variant);
  }

  .readme-body :global(th) {
    font-weight: 700;
    background-color: var(--surface-container-high);
  }

  .readme-body :global(img) {
    max-inline-size: 100%;
    block-size: auto;
    border-radius: var(--aq-radius-sm);
  }
</style>
