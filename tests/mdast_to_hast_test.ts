import { assertEquals } from "@std/assert";
import {
  init,
  markdownToMdast,
  materializeMdastTree,
  mdastToHast,
  type Options,
} from "../js/mod.ts";
import { toHast } from "mdast-util-to-hast";
import { toHtml } from "hast-util-to-html";
import { assertHastJsMatch as assertHastMatch } from "./utils.ts";

await init();

// ---- ヘルパー ----

function parse(md: string, opts?: Options) {
  using m = markdownToMdast(md, opts);
  return materializeMdastTree(m.to_buffer());
}

// function assertHastMatch(md: string, opts?: Options): void {
//   const mdastJs = parse(md, opts);
//   const expected = toHast(mdastJs, { allowDangerousHtml: true });
//   const actual = mdastToHast(mdastJs);
//   assertEquals(actual, expected);
// }

function assertHtmlMatch(md: string, opts?: Options): void {
  const mdastJs = parse(md, opts);
  const expected = toHtml(toHast(mdastJs), { allowDangerousHtml: true });
  const actual = toHtml(mdastToHast(mdastJs), { allowDangerousHtml: true });
  assertEquals(actual, expected);
}

// ---- ブロック要素 ----

Deno.test("mdastToHast: root (空文字列)", () => {
  assertHastMatch("");
});

Deno.test("mdastToHast: paragraph > text", () => {
  assertHastMatch("Hello world");
});

Deno.test("mdastToHast: heading h1〜h3", () => {
  assertHastMatch("# H1\n\n## H2\n\n### H3");
});

Deno.test("mdastToHast: thematicBreak", () => {
  assertHastMatch("---");
});

Deno.test("mdastToHast: blockquote", () => {
  assertHastMatch("> quoted");
});

Deno.test("mdastToHast: unordered tight list", () => {
  assertHastMatch("- alpha\n- beta");
});

Deno.test("mdastToHast: ordered list start=1 (属性なし)", () => {
  assertHastMatch("1. one\n2. two");
});

Deno.test("mdastToHast: ordered list start=3 (start 属性あり)", () => {
  assertHastMatch("3. three\n4. four");
});

Deno.test("mdastToHast: tight listItem は paragraph を剥がす", () => {
  assertHastMatch("- item");
});

Deno.test("mdastToHast: loose listItem は paragraph を保持する", () => {
  assertHastMatch("- a\n\n- b");
});

Deno.test("mdastToHast: html block → raw ノード", () => {
  assertHastMatch("<div>hello</div>");
});

Deno.test("mdastToHast: code block lang あり", () => {
  assertHastMatch("```rust\nfn main() {}\n```");
});

Deno.test("mdastToHast: code block lang なし (className なし)", () => {
  assertHastMatch("```\nplain\n```");
});

// ---- インライン要素 ----

Deno.test("mdastToHast: emphasis", () => {
  assertHastMatch("*italic*");
});

Deno.test("mdastToHast: strong", () => {
  assertHastMatch("**bold**");
});

Deno.test("mdastToHast: inlineCode", () => {
  assertHastMatch("use `const`");
});

Deno.test("mdastToHast: break (改行)", () => {
  assertHastMatch("line one  \nline two");
});

Deno.test("mdastToHast: link url と title", () => {
  assertHastMatch('[text](https://example.com "My Title")');
});

Deno.test("mdastToHast: link title なし", () => {
  assertHastMatch("[text](https://example.com)");
});

Deno.test("mdastToHast: image src / alt / title", () => {
  assertHastMatch('![alt](https://example.com/img.png "caption")');
});

Deno.test("mdastToHast: image title なし", () => {
  assertHastMatch("![alt](https://example.com/img.png)");
});

// ---- 参照解決 ----

Deno.test("mdastToHast: linkReference → definition 解決", () => {
  assertHastMatch('[click][ref]\n\n[ref]: https://example.com "Title"');
});

