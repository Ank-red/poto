import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

/** @type {import('@sveltejs/vite-plugin-svelte').SvelteConfig} */
export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    warningFilter: (w) =>
      w.code !== "class_directive_deprecated" &&
      w.code !== "const_tag_deprecated",
  },
};
