import { test } from "node:test";
import assert from "node:assert/strict";
import { commonmark } from "commonmark.json";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import {
  hastHandleToHtml,
  markdownToHtml,
  markdownToMdast,
  materializeMdastTree,
  mdastHandleToHastHandle,
  mdastToHast,
  type Options,
} from "../js/mod.ts";

/** Ignore differences in how the same HTML is written, such as `<br />` and `<br>`. */
function normalize(html: string): string {
  return toHtml(fromHtml(html.trim(), { fragment: true }));
}

function viaRust(source: string, options?: Options): string {
  using mdast = markdownToMdast(source, options);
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

const EXTENSIONS: Options = {
  gfm: true,
  math: true,
  frontmatter: true,
  headingAttributes: true,
  definitionList: true,
  superscript: true,
  wikilinks: true,
  directive: true,
  githubAlerts: true,
  smartPunctuation: true,
};

const EXTENSION_SOURCE = `---
title: t
---

# "h" -- x {#id .c}

| a | b |
|:-:|---|
| ~~d~~ | https://example.com |

- [x] 日本語 😀[^n]

[^n]: note

> [!NOTE]
> alert

term
: definition

$x^2$ y^2^ [[page]] :t[z]{.k}

$$
y
$$

:::note
hi
:::
`;

for (const [name, options] of Object.entries({ なし: {}, 有効: EXTENSIONS })) {
  test(`markdownToHtml は段階ごとの変換と同じ HTML を返す: 拡張${name}`, () => {
    const sources = [...commonmark.map((c) => c.markdown), EXTENSION_SOURCE];
    for (const source of sources) {
      assert.equal(markdownToHtml(source, options), viaRust(source, options));
    }
  });
}
