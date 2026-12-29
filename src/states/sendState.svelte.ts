import type { SendPayload } from "../core/appVmTypes.ts";
export type { SendPayload };

/** 汎用入力コンポーネント (`Send.svelte`) が受け取る Props 定義。 */
export interface SendProps {
  /** 最大添付可能件数（デフォルト: 20） */
  maxFiles?: number;
  /** 入力・添付・送信を一括無効化するフラグ */
  disabled?: boolean;
  /** 初期表示する本文テキスト */
  initialText?: string;
  /** 初期表示する添付ファイル一覧 */
  initialFiles?: File[];
  /** 本文または添付の変更時に呼ばれる下書き更新コールバック */
  onDraftChange?: (payload: SendPayload) => void;
  /** 送信ボタンまたは Ctrl/Cmd+Enter 押下時に呼ばれるコールバック */
  onSubmit: (payload: SendPayload) => void | Promise<void>;
}

/** 添付プレビュー表示用のアイテム情報 */
export interface AttachmentItem {
  /** UI描画用の一意キー */
  id: string;
  /** 添付された原本 File（AVIF含む・無変換） */
  file: File;
  /** `URL.createObjectURL` で生成したプレビューURL */
  previewUrl: string;
  /** 動画ファイルかどうか */
  isVideo: boolean;
  /** AVIF画像かどうか */
  isAvif: boolean;
  /** バッジ表示用の形式ラベル（例: `AVIF`, `PNG`, `VIDEO`） */
  formatLabel: string;
  /** 人間向けに整形したファイルサイズ表示（例: `142.3 KB`） */
  sizeLabel: string;
}

/** `SendState` 初期化・同期オプション */
export interface SendStateOptions {
  /** 最大添付件数 */
  maxFiles: number;
  /** 無効化状態 */
  disabled: boolean;
  /** 初期本文 */
  initialText?: string;
  /** 初期添付ファイル一覧 */
  initialFiles?: File[];
  /** 下書き変更ハンドラ */
  onDraftChange?: (payload: SendPayload) => void;
  /** 送信ハンドラ */
  onSubmit: (payload: SendPayload) => void | Promise<void>;
}

function isAvifFile(file: File): boolean {
  return (
    file.type.toLowerCase() === "image/avif" ||
    file.name.toLowerCase().endsWith(".avif")
  );
}

function isVideoFile(file: File): boolean {
  if (file.type.toLowerCase().startsWith("video/")) {
    return true;
  }
  return /\.(mp4|webm|mov|m4v)$/i.test(file.name);
}

function isSvgFile(file: File): boolean {
  return (
    file.type.toLowerCase().includes("svg") ||
    /\.svgz?$/i.test(file.name.trim())
  );
}

function isAcceptedMedia(file: File): boolean {
  if (isSvgFile(file)) {
    return false;
  }
  if (isAvifFile(file) || isVideoFile(file)) {
    return true;
  }
  const lowerType = file.type.toLowerCase();
  if (lowerType.startsWith("image/")) {
    return true;
  }
  return /\.(avif|webp|png|jpe?g|gif)$/i.test(file.name);
}

