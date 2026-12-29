import { test } from "node:test";
import assert from "node:assert/strict";
import { commonmark } from "commonmark.json";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import {
  hastHandleToHtml,
  markdownToMdast,
  materializeMdastTree,
  mdastHandleToHastHandle,
  mdastToHast,
} from "../js/mod.ts";

/** Ignore differences in how the same HTML is written, such as `<br />` and `<br>`. */
function normalize(html: string): string {
  return toHtml(fromHtml(html.trim(), { fragment: true }));
}

function viaRust(source: string): string {
  using mdast = markdownToMdast(source);
  using hast = mdastHandleToHastHandle(mdast);
  return hastHandleToHtml(hast);
}

function viaJs(source: string): string {
  using mdast = markdownToMdast(source);
  const hast = mdastToHast(materializeMdastTree(mdast.to_buffer()));
  return toHtml(hast, { allowDangerousHtml: true });
}

test("CommonMark spec: 全例を読み込めている", () => {
  assert.equal(commonmark.length, 652);
});

for (const [name, render] of Object.entries({ viaRust, viaJs })) {
  test(`CommonMark spec: ${name}`, () => {
    const failures = commonmark
      .map(({ section, markdown, html }) => ({
        section,
        markdown,
        actual: normalize(render(markdown)),
        expected: normalize(html),
      }))
      .filter(({ actual, expected }) => actual !== expected);
    assert.deepEqual(failures, []);
  });
}
