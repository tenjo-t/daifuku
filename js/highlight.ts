import type { MdastHandle } from "../wasm/daifuku.js";
import {
  add_syntax,
  get_code_languages,
  has_syntax,
  highlight_code_blocks,
} from "../wasm/daifuku.js";

// Default syntax base URL: syntaxes/ directory next to this package root
const DEFAULT_SYNTAXES_URL = new URL("../syntaxes/", import.meta.url);

let manifestCache: Record<string, string> | null = null;

async function loadManifest(base: URL): Promise<Record<string, string>> {
  if (manifestCache) return manifestCache;
  const res = await fetch(new URL("manifest.json", base));
  if (!res.ok) throw new Error(`Failed to load syntax manifest: ${res.status}`);
  manifestCache = await res.json();
  return manifestCache!;
}

/** Tracks in-flight fetches to prevent duplicate loads of the same syntax. */
const loadingCache = new Map<string, Promise<void>>();

async function ensureSyntax(
  lang: string,
  base: URL,
  loader: SyntaxLoader | undefined,
): Promise<void> {
  if (has_syntax(lang)) return;

  const key = lang.toLowerCase();
  if (loadingCache.has(key)) {
    await loadingCache.get(key);
    return;
  }

  const p = (async () => {
    let yaml: string | null = null;
    if (loader) {
      yaml = await loader(lang);
    } else {
      const manifest = await loadManifest(base);
      const relPath = manifest[key];
      if (relPath) {
        const res = await fetch(new URL(relPath, base));
        if (res.ok) yaml = await res.text();
      }
    }
    if (yaml) {
      try {
        add_syntax(yaml);
      } catch {
        // Syntax uses regex features unsupported by fancy-regex; skip silently.
      }
    }
  })();

  loadingCache.set(key, p);
  await p;
}

/**
 * Custom syntax loader.
 * Receives the language token and should return the `.sublime-syntax` YAML string,
 * or `null` if the syntax is not available.
 */
export type SyntaxLoader = (lang: string) => Promise<string | null>;

export interface HighlightCodeBlocksOptions {
  /**
   * Base URL for the `syntaxes/` directory that contains `manifest.json` and the
   * `.sublime-syntax` files. Defaults to the `syntaxes/` directory next to the package root.
   */
  syntaxesUrl?: URL | string;
  /**
   * Override the default file-based loader with a custom function.
   * When provided, `syntaxesUrl` is ignored.
   */
  loader?: SyntaxLoader;
}

/**
 * Apply syntax highlighting to all code blocks in an MDAST handle.
 *
 * Language syntaxes are loaded on demand: for each language found in the document,
 * the corresponding `.sublime-syntax` file is fetched from the `syntaxes/` directory
 * (or via the custom `loader`) and registered once. Subsequent calls for the same
 * language skip the fetch.
 *
 * Returns a new handle where `code` nodes are replaced with `html` nodes containing
 * syntect-highlighted HTML. Insert between `markdownToMdast` and `mdastHandleToHastHandle`.
 */
export async function highlightCodeBlocks(
  handle: MdastHandle,
  options?: HighlightCodeBlocksOptions,
): Promise<MdastHandle> {
  const langs: string[] = JSON.parse(get_code_languages(handle));

  if (langs.length > 0) {
    const base = options?.syntaxesUrl
      ? new URL(options.syntaxesUrl.toString())
      : DEFAULT_SYNTAXES_URL;
    const loader = options?.loader;

    await Promise.all(langs.map((lang) => ensureSyntax(lang, base, loader)));
  }

  return highlight_code_blocks(handle);
}
