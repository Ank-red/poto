import { flushSync } from "svelte";

interface ViewTransitionDocument {
  startViewTransition?: (update: () => void) => unknown;
}

/**
 * 画面の切り替えを View Transitions API で滑らかに表示する。
 * 非対応ブラウザ・動きを減らす設定（OS の `prefers-reduced-motion` またはアプリ設定）の場合は、
 * アニメーションなしでそのまま切り替える。
 * @param update 画面状態を書き換える処理
 * @param options.reduceMotion アプリ設定で動きを減らしている場合は `true`
 */
export function runViewTransition(
  update: () => void,
  options?: { reduceMotion?: boolean },
): void {
  const doc =
    typeof document === "undefined"
      ? undefined
      : (document as unknown as ViewTransitionDocument);
  const prefersReducedMotion =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (
    !doc ||
    typeof doc.startViewTransition !== "function" ||
    prefersReducedMotion ||
    options?.reduceMotion
  ) {
    update();
    return;
  }

  // 新しい画面の DOM を確定させてからスナップショットを取らせる
  doc.startViewTransition(() => {
    update();
    flushSync();
  });
}
