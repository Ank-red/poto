/** AppState 向けのターゲットチップ・フィルタ結果・非公開ログ・投稿履歴 ViewModel 生成ヘルパー */
import type {
  FilterViewModel,
  PostHistoryViewModel,
  PrivateLogFilterMode,
  PrivateLogViewModel,
  TargetChipViewModel,
  TargetMeterViewModel,
} from "./appVmTypes.ts";
import { isTargetReady, resolveGroupName } from "./storageSettings.ts";
import { countXWeightedLength } from "./targetX.ts";
import type {
  AiProviderId,
  FilterDecision,
  PostHistoryRecord,
  PostTarget,
  PrivateLogRecord,
  StoredFilterStatus,
} from "./types.ts";

/** ターゲット種別に応じた文字数カウント（X のみウェイト換算） */
function countTargetTextLength(target: PostTarget, text: string): number {
  return target.type === "x" ? countXWeightedLength(text) : text.length;
}

/** フィルタ判定ステータスを表示用短縮ラベルへ変換する */
function formatFilterStatusLabel(status: StoredFilterStatus): string {
  if (status === "pass") return "PASS";
  if (status === "revise") return "REVISE";
  if (status === "drop") return "DROP";
  return "SKIP";
}

/** ISO 日時を年月日＋時分へ整形する */
function formatFullDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** ISO 日時を月日＋時分へ整形する */
function formatShortDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** 現在 URL のクエリパラメータを履歴から除去する */
export function cleanCurrentUrlQuery(): void {
  if (typeof window === "undefined") {
    return;
  }
  const cleanUrl = `${window.location.pathname}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);
}

/** 有効ターゲット別の文字数・添付枚数メーター配列を構築する */
export function buildTargetMeters(
  enabledTargets: readonly PostTarget[],
  draftText: string,
  fileCount: number,
): TargetMeterViewModel[] {
  return enabledTargets.map((target) => {
    const textLength = countTargetTextLength(target, draftText);
    return {
      id: target.id,
      name: target.name,
      groupName: resolveGroupName(target),
      textLength,
      maxTextLength: target.maxTextLength,
      textOver: textLength > target.maxTextLength,
      fileCount,
      maxFiles: target.maxFiles,
      fileOver: fileCount > target.maxFiles,
    };
  });
}

const TARGET_TYPE_LABELS: Record<PostTarget["type"], string> = {
  misskey: "MK",
  mastodon: "MD",
  x: "X",
};

const AI_PROVIDER_LOADING_HEADLINES: Record<AiProviderId, string> = {
  "browser-builtin": "ブラウザ組み込み AI で文面を確認中…",
  "local-gemma": "ローカル LLM（Gemma 4 E2B）で文面を確認中…",
  gemini: "AIフィルタ（gemini-4-helium）で文面を確認中…",
  none: "AIフィルタ（gemini-4-helium）で文面を確認中…",
};

function buildGroupTargetChip(
  groupName: string,
  targets: readonly PostTarget[],
  draft: { text: string; fileCount: number },
): TargetChipViewModel {
  const members = targets.filter(
    (item) => resolveGroupName(item) === groupName,
  );
  const enabledMembers = members.filter((item) => item.enabled);
  const allEnabled = enabledMembers.length === members.length;
  const partial =
    enabledMembers.length > 0 && enabledMembers.length < members.length;

  const fileOver = enabledMembers.some(
    (item) => draft.fileCount > item.maxFiles,
  );
  const textOver = enabledMembers.some(
    (item) => countTargetTextLength(item, draft.text) > item.maxTextLength,
  );
  const incomplete = enabledMembers.some((item) => !isTargetReady(item));

  const parts = [`${members.length}件`];
  if (partial) parts.push(`${enabledMembers.length}件ON`);
  if (fileOver) parts.push("枚数超過");
  if (textOver) parts.push("文字数超過");
  if (incomplete) parts.push("未設定");

  const memberList = members.map((item) => item.name).join(" / ");
  return {
    id: `group:${groupName}`,
    kind: "group",
    name: groupName,
    groupName,
    typeLabel: "GRP",
    showTypeLabel: true,
    metaLabel: parts.join("・"),
    tooltip: `グループ「${groupName}」: ${memberList}（クリックで一括ON/OFF）`,
    enabled: allEnabled,
    partial,
    hasWarning: fileOver || textOver || incomplete,
  };
}

function buildSingleTargetChip(
  target: PostTarget,
  draft: { text: string; fileCount: number },
): TargetChipViewModel {
  const fileOver = target.enabled && draft.fileCount > target.maxFiles;
  const textOver =
    target.enabled &&
    countTargetTextLength(target, draft.text) > target.maxTextLength;
  const incomplete = target.enabled && !isTargetReady(target);

  const parts = [`最大${target.maxFiles}枚`];
  if (target.type === "x") parts.push("共有");
  if (fileOver) parts.push("枚数超過");
  if (textOver) parts.push("文字数超過");
  if (incomplete) parts.push("未設定");

  const typeLabel = TARGET_TYPE_LABELS[target.type];
  const showTypeLabel =
    target.name.trim().toUpperCase() !== typeLabel.toUpperCase();
  const folderNote =
    target.type === "misskey" && target.misskeyFolderId?.trim()
      ? ` / 保存先: ${target.misskeyFolderName?.trim() || target.misskeyFolderId.trim()}`
      : "";

  return {
    id: target.id,
    kind: "target",
    name: target.name,
    typeLabel,
    showTypeLabel,
    metaLabel: parts.join("・"),
    tooltip: `${target.name}（最大${target.maxTextLength}文字 / 最大${target.maxFiles}枚${folderNote}）`,
    enabled: target.enabled,
    partial: false,
    hasWarning: fileOver || textOver || incomplete,
  };
}

/** ターゲットバー表示用のチップ一覧（グループ集約＋単体）を構築する */
export function buildTargetChips(
  targets: readonly PostTarget[],
  draftText: string,
  fileCount: number,
): TargetChipViewModel[] {
  const chips: TargetChipViewModel[] = [];
  const emittedGroups = new Set<string>();
  const draft = { text: draftText, fileCount };

  for (const target of targets) {
    const groupName = resolveGroupName(target);
    if (groupName) {
      if (!emittedGroups.has(groupName)) {
        emittedGroups.add(groupName);
        chips.push(buildGroupTargetChip(groupName, targets, draft));
      }
      continue;
    }
    chips.push(buildSingleTargetChip(target, draft));
  }

  return chips;
}

/** AI 判定結果カードの ViewModel を構築する */
export function buildFilterViewModel(params: {
  originalText: string;
  fileCount: number;
  editableRevisedText: string;
  enabledTargets: readonly PostTarget[];
  isFiltering: boolean;
  isBusy: boolean;
  aiProvider: AiProviderId;
  filterError: string | null;
  filterDecision: FilterDecision | null;
}): FilterViewModel {
  const {
    originalText,
    fileCount,
    editableRevisedText,
    enabledTargets,
    isFiltering,
    isBusy,
    aiProvider,
    filterError,
    filterDecision,
  } = params;
  const revisedLength = editableRevisedText.length;
  const revisedOverTargets = enabledTargets.filter(
    (target) =>
      countTargetTextLength(target, editableRevisedText) > target.maxTextLength,
  );
  const revisedOverLimitLabel =
    revisedOverTargets.length > 0
      ? `${revisedOverTargets.map((t) => `${t.name}(上限${t.maxTextLength})`).join("・")} を超過`
      : "";

  if (isFiltering) {
    return {
      mode: "loading",
      pillLabel: "ANALYZING",
      headline: AI_PROVIDER_LOADING_HEADLINES[aiProvider],
      description: "書いた内容の要点をまとめています。",
      originalText,
      revisedLength,
      revisedOverLimitLabel: "",
      canPostRevised: false,
    };
  }

  if (filterError) {
    return {
      mode: "error",
      pillLabel: "FILTER ERROR",
      headline: "AIフィルタを実行できませんでした",
      description: filterError,
      originalText,
      revisedLength,
      revisedOverLimitLabel: "",
      canPostRevised: false,
    };
  }

  if (!filterDecision) {
    return {
      mode: "hidden",
      pillLabel: "",
      headline: "",
      description: "",
      originalText,
      revisedLength,
      revisedOverLimitLabel: "",
      canPostRevised: false,
    };
  }

  if (filterDecision.status === "pass") {
    return {
      mode: "pass",
      pillLabel: "SUMMARY",
      headline: "言いたいことの要点",
      description: filterDecision.reason,
      originalText,
      revisedLength,
      revisedOverLimitLabel: "",
      canPostRevised: false,
    };
  }

  if (filterDecision.status === "revise") {
    return {
      mode: "revise",
      pillLabel: "REVISE",
      headline: "相手への攻撃になりそうな部分を丸めた案があります",
      description: filterDecision.reason,
      originalText,
      revisedLength,
      revisedOverLimitLabel,
      canPostRevised:
        !isBusy && (editableRevisedText.trim().length > 0 || fileCount > 0),
    };
  }

  return {
    mode: "drop",
    pillLabel: "TUCK OFF",
    headline: "今回は非公開ログへしまっておくのがおすすめです",
    description: filterDecision.reason,
    originalText,
    revisedLength,
    revisedOverLimitLabel: "",
    canPostRevised: false,
  };
}

/** 非公開ログ一覧の検索・種別絞り込み済み ViewModel を構築する */
export function buildPrivateLogItems(
  logs: readonly PrivateLogRecord[],
  queryRaw: string,
  filterMode: PrivateLogFilterMode,
  copiedLogId: string | null,
): PrivateLogViewModel[] {
  const query = queryRaw.trim().toLowerCase();

  return logs
    .filter((record) => {
      if (filterMode !== "all" && record.status !== filterMode) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [record.text, record.reason, record.fileNames.join(" ")]
        .join("\n")
        .toLowerCase();
      return haystack.includes(query);
    })
    .map((record) => ({
      id: record.id,
      text: record.text,
      reason: record.reason,
      isDrop: record.status === "drop",
      statusLabel: record.status === "drop" ? "AI DROP" : "TUCK OFF",
      formattedDate: formatFullDateTime(record.createdAt),
      createdAt: record.createdAt,
      filesSummary: record.fileNames.join(", "),
      isCopied: copiedLogId === record.id,
    }));
}

/** 投稿履歴の表示用 ViewModel 配列を構築する */
export function buildVisibleHistory(
  history: readonly PostHistoryRecord[],
  showAll: boolean,
  copiedHistoryId: string | null,
): PostHistoryViewModel[] {
  const slice = showAll ? history : history.slice(0, 4);

  return slice.map((item) => ({
    id: item.id,
    formattedDate: formatShortDateTime(item.createdAt),
    createdAt: item.createdAt,
    rawText: item.text,
    previewText:
      item.text || `（本文なし / メディア ${item.fileNames.length}件）`,
    isEmptyText: item.text.length === 0,
    filterStatus: item.filterStatus,
    filterStatusLabel: formatFilterStatusLabel(item.filterStatus),
    isCopied: copiedHistoryId === item.id,
    results: item.results,
  }));
}
