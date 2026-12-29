const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * 指定コンテナ内でキーボードフォーカス可能な要素一覧を DOM 順で取得する。
 *
 * @param container 探索対象のルート要素
 */
function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => {
    if (el.hasAttribute("disabled") || el.closest("[inert]")) {
      return false;
    }
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  });
}

/**
 * モーダルダイアログ開放時のアクセシビリティ制御（開時フォーカス移動・Tab フォーカストラップ・閉時フォーカス復帰）を有効化する。
 *
 * @param dialogEl 対象の `<dialog>` 要素
 * @returns モーダル閉鎖時に呼び出すクリーンアップ関数
 */
export function activateModalFocus(dialogEl: HTMLElement): () => void {
  const previousFocused =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  let cancelled = false;

  const focusInitialElement = (): void => {
    if (cancelled || dialogEl.inert) {
      return;
    }
    const focusables = getFocusableElements(dialogEl);
    const target = focusables[0] ?? dialogEl;
    target.focus({ preventScroll: true });
  };

  const frameId = requestAnimationFrame(focusInitialElement);

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Tab" || dialogEl.inert) {
      return;
    }

    const focusables = getFocusableElements(dialogEl);
    if (focusables.length === 0) {
      event.preventDefault();
      dialogEl.focus({ preventScroll: true });
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!active || active === first || !dialogEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !dialogEl.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener("keydown", handleKeyDown);

  return () => {
    cancelled = true;
    cancelAnimationFrame(frameId);
    document.removeEventListener("keydown", handleKeyDown);

    if (previousFocused?.isConnected) {
      requestAnimationFrame(() => {
        if (
          previousFocused.isConnected &&
          !previousFocused.closest("[inert]")
        ) {
          previousFocused.focus({ preventScroll: true });
        }
      });
    }
  };
}
