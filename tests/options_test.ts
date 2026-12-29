import { test } from "node:test";
import assert from "node:assert/strict";
import {
  markdownToMdast,
  materializeMdastTree,
  type Options,
} from "../js/mod.ts";
import {
  assertHastHandleMatch as assertHastMatch,
  assertMdastHandleMatch as assertMdastMatch,
} from "./utils.ts";

// ---- helpers ----

type Tree = Record<string, any>;

function mdast(md: string, opts?: Options): Tree {
  using m = markdownToMdast(md, opts);
  return materializeMdastTree(m.to_buffer()) as Tree;
}

// ---- GFM: strikethrough ----

test("options: gfm strikethrough", async (t) => {
  await t.test("default: ~~ is not parsed as delete", () => {
    assertMdastMatch("~~text~~");
  });

  await t.test("gfm:true converts ~~ to delete node", () => {
    assertMdastMatch("~~text~~", { gfm: true });
    assertHastMatch("~~text~~", { gfm: true });
  });

  await t.test("gfm.strikethrough:true converts ~~ to delete node", () => {
    assertMdastMatch("~~text~~", { gfm: { strikethrough: true } });
  });
});

// ---- GFM: tables ----

test("options: gfm tables", async (t) => {
  await t.test("default: pipe table is not parsed as table node", () => {
    assertMdastMatch("| a | b |\n|---|---|\n| c | d |");
  });

  await t.test("gfm:true converts pipe table to table node", () => {
    assertMdastMatch("| a | b |\n|---|---|\n| c | d |", { gfm: true });
    assertHastMatch("| a | b |\n|---|---|\n| c | d |", { gfm: true });
  });

  await t.test("gfm.tables:true enables table parsing", () => {
    assertMdastMatch("| a | b |\n|:--|--:|\n| c | d |", {
      gfm: { tables: true },
    });
  });

  await t.test("gfm.strikethrough only: table is still disabled", () => {
    const tree = mdast("| a | b |\n|---|---|\n| c | d |", {
      gfm: { strikethrough: true },
    });
    assert.deepEqual(tree.children.every((c: Tree) => c.type !== "table"), true);
  });
});

// ---- GFM: tasklists ----

test("options: gfm tasklists", async (t) => {
  await t.test("default: [x] is not parsed as task list", () => {
    assertMdastMatch("- [x] done");
  });

  await t.test("gfm:true sets checked on task list items", () => {
    assertMdastMatch("- [x] done\n- [ ] todo", { gfm: true });
    assertHastMatch("- [x] done\n- [ ] todo", { gfm: true });
  });

  await t.test("gfm.tasklists:true enables task list parsing", () => {
    assertMdastMatch("- [x] done", { gfm: { tasklists: true } });
  });

  await t.test("gfm.tables only: tasklist is still disabled", () => {
    const tree = mdast("- [x] done", { gfm: { tables: true } });
    assert.deepEqual(tree.children[0].children[0].checked, null);
  });
});

// ---- GFM: footnotes ----

test("options: gfm footnotes", async (t) => {
  await t.test("default: footnote is not parsed as footnoteDefinition", () => {
    assertMdastMatch("text[^1]\n\n[^1]: note");
  });

  await t.test("gfm.footnotes:true generates footnoteDefinition node", () => {
    assertMdastMatch("text[^1]\n\n[^1]: note", { gfm: { footnotes: true } });
    assertHastMatch("text[^1]\n\n[^1]: note", { gfm: { footnotes: true } });
  });
});

// ---- smart punctuation ----

test("options: smart punctuation", async (t) => {
  await t.test("default: straight quotes are preserved", () => {
    assertMdastMatch('"hello"');
  });

  await t.test("smartPunctuation:true converts to curly quotes", () => {
    assertMdastMatch('"hello"', { smartPunctuation: true });
    assertHastMatch('"hello"', { smartPunctuation: true });
  });

  await t.test("smartPunctuation:true converts ... to ellipsis", () => {
    assertMdastMatch("Wait...", { smartPunctuation: true });
    assertHastMatch("Wait...", { smartPunctuation: true });
  });

  await t.test("smartPunctuation:true converts -- to en dash", () => {
    assertMdastMatch("1--2", { smartPunctuation: true });
    assertHastMatch("1--2", { smartPunctuation: true });
  });

  await t.test("smartPunctuation.smartQuotes:true only", () => {
    assertMdastMatch('"hello"', { smartPunctuation: { smartQuotes: true } });
  });

  await t.test("smartPunctuation.smartEllipses:true only", () => {
    assertMdastMatch("Wait...", { smartPunctuation: { smartEllipses: true } });
  });
});

// ---- definition list ----
// satteri-pulldown-cmark は definitionList を内部で Paragraph に変換するため、
// MDAST に definitionList ノードは現れない。オプション有無で構造が変わることを確認する。

test("options: definition list", async (t) => {
  await t.test("default: syntax is parsed as single paragraph", () => {
    assertMdastMatch("term\n:   definition");
    const tree = mdast("term\n:   definition");
    assert.deepEqual(tree.children[0].type, "paragraph");
    assert.ok(tree.children[0].children[0].value.includes(":   definition"));
  });

  await t.test(
    "definitionList:true splits term and definition into separate paragraphs",
    () => {
      // assertMdastMatch("term\n:   definition", { definitionList: false });
      const tree = mdast("term\n:   definition", { definitionList: true });
      const texts = JSON.stringify(tree);
      assert.ok(texts.includes('"term"'));
      assert.ok(texts.includes('"definition"'));
      assert.deepEqual(texts.includes(":   definition"), false);
    },
  );
});

// ---- superscript / subscript ----

test("options: superscript", async (t) => {
  await t.test("default: ^ is not parsed as superscript", () => {
    assertMdastMatch("x^2^");
  });

  await t.test("superscript:true produces superscript node", () => {
    assertMdastMatch("x^2^", { superscript: true });
    assertHastMatch("x^2^", { superscript: true });
  });
});

test("options: subscript", async (t) => {
  await t.test("default: ~ is not parsed as subscript", () => {
    assertMdastMatch("H~2~O");
  });

  await t.test("subscript:true produces subscript node", () => {
    assertMdastMatch("H~2~O", { subscript: true });
    assertHastMatch("H~2~O", { subscript: true });
  });
});

// ---- math ----

test("options: math", async (t) => {
  await t.test("default: $ is not parsed as inlineMath", () => {
    assertMdastMatch("$x^2$");
  });

  await t.test("math:true parses inline $ as inlineMath node", () => {
    assertMdastMatch("$x^2$", { math: true });
    assertHastMatch("$x^2$", { math: true });
  });

  await t.test("math:true parses block $$ as math node", () => {
    assertMdastMatch("$$\n\\sum\n$$", { math: true });
    assertHastMatch("$$\n\\sum\n$$", { math: true });
  });
});
