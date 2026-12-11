import { afterEach, describe, expect, test } from "bun:test";
import { runViewTransition } from "../src/core/ui/viewTransition";

const globals = globalThis as unknown as {
  document?: unknown;
  matchMedia?: unknown;
};
const originalDocument = globals.document;
const originalMatchMedia = globals.matchMedia;

afterEach(() => {
  globals.document = originalDocument;
  globals.matchMedia = originalMatchMedia;
});

function setup(options: { supported: boolean; reduced: boolean }): {
  calls: number;
} {
  const state = { calls: 0 };
  globals.document = options.supported
    ? {
        startViewTransition: (update: () => void) => {
          state.calls += 1;
          update();
        },
      }
    : {};
  globals.matchMedia = () => ({ matches: options.reduced });
  return state;
}

describe("runViewTransition", () => {
  test("対応ブラウザでは View Transitions API を通して画面を切り替える", () => {
    const state = setup({ supported: true, reduced: false });
    let updated = false;
    runViewTransition(() => {
      updated = true;
    });
    expect(updated).toBe(true);
    expect(state.calls).toBe(1);
  });

  test("非対応ブラウザではアニメーションなしでそのまま切り替える", () => {
    setup({ supported: false, reduced: false });
    let updated = false;
    runViewTransition(() => {
      updated = true;
    });
    expect(updated).toBe(true);
  });

  test("OS またはアプリの「動きを減らす」設定ではアニメーションを使わない", () => {
    const osReduced = setup({ supported: true, reduced: true });
    runViewTransition(() => {});
    expect(osReduced.calls).toBe(0);

    const appReduced = setup({ supported: true, reduced: false });
    let updated = false;
    runViewTransition(
      () => {
        updated = true;
      },
      { reduceMotion: true },
    );
    expect(updated).toBe(true);
    expect(appReduced.calls).toBe(0);
  });
});
