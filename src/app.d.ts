/// <reference types="svelte" />
/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

import type { ReadmeTocItem } from "@ankred/toolkit-dev/readme";
import type {} from "beercss";

declare global {
  const __APP_TITLE__: string;
  const __APP_VERSION__: string;
  const __APP_HOMEPAGE__: string;
  const __APP_DESCRIPTION__: string;
  const __APP_AUTHOR_NAME__: string;
  const __APP_AUTHOR_URL__: string;
  const __APP_REPOSITORY_URL__: string;
  const __APP_REPOSITORY_NAME__: string;
  const __APP_LICENSE__: string;
  const __APP_CHANGELOG__: unknown[];
  const __APP_README_HTML__: string;
  const __APP_README_TOC__: ReadmeTocItem[];
}
