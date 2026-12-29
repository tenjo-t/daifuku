import assert from "node:assert/strict";
import {
  markdownToMdast,
  materializeHastTree,
  materializeMdastTree,
  mdastHandleToHastHandle,
  mdastToHast,
  type Options,
} from "../js/mod.ts";
import {
  type Features,
  markdownToHast as satteriHast,
  markdownToMdast as satteriMdast,
} from "satteri";

function createSatteriFeatures(opts?: Options): Features {
  // daifuku のデフォルトは CommonMark (GFM 無効)。satteri はデフォルトで GFM 有効なので
  // 明示的に gfm:false をベースラインとして設定する。
  const features: Features = { gfm: false, frontmatter: false };

  if (!opts) return features;
  if (opts.gfm != null && opts.gfm !== false) features.gfm = true;
  if (opts.frontmatter != null && opts.frontmatter !== false) {
    features.frontmatter = true;
  }
  if (opts.math != null && opts.math !== false) features.math = true;
  if (opts.headingAttributes) features.headingAttributes = true;
  if (opts.directive) features.directive = true;
  if (opts.superscript) features.superscript = true;
  if (opts.subscript) features.subscript = true;
  if (opts.wikilinks) features.wikilinks = true;
  if (opts.smartPunctuation != null && opts.smartPunctuation !== false) {
    features.smartPunctuation = true;
  }

  return features;
}

export function assertMdastHandleMatch(
  src: string,
  opts?: Options,
): void {
  using mdast = markdownToMdast(src, opts);
  const actual = materializeMdastTree(mdast.to_buffer());
  const expected = satteriMdast(src, { features: createSatteriFeatures(opts) });
  assert.deepEqual(actual, expected);
}

export function assertHastHandleMatch(src: string, opts?: Options): void {
  using mdast = markdownToMdast(src, opts);
  using hast = mdastHandleToHastHandle(mdast);
  const actual = materializeHastTree(hast.to_buffer());
  const expected = satteriHast(src, { features: createSatteriFeatures(opts) });
  assert.deepEqual(actual, expected);
}

export function assertHastJsMatch(src: string, opts?: Options): void {
  using mdast = markdownToMdast(src, opts);
  const mdastJs = materializeMdastTree(mdast.to_buffer());
  const actual = mdastToHast(mdastJs);
  const expected = satteriHast(src, { features: createSatteriFeatures(opts) });
  assert.deepEqual(actual, expected);
}
