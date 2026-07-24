import type { HastHandle, MdastHandle } from "../wasm/daifuku.d.ts";
import type {
  ExtendedMdastNodes,
  MdastInlineMath,
  MdastMath,
  MdastSubscript,
  MdastSuperscript,
  MdastToml,
  MdastYaml,
  Raw,
} from "./mdast-to-hast.ts";

import {
  add_syntax,
  get_code_languages,
  has_syntax,
  hast_to_html,
  hast_to_text,
  markdown_to_mdast,
  mdast_to_hast,
} from "../wasm/daifuku.js";
import { materializeHastTree, materializeMdastTree } from "./arena-reader.ts";
import { mdastToHast } from "./mdast-to-hast.ts";
import {
  highlightCodeBlocks as _highlightCodeBlocksAsync,
} from "./highlight.ts";
export type { HighlightCodeBlocksOptions, SyntaxLoader } from "./highlight.ts";

// satteri-pulldown-cmark の Options bitflags。markdown_to_mdast の第2引数に OR で渡す。
const ParseOptions = {
  TABLES: 1 << 1,
  FOOTNOTES: 1 << 2,
  STRIKETHROUGH: 1 << 3,
  TASKLISTS: 1 << 4,
  SMART_PUNCTUATION: 1 << 5,
  HEADING_ATTRIBUTES: 1 << 6,
  YAML_METADATA: 1 << 7,
  PLUS_METADATA: 1 << 8,
  MATH: 1 << 10,
  GFM: 1 << 11,
  DEFINITION_LIST: 1 << 12,
  SUPERSCRIPT: 1 << 13,
  SUBSCRIPT: 1 << 14,
  WIKILINKS: 1 << 15,
  DIRECTIVE: 1 << 16,
  MDX: 1 << 17,
  SMART_QUOTES: 1 << 18,
  SMART_DASHES: 1 << 19,
  SMART_ELLIPSES: 1 << 20,
  GITHUB_ALERTS: 1 << 21,
  MATH_SINGLE_DOLLAR: 1 << 22,
  MATH_MULTI_DOLLAR: 1 << 23,
} as const;

/**
 * Extensions to enable when parsing Markdown.
 * Pass `true` to enable an entire feature group, or an object to enable individual options.
 * All extensions are disabled by default; only CommonMark is processed.
 */
export interface Options {
  /** Smart quotes, dashes, and ellipsis conversion. Pass `true` to enable all. */
  smartPunctuation?: boolean | {
    smartQuotes?: boolean;
    smartDashes?: boolean;
    smartEllipses?: boolean;
  };
  /** Enable `{#id .class}` heading attribute syntax. */
  headingAttributes?: boolean;
  /** Enable YAML / TOML front matter parsing. */
  frontmatter?: boolean | {
    yamlMetadata?: boolean;
    plusMetadata?: boolean;
  };
  /** Enable `$...$` / `$$...$$` math blocks. */
  math?: boolean | {
    mathSingleDollar?: boolean;
    mathMultiDollar?: boolean;
  };
  /** Enable GFM extensions: tables, footnotes, strikethrough, and task lists. */
  gfm?: boolean | {
    tables?: boolean;
    footnotes?: boolean;
    strikethrough?: boolean;
    tasklists?: boolean;
  };
  /** Enable definition lists (`term\n:  definition`). */
  definitionList?: boolean;
  /** Enable superscript via `^text^`. */
  superscript?: boolean;
  /** Enable subscript via `~text~`. */
  subscript?: boolean;
  /** Enable WikiLinks via `[[page name]]`. */
  wikilinks?: boolean;
  /** Enable generic directives via `::: directive`. */
  directive?: boolean;
  /** Enable MDX syntax (JSX and ES import/export). */
  mdx?: boolean;
  /** Enable GitHub Alerts (`> [!NOTE]`, etc.). */
  githubAlerts?: boolean;
}

/**
 * Parse a Markdown string and return an MDAST handle.
 * The handle must be released with a `using` declaration or an explicit `.free()` call.
 */
