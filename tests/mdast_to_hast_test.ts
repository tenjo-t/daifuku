import { test } from "node:test";
import assert from "node:assert/strict";
import {
  markdownToMdast,
  materializeMdastTree,
  mdastToHast,
  type Options,
} from "../js/mod.ts";
import { toHast } from "mdast-util-to-hast";
import { toHtml } from "hast-util-to-html";
import { assertHastJsMatch as assertHastMatch } from "./utils.ts";

// ---- ヘルパー ----

function parse(md: string, opts?: Options) {
  using m = markdownToMdast(md, opts);
  return materializeMdastTree(m.to_buffer());
}

// function assertHastMatch(md: string, opts?: Options): void {
//   const mdastJs = parse(md, opts);
//   const expected = toHast(mdastJs, { allowDangerousHtml: true });
//   const actual = mdastToHast(mdastJs);
//   assert.deepEqual(actual, expected);
// }

function assertHtmlMatch(md: string, opts?: Options): void {
  const mdastJs = parse(md, opts);
  const expected = toHtml(toHast(mdastJs), { allowDangerousHtml: true });
  const actual = toHtml(mdastToHast(mdastJs), { allowDangerousHtml: true });
  assert.deepEqual(actual, expected);
}

// ---- ブロック要素 ----

test("mdastToHast: root (空文字列)", () => {
  assertHastMatch("");
});

test("mdastToHast: paragraph > text", () => {
  assertHastMatch("Hello world");
});

test("mdastToHast: heading h1〜h3", () => {
  assertHastMatch("# H1\n\n## H2\n\n### H3");
});

test("mdastToHast: thematicBreak", () => {
  assertHastMatch("---");
});

test("mdastToHast: blockquote", () => {
  assertHastMatch("> quoted");
});

test("mdastToHast: unordered tight list", () => {
  assertHastMatch("- alpha\n- beta");
});

test("mdastToHast: ordered list start=1 (属性なし)", () => {
  assertHastMatch("1. one\n2. two");
});

test("mdastToHast: ordered list start=3 (start 属性あり)", () => {
  assertHastMatch("3. three\n4. four");
});

test("mdastToHast: tight listItem は paragraph を剥がす", () => {
  assertHastMatch("- item");
});

test("mdastToHast: loose listItem は paragraph を保持する", () => {
  assertHastMatch("- a\n\n- b");
});

test("mdastToHast: html block → raw ノード", () => {
  assertHastMatch("<div>hello</div>");
});

test("mdastToHast: code block lang あり", () => {
  assertHastMatch("```rust\nfn main() {}\n```");
});

test("mdastToHast: code block lang なし (className なし)", () => {
  assertHastMatch("```\nplain\n```");
});

// ---- インライン要素 ----

test("mdastToHast: emphasis", () => {
  assertHastMatch("*italic*");
});

test("mdastToHast: strong", () => {
  assertHastMatch("**bold**");
});

test("mdastToHast: inlineCode", () => {
  assertHastMatch("use `const`");
});

test("mdastToHast: break (改行)", () => {
  assertHastMatch("line one  \nline two");
});

test("mdastToHast: link url と title", () => {
  assertHastMatch('[text](https://example.com "My Title")');
});

test("mdastToHast: link title なし", () => {
  assertHastMatch("[text](https://example.com)");
});

test("mdastToHast: image src / alt / title", () => {
  assertHastMatch('![alt](https://example.com/img.png "caption")');
});

test("mdastToHast: image title なし", () => {
  assertHastMatch("![alt](https://example.com/img.png)");
});

// ---- 参照解決 ----

test("mdastToHast: linkReference → definition 解決", () => {
  assertHastMatch('[click][ref]\n\n[ref]: https://example.com "Title"');
});

test("mdastToHast: imageReference → definition 解決", () => {
  assertHastMatch("![alt][pic]\n\n[pic]: https://example.com/img.png");
});

test("mdastToHast: definition 自体は出力されない", () => {
  assertHastMatch("[ref]: https://example.com");
});

// ---- mdast-util-to-hast との HTML 一致確認 ----

test("mdastToHast: HTML 出力が mdast-util-to-hast と一致", async (t) => {
  await t.test("見出し+段落+コード", () => {
    assertHtmlMatch(
      '# Title\n\nParagraph with **bold** and *italic*.\n\n```js\nconsole.log("hi")\n```',
    );
  });

  await t.test("リスト+リンク+画像", () => {
    assertHtmlMatch(
      "- [link](https://example.com)\n- ![alt](https://example.com/img.png)\n- `code`",
    );
  });

  await t.test("blockquote+thematicBreak", () => {
    assertHtmlMatch("> A quote with **bold**.\n\n---\n\nAfter break.");
  });

  await t.test("ordered list + linkReference", () => {
    assertHtmlMatch(
      '1. First\n2. Second with [ref][link]\n\n[link]: https://example.com "Ref"',
    );
  });

  await t.test(
    "mdastToHast: HTML 出力が mdast-util-to-hast と一致 (task list)",
    () => {
      assertHtmlMatch("- [x] done\n- [ ] todo\n- normal", { gfm: true });
    },
  );

  await t.test("footnote: 単一参照", () => {
    assertHtmlMatch("See[^1].\n\n[^1]: First note.", {
      gfm: { footnotes: true },
    });
  });

  await t.test("footnote: 複数参照・定義", () => {
    assertHtmlMatch(
      "See[^1] and[^2].\n\n[^1]: First note.\n\n[^2]: Second with **bold**.",
      { gfm: { footnotes: true } },
    );
  });
});

test("mdastToHast: parser options", async (t) => {
  // ---- GFM: strikethrough ----
  await t.test("gfm:true converts ~~ to delete node", () => {
    assertHastMatch("~~text~~", { gfm: true });
  });

  // ---- GFM: tables ----
  await t.test("gfm:true converts pipe table to table node", () => {
    assertHastMatch("| a | b | c | d |\n|---|:--|:-:|--:|\n| e | f | g | h |", {
      gfm: true,
    });
  });

  // ---- GFM: tasklists ----
  await t.test("task list checked=true", () => {
    assertHastMatch("- [x] item", { gfm: true });
  });

  await t.test("task list checked=false", () => {
    assertHastMatch("- [ ] item", { gfm: true });
  });

  // ---- GFM: footnotes ----
  await t.test("footnoteReference → sup>a", () => {
    assertHastMatch("See[^note].\n\n[^note]: The note.", { gfm: true });
  });

  await t.test("footnoteDefinition → section.footnotes", () => {
    assertHastMatch("text[^1]\n\n[^1]: note", { gfm: true });
  });

  // ---- smart punctuation ----
  await t.test("smartPunctuation:true converts to curly quotes", () => {
    assertHastMatch('"hello"', { smartPunctuation: true });
  });

  await t.test("smartPunctuation:true converts ... to ellipsis", () => {
    assertHastMatch("Wait...", { smartPunctuation: true });
  });

  await t.test("smartPunctuation:true converts -- to en dash", () => {
    assertHastMatch("1--2", { smartPunctuation: true });
  });

  // ---- superscript / subscript ----
  await t.test("superscript:true produces superscript node", () => {
    assertHastMatch("x^2^", { superscript: true });
  });

  await t.test("subscript:true produces subscript node", () => {
    assertHastMatch("H~2~O", { subscript: true });
  });

  // ---- math ----
  await t.test("math:true parses inline $ as inlineMath node", () => {
    assertHastMatch("$x^2$", { math: true });
  });

  await t.test("math:true parses block $$ as math node", () => {
    assertHastMatch("$$\n\\sum\n$$", { math: true });
  });
});
