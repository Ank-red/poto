<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
  import { Button, Callout, Icon } from "aquarim/svelte";
  import { onDestroy } from "svelte";
  import { shareToX } from "../core/targetX.ts";

  interface XSharePanelProps {
    /** 共有する本文 */
    text: string;
    /** 共有する画像（AVIF は変換済みのコピー） */
    files: File[];
    /** 本文を引き渡した X の投稿画面 URL */
    intentUrl?: string;
  }

  let { text, files, intentUrl }: XSharePanelProps = $props();

  interface AssistItem {
    file: File;
    url: string;
  }

  let status = $state("");
  let showAssist = $state(false);
  let assistItems = $state<AssistItem[]>([]);
  let busy = $state(false);

  const safeIntentUrl = $derived(sanitizeExternalHttpUrl(intentUrl));

  function revokeAssistItems(): void {
    for (const item of assistItems) {
      URL.revokeObjectURL(item.url);
    }
  }

  function openAssist(): void {
    if (!showAssist) {
      revokeAssistItems();
      assistItems = files.map((file) => ({
        file,
        url: URL.createObjectURL(file),
      }));
      showAssist = true;
    }
  }

  function openIntent(): void {
    if (safeIntentUrl) {
      window.open(safeIntentUrl, "_blank", "noopener,noreferrer");
    }
  }

  async function handleShare(): Promise<void> {
    if (busy) return;
    busy = true;
    status = "";
    try {
      const outcome = await shareToX({ text, files });
      if (outcome === "shared") {
        status = "共有メニューから X へ渡しました。";
        return;
      }
      if (outcome === "cancelled") {
        status = "共有を取りやめました。";
        return;
      }
      openIntent();
      if (files.length > 0) {
        openAssist();
        status =
          "X の投稿画面を開きました。下の画像を保存またはコピーして添付してください。";
      } else {
        status = "X の投稿画面を開きました。";
      }
    } finally {
      busy = false;
    }
  }

  async function toPngBlob(file: File): Promise<Blob> {
    if (file.type === "image/png") {
      return file;
    }
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("画像を準備できませんでした。");
      }
      context.drawImage(bitmap, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((result) => resolve(result), "image/png");
      });
      if (!blob) {
        throw new Error("画像を準備できませんでした。");
      }
      return blob;
    } finally {
      bitmap.close();
    }
  }

  async function copyImage(item: AssistItem): Promise<void> {
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        throw new Error("unsupported");
      }
      const png = await toPngBlob(item.file);
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png }),
      ]);
      status = `「${item.file.name}」をコピーしました。X の投稿画面に貼り付けてください。`;
    } catch {
      status =
        "この端末では画像をコピーできませんでした。「保存」から保存して添付してください。";
    }
  }

  async function copyText(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      status = "本文をコピーしました。";
    } catch {
      status = "本文をコピーできませんでした。";
    }
  }

  onDestroy(revokeAssistItems);
</script>

<div class="aq-stack aq-gap-2">
  <nav class="aq-cluster aq-gap-2" aria-label="X 共有操作">
    <Button
      variant="filled"
      size="sm"
      icon="share"
      loading={busy}
      onClick={() => void handleShare()}
    >
      X で共有
    </Button>
    {#if safeIntentUrl}
      <Button
        variant="outlined"
        size="sm"
        icon="open_in_new"
        onClick={openIntent}
      >
        投稿画面を開く
      </Button>
    {/if}
    {#if text.trim().length > 0}
      <Button
        variant="text"
        size="sm"
        icon="content_copy"
        onClick={() => void copyText()}
      >
        本文をコピー
      </Button>
    {/if}
    {#if files.length > 0 && !showAssist}
      <Button variant="text" size="sm" icon="image" onClick={openAssist}>
        画像を保存・コピー
      </Button>
    {/if}
  </nav>

  {#if status}
    <Callout tone="info">{status}</Callout>
  {/if}

  {#if showAssist && assistItems.length > 0}
    <ul class="assist-list aq-stack aq-gap-2" aria-label="X に添付する画像">
      {#each assistItems as item (item.url)}
        <li class="assist-row aq-cluster aq-gap-2">
          <img class="assist-thumb" src={item.url} alt="" />
          <span class="assist-name aq-truncate aq-mono">{item.file.name}</span>
          <div class="aq-cluster aq-gap-1">
            <a class="save-link" href={item.url} download={item.file.name}>
              <Icon name="download" size="1rem" />
              <span>保存</span>
            </a>
            <Button
              variant="outlined"
              size="sm"
              icon="content_copy"
              onClick={() => void copyImage(item)}
            >
              コピー
            </Button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .assist-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .assist-row {
    justify-content: space-between;
    align-items: center;
    padding: var(--aq-space-2);
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .assist-thumb {
    flex-shrink: 0;
    inline-size: 2.5rem;
    block-size: 2.5rem;
    object-fit: cover;
    border-radius: var(--aq-radius-xs);
  }

  .assist-name {
    flex: 1 1 8rem;
    min-inline-size: 0;
    font-size: 0.78rem;
  }

  .save-link {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.65rem;
    font-size: 0.8rem;
    font-weight: 600;
    text-decoration: none;
    color: var(--on-surface);
    background-color: var(--surface);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-full);
  }

  .save-link:hover {
    background-color: var(--surface-container-high);
  }
</style>
