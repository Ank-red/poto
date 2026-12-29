<script lang="ts">
  import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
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
    if (busy) {
      return;
    }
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
      // 共有メニューで画像を渡せない端末では、投稿画面を開いて画像の保存・コピーを案内する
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
      // クリップボードへ画像を書き込めるのは PNG のみの環境が多いため PNG に揃える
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

<div class="x-share poto-stack">
  <nav class="wrap tiny-space">
    <button type="button" class="small" disabled={busy} onclick={handleShare}>
      <i aria-hidden="true">share</i>
      <span>X で共有</span>
    </button>
    {#if safeIntentUrl}
      <button type="button" class="border small" onclick={openIntent}>
        <i aria-hidden="true">open_in_new</i>
        <span>投稿画面を開く</span>
      </button>
    {/if}
    {#if text.trim().length > 0}
      <button type="button" class="transparent small" onclick={copyText}>
        <i aria-hidden="true">content_copy</i>
        <span>本文をコピー</span>
      </button>
    {/if}
    {#if files.length > 0 && !showAssist}
      <button type="button" class="transparent small" onclick={openAssist}>
        <i aria-hidden="true">image</i>
        <span>画像を保存・コピー</span>
      </button>
    {/if}
  </nav>

  {#if status}
    <p class="result-note" role="status">{status}</p>
  {/if}

  {#if showAssist && assistItems.length > 0}
    <ul class="list border" aria-label="X に添付する画像">
      {#each assistItems as item (item.url)}
        <li>
          <img class="small-width small-height" src={item.url} alt="" />
          <div class="max">{item.file.name}</div>
          <a
            class="button transparent small"
            href={item.url}
            download={item.file.name}
          >
            <i aria-hidden="true">download</i>
            <span>保存</span>
          </a>
          <button
            type="button"
            class="transparent small"
            onclick={() => copyImage(item)}
          >
            <i aria-hidden="true">content_copy</i>
            <span>コピー</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