Deno.test("mdastToHast: imageReference → definition 解決", () => {
  assertHastMatch("![alt][pic]\n\n[pic]: https://example.com/img.png");
});

Deno.test("mdastToHast: definition 自体は出力されない", () => {
  assertHastMatch("[ref]: https://example.com");
});

// ---- mdast-util-to-hast との HTML 一致確認 ----

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致", async (t) => {
  await t.step("見出し+段落+コード", () => {
    assertHtmlMatch(
      '# Title\n\nParagraph with **bold** and *italic*.\n\n```js\nconsole.log("hi")\n```',
    );
  });

  await t.step("リスト+リンク+画像", () => {
    assertHtmlMatch(
      "- [link](https://example.com)\n- ![alt](https://example.com/img.png)\n- `code`",
    );
  });

  await t.step("blockquote+thematicBreak", () => {
    assertHtmlMatch("> A quote with **bold**.\n\n---\n\nAfter break.");
  });

  await t.step("ordered list + linkReference", () => {
    assertHtmlMatch(
      '1. First\n2. Second with [ref][link]\n\n[link]: https://example.com "Ref"',
    );
  });

  await t.step(
    "mdastToHast: HTML 出力が mdast-util-to-hast と一致 (task list)",
    () => {
      assertHtmlMatch("- [x] done\n- [ ] todo\n- normal", { gfm: true });
    },
  );

  await t.step("footnote: 単一参照", () => {
    assertHtmlMatch("See[^1].\n\n[^1]: First note.", {
      gfm: { footnotes: true },
    });
  });

  await t.step("footnote: 複数参照・定義", () => {
    assertHtmlMatch(
      "See[^1] and[^2].\n\n[^1]: First note.\n\n[^2]: Second with **bold**.",
      { gfm: { footnotes: true } },
    );
  });
});

Deno.test("mdastToHast: parser options", async (t) => {
  // ---- GFM: strikethrough ----
  await t.step("gfm:true converts ~~ to delete node", () => {
    assertHastMatch("~~text~~", { gfm: true });
  });

  // ---- GFM: tables ----
  await t.step("gfm:true converts pipe table to table node", () => {
    assertHastMatch("| a | b | c | d |\n|---|:--|:-:|--:|\n| e | f | g | h |", {
      gfm: true,
    });
  });

  // ---- GFM: tasklists ----
  await t.step("task list checked=true", () => {
    assertHastMatch("- [x] item", { gfm: true });
  });

  await t.step("task list checked=false", () => {
    assertHastMatch("- [ ] item", { gfm: true });
  });

  // ---- GFM: footnotes ----
  await t.step("footnoteReference → sup>a", () => {
    assertHastMatch("See[^note].\n\n[^note]: The note.", { gfm: true });
  });

  await t.step("footnoteDefinition → section.footnotes", () => {
    assertHastMatch("text[^1]\n\n[^1]: note", { gfm: true });
  });

  // ---- smart punctuation ----
  await t.step("smartPunctuation:true converts to curly quotes", () => {
    assertHastMatch('"hello"', { smartPunctuation: true });
  });

  await t.step("smartPunctuation:true converts ... to ellipsis", () => {
    assertHastMatch("Wait...", { smartPunctuation: true });
  });

  await t.step("smartPunctuation:true converts -- to en dash", () => {
    assertHastMatch("1--2", { smartPunctuation: true });
  });

  // ---- superscript / subscript ----
  await t.step("superscript:true produces superscript node", () => {
    assertHastMatch("x^2^", { superscript: true });
  });

  await t.step("subscript:true produces subscript node", () => {
    assertHastMatch("H~2~O", { subscript: true });
  });

  // ---- math ----
  await t.step("math:true parses inline $ as inlineMath node", () => {
    assertHastMatch("$x^2$", { math: true });
  });

  await t.step("math:true parses block $$ as math node", () => {
    assertHastMatch("$$\n\\sum\n$$", { math: true });
  });
});