export function markdownToMdast(
  source: string,
  options?: Options,
): MdastHandle {
  let opts = 0;
  if (options?.smartPunctuation === true) {
    opts |= ParseOptions.SMART_PUNCTUATION;
  } else if (options?.smartPunctuation) {
    if (options.smartPunctuation.smartQuotes) {
      opts |= ParseOptions.SMART_QUOTES;
    }
    if (options.smartPunctuation.smartDashes) {
      opts |= ParseOptions.SMART_DASHES;
    }
    if (options.smartPunctuation.smartEllipses) {
      opts |= ParseOptions.SMART_ELLIPSES;
    }
  }
  if (options?.headingAttributes) opts |= ParseOptions.HEADING_ATTRIBUTES;
  if (options?.frontmatter) {
    if (options.frontmatter === true || options.frontmatter.yamlMetadata) {
      opts |= ParseOptions.YAML_METADATA;
    }
    if (options.frontmatter === true || options.frontmatter.plusMetadata) {
      opts |= ParseOptions.PLUS_METADATA;
    }
  }
  if (options?.math) {
    if (options.math === true) opts |= ParseOptions.MATH;
    if (options.math === true || options.math.mathSingleDollar) {
      opts |= ParseOptions.MATH_SINGLE_DOLLAR;
    }
    if (options.math === true || options.math.mathMultiDollar) {
      opts |= ParseOptions.MATH_MULTI_DOLLAR;
    }
  }
  if (options?.gfm) {
    if (options.gfm === true) opts |= ParseOptions.GFM;
    if (options.gfm === true || options.gfm.tables) {
      opts |= ParseOptions.TABLES;
    }
    if (options.gfm === true || options.gfm.footnotes) {
      opts |= ParseOptions.FOOTNOTES;
    }
    if (options.gfm === true || options.gfm.strikethrough) {
      opts |= ParseOptions.STRIKETHROUGH;
    }
    if (options.gfm === true || options.gfm.tasklists) {
      opts |= ParseOptions.TASKLISTS;
    }
  }
  if (options?.definitionList) opts |= ParseOptions.DEFINITION_LIST;
  if (options?.superscript) opts |= ParseOptions.SUPERSCRIPT;
  if (options?.subscript) opts |= ParseOptions.SUBSCRIPT;
  if (options?.wikilinks) opts |= ParseOptions.WIKILINKS;
  if (options?.directive) opts |= ParseOptions.DIRECTIVE;
  if (options?.mdx) opts |= ParseOptions.MDX;

  if (options?.githubAlerts) opts |= ParseOptions.GITHUB_ALERTS;

  return markdown_to_mdast(source, opts);
}

export {
  /**
   * Apply syntax highlighting to all code blocks in an MDAST handle.
   * Syntax files are fetched on demand from the `syntaxes/` directory (or via a
   * custom loader) and registered once per language per session.
   * Insert between `markdownToMdast` and `mdastHandleToHastHandle`.
   */
  _highlightCodeBlocksAsync as highlightCodeBlocks,
  /** Register a `.sublime-syntax` YAML string into the active syntax set. */
  add_syntax as addSyntax,
  /** Return unique language tokens from all code blocks as a JSON array string. */
  get_code_languages as getCodeLanguages,
  /** Return true if a syntax for the given token is already loaded. */
  has_syntax as hasSyntax,
  /** Serialize a HAST handle to an HTML string. */
  hast_to_html as hastHandleToHtml,
  /** Extract plain text content from a HAST handle. */
  hast_to_text as hastHandleToText,
  /** Deserialize a HAST binary buffer into an `h.Root` object. */
  materializeHastTree,
  /** Deserialize an MDAST binary buffer into an `md.Root` object. */
  materializeMdastTree,
  /** Convert an MDAST handle into a HAST handle. */
  mdast_to_hast as mdastHandleToHastHandle,
  /** Convert a JS MDAST object into a JS HAST object. */
  mdastToHast,
};

export type {
  ExtendedMdastNodes,
  HastHandle,
  MdastHandle,
  MdastInlineMath,
  MdastMath,
  MdastSubscript,
  MdastSuperscript,
  MdastToml,
  MdastYaml,
  Raw,
};

/* for deno and web */

import _init from "../wasm/daifuku.js";

/** Initialize the WASM module. Must be awaited once before calling any other function. */
export function init(
  ...args: Parameters<typeof _init>
): ReturnType<typeof _init> {
  return _init(...args);
}
