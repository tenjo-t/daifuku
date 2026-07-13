import type { HastHandle, MdastHandle } from "./pkg/daifuku.d.ts";

import init, {
  hast_to_html,
  hast_to_text,
  markdown_to_mdast,
  mdast_to_hast,
} from "./pkg/daifuku.js";
import { materializeHastTree, materializeMdastTree } from "./arena-reader.ts";
import { mdastToHast } from "./mdast-to-hast.ts";

/** satteri-pulldown-cmark の Options bitflags。markdown_to_mdast の第2引数に OR で渡す。 */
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

export interface Options {
  smartPunctuation?: boolean | {
    smartQuotes?: boolean;
    smartDashes?: boolean;
    smartEllipses?: boolean;
  };
  headingAttributes?: boolean;
  frontmatter?: boolean | {
    yamlMetadata?: boolean;
    plusMetadata?: boolean;
  };
  math?: boolean | {
    mathSingleDollar?: boolean;
    mathMultiDollar?: boolean;
  };
  gfm?: boolean | {
    tables?: boolean;
    footnotes?: boolean;
    strikethrough?: boolean;
    tasklists?: boolean;
  };
  definitionList?: boolean;
  superscript?: boolean;
  subscript?: boolean;
  wikilinks?: boolean;
  directive?: boolean;
  mdx?: boolean;
  githubAlerts?: boolean;
}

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
  hast_to_html,
  hast_to_text,
  init,
  materializeHastTree,
  materializeMdastTree,
  mdast_to_hast,
  mdastToHast,
};

export type { HastHandle, MdastHandle };