function getFormatLabel(file: File): string {
  if (isAvifFile(file)) {
    return "AVIF";
  }
  if (isVideoFile(file)) {
    return "VIDEO";
  }
  const ext = file.name.split(".").pop()?.trim().toUpperCase();
  if (ext && ext.length <= 5) {
    return ext;
  }
  const subtype = file.type.split("/")[1]?.toUpperCase();
  return subtype || "FILE";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * `Send.svelte` 専用のリアクティブ状態・イベントハンドラを管理するクラス。 `src/core/`（SNS API / Gemini API
 * / IndexedDB）へ一切依存せず、純粋な入力UIロジックのみを担う。
 */
export class SendState {
  /** 入力中の本文テキスト */
  text = $state<string>("");

  /** 添付プレビューアイテム一覧 */
  items = $state<AttachmentItem[]>([]);

  /** ドラッグ＆ドロップ中のハイライト表示フラグ */
  isDragging = $state<boolean>(false);

  /** 上限超過や非対応形式ドロップ時の案内メッセージ */
  limitNotice = $state<string>("");

  /** 最大添付可能件数 */
  maxFiles = $state<number>(20);

  /** フォーム無効化状態 */
  disabled = $state<boolean>(false);

  /** 拡大プレビューモーダルで表示中の添付アイテムID */
  previewItemId = $state<string | null>(null);

  /** 送信ボタンを有効にできるか */
  readonly canSubmit = $derived(
    !this.disabled && (this.text.trim().length > 0 || this.items.length > 0),
  );

  /** あと何件添付できるか */
  readonly remainingSlots = $derived(
    Math.max(0, this.maxFiles - this.items.length),
  );

  /** 1件以上添付されているか */
  readonly hasAttachments = $derived(this.items.length > 0);

  /** すべて外すボタンを表示するか（2件以上添付時） */
  readonly canClearAll = $derived(this.items.length > 1);

  /** 現在の文字数 */
  readonly charCount = $derived(this.text.length);

  /** 現在の添付件数 */
  readonly attachmentCount = $derived(this.items.length);

  /** 拡大プレビュー表示中のアイテム */
  readonly previewItem = $derived.by<AttachmentItem | null>(() => {
    if (!this.previewItemId) {
      return null;
    }
    return this.items.find((item) => item.id === this.previewItemId) ?? null;
  });

  /** 拡大プレビュー表示中のインデックス（0始まり、未表示時は -1） */
  readonly previewIndex = $derived.by<number>(() => {
    if (!this.previewItemId) {
      return -1;
    }
    return this.items.findIndex((item) => item.id === this.previewItemId);
  });

  private itemSequence = 0;
  private dragDepth = 0;
  private readonly minTextareaHeight = 128;
  private readonly maxTextareaHeight = 380;
  private onDraftChangeCallback?: (payload: SendPayload) => void;
  private onSubmitCallback: (payload: SendPayload) => void | Promise<void>;

  constructor(options: SendStateOptions) {
    this.maxFiles = options.maxFiles;
    this.disabled = options.disabled;
    this.onDraftChangeCallback = options.onDraftChange;
    this.onSubmitCallback = options.onSubmit;
    this.text = options.initialText ?? "";
    this.items = (options.initialFiles ?? [])
      .slice(0, this.maxFiles)
      .map((file) => this.createAttachmentItem(file));
  }

  /**
   * 親コンポーネントから渡されるリアクティブな Props（`maxFiles`, `disabled`, コールバック）を同期する。
   *
   * @param options 最新の Props 値
   */
  syncProps(options: {
    maxFiles: number;
    disabled: boolean;
    onDraftChange?: (payload: SendPayload) => void;
    onSubmit: (payload: SendPayload) => void | Promise<void>;
  }): void {
    this.maxFiles = options.maxFiles;
    this.disabled = options.disabled;
    this.onDraftChangeCallback = options.onDraftChange;
    this.onSubmitCallback = options.onSubmit;
  }

  /**
   * テキストエリアの高さを内容量に応じて自動調整する。
   *
   * @param element 対象の `<textarea>` 要素
   */
  resizeTextarea(element: HTMLTextAreaElement | null): void {
    if (!element) {
      return;
    }
    element.style.height = "auto";
    const nextHeight = Math.min(
      Math.max(element.scrollHeight, this.minTextareaHeight),
      this.maxTextareaHeight,
    );
    element.style.height = `${nextHeight}px`;
  }

  /** `<textarea>` 入力時のハンドラ。本文を更新し下書きコールバックへ通知する。 */
  handleTextInput = (event: Event): void => {
    const target = event.currentTarget as HTMLTextAreaElement;
    this.text = target.value;
    this.limitNotice = "";
    this.emitDraftChange();
  };

  /** ファイル選択ダイアログ確定時のハンドラ。選択ファイルを添付リストへ追加する。 */
  handleFileInputChange = (event: Event): void => {
    const input = event.currentTarget as HTMLInputElement;
    const selected = input.files ? Array.from(input.files) : [];
    this.addFiles(selected);
    input.value = "";
  };

  /** クリップボード貼り付け時のハンドラ。画像・動画が含まれていれば添付する。 */
  handlePaste = (event: ClipboardEvent): void => {
    if (this.disabled || !event.clipboardData) {
      return;
    }

    const pastedFiles: File[] = [];
    for (const item of Array.from(event.clipboardData.items)) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          pastedFiles.push(file);
        }
      }
    }

    if (pastedFiles.length > 0) {
      event.preventDefault();
      this.addFiles(pastedFiles);
    }
  };

  /** ファイルドラッグ開始時のハンドラ。入れ子要素のちらつきを防ぐため深度カウンタで管理する。 */
  handleDragEnter = (event: DragEvent): void => {
    if (this.disabled) {
      return;
    }
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      this.dragDepth += 1;
      this.isDragging = true;
    }
  };

  /** ファイルドラッグ継続時のハンドラ。ドロップ受け入れを許可する。 */
  handleDragOver = (event: DragEvent): void => {
    if (this.disabled) {
      return;
    }
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };

  /** ファイルドラッグ離脱時のハンドラ。 */
  handleDragLeave = (event: DragEvent): void => {
    if (this.disabled) {
      return;
    }
    if (event.dataTransfer?.types.includes("Files")) {
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) {
        this.isDragging = false;
      }
    }
  };

  /** ファイルドロップ時のハンドラ。ドロップされたメディアを添付する。 */
  handleDrop = (event: DragEvent): void => {
    event.preventDefault();
    this.dragDepth = 0;
    this.isDragging = false;

    if (this.disabled || !event.dataTransfer?.files) {
      return;
    }

    this.addFiles(Array.from(event.dataTransfer.files));
  };

  /** キーボード操作ハンドラ。IME変換中でない `Ctrl+Enter` / `Cmd+Enter` で送信を実行する。 */
  handleKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      this.triggerSubmit();
    }
  };

  /** 現在の本文と添付ファイル一覧を `onSubmit` コールバックへ引き渡す。 */
  triggerSubmit = (): void => {
    if (!this.canSubmit) {
      return;
    }
    void this.onSubmitCallback({
      text: this.text,
      files: this.items.map((item) => item.file),
    });
  };

  /**
   * 指定IDの添付ファイルを1件削除し、関連する Object URL を即座に解放する。
   *
   * @param id 削除対象のアイテムID
   */
  removeAttachment = (id: string): void => {
    if (this.disabled) {
      return;
    }

    const target = this.items.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }

    if (this.previewItemId === id) {
      this.previewItemId = null;
    }

    this.items = this.items.filter((item) => item.id !== id);
    this.limitNotice = "";
    this.emitDraftChange();
  };

  /**
   * 指定IDの添付ファイルを前後へ1つ移動し、添付順序を変更する。
   *
   * @param id 移動対象のアイテムID
   * @param direction `-1` で前へ、`1` で後ろへ移動
   */
  moveAttachment = (id: string, direction: -1 | 1): void => {
    if (this.disabled) {
      return;
    }

    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) {
      return;
    }

    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= this.items.length) {
      return;
    }

    const reordered = [...this.items];
    const [moved] = reordered.splice(index, 1);
    if (!moved) {
      return;
    }
    reordered.splice(nextIndex, 0, moved);
    this.items = reordered;
    this.emitDraftChange();
  };

  /**
   * 指定IDの添付ファイルを拡大プレビューモーダルで開く。
   *
   * @param id 表示対象のアイテムID
   */
  openPreview = (id: string): void => {
    this.previewItemId = id;
  };

  /** 拡大プレビューモーダルを閉じる。 */
  closePreview = (): void => {
    this.previewItemId = null;
  };

  /**
   * 拡大プレビュー表示中に前後の添付ファイルへ切り替える。
   *
   * @param delta `-1` で前へ、`1` で次へ移動
   */
  stepPreview = (delta: -1 | 1): void => {
    const currentIndex = this.previewIndex;
    if (currentIndex === -1 || this.items.length <= 1) {
      return;
    }
    const nextIndex =
      (currentIndex + delta + this.items.length) % this.items.length;
    const nextItem = this.items[nextIndex];
    if (nextItem) {
      this.previewItemId = nextItem.id;
    }
  };

  /** すべての添付ファイルを解除し、生成済み Object URL を一括解放する。 */
  clearAttachments = (): void => {
    if (this.disabled || this.items.length === 0) {
      return;
    }

    for (const item of this.items) {
      URL.revokeObjectURL(item.previewUrl);
    }

    this.items = [];
    this.previewItemId = null;
    this.limitNotice = "";
    this.emitDraftChange();
  };

  /** コンポーネント破棄時に呼び出し、残存するすべての Object URL を確実に解放する。 */
  destroy = (): void => {
    for (const item of this.items) {
      URL.revokeObjectURL(item.previewUrl);
    }
  };

  private createAttachmentItem(file: File): AttachmentItem {
    this.itemSequence += 1;
    return {
      id: `att-${this.itemSequence}-${file.lastModified}-${file.size}`,
      file,
      previewUrl: URL.createObjectURL(file),
      isVideo: isVideoFile(file),
      isAvif: isAvifFile(file),
      formatLabel: getFormatLabel(file),
      sizeLabel: formatBytes(file.size),
    };
  }

  private addFiles(incoming: File[]): void {
    if (this.disabled || incoming.length === 0) {
      return;
    }

    const hasSvg = incoming.some((file) => isSvgFile(file));
    const mediaFiles = incoming.filter((file) => isAcceptedMedia(file));
    if (mediaFiles.length === 0) {
      this.limitNotice = hasSvg
        ? "SVG 画像はセキュリティおよび変換非対応のため添付できません（PNG / JPEG / WebP / AVIF / 動画をご利用ください）。"
        : "画像（AVIF含む）または動画ファイルのみ添付できます。";
      return;
    }

    const available = Math.max(0, this.maxFiles - this.items.length);
    if (available === 0) {
      this.limitNotice = `添付は最大 ${this.maxFiles} 件までです。`;
      return;
    }

    const accepted = mediaFiles.slice(0, available);
    const skippedCount = mediaFiles.length - accepted.length;

    this.items = [
      ...this.items,
      ...accepted.map((file) => this.createAttachmentItem(file)),
    ];
    this.limitNotice =
      skippedCount > 0
        ? `上限（${this.maxFiles}件）を超えた ${skippedCount} 件は追加されませんでした。`
        : "";

    this.emitDraftChange();
  }

  private emitDraftChange(): void {
    this.onDraftChangeCallback?.({
      text: this.text,
      files: this.items.map((item) => item.file),
    });
  }
}
