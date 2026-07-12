import type md from "mdast";
import type h from "hast";
import { assertEquals, assertStringIncludes } from "@std/assert";
import init, { markdown_to_mdast, mdast_to_hast } from "../pkg/daifuku.js";
import { materializeHastTree, materializeMdastTree } from "../arena-reader.ts";

await init({
  module_or_path: new URL("../pkg/daifuku_bg.wasm", import.meta.url),
});

// ---- MDAST ----

Deno.test("materializeMdastTree: root > heading > text", () => {
  using mdast = markdown_to_mdast("# Hello\n\nworld");
  const tree = materializeMdastTree(mdast.to_buffer());

  assertEquals(tree.type, "root");
  const c1 = tree.children[0] as md.Heading;
  assertEquals(c1.type, "heading");
  assertEquals(c1.depth, 1);
  const c2 = c1.children[0] as md.Text;
  assertEquals(c2.type, "text");
  assertEquals(c2.value, "Hello");
  const c3 = tree.children[1] as md.Paragraph;
  assertEquals(c3.type, "paragraph");
  assertEquals((c3.children[0] as md.Text).value, "world");
});

Deno.test("materializeMdastTree: strong / emphasis", () => {
  using mdast = markdown_to_mdast("**bold** and *italic*");
  const tree = materializeMdastTree(mdast.to_buffer());
  const kids = (tree.children[0] as md.Paragraph).children;

  const k1 = kids[0] as md.Strong;
  assertEquals(k1.type, "strong");
  assertEquals((k1.children[0] as md.Text).value, "bold");
  const k2 = kids[2] as md.Emphasis;
  assertEquals(k2.type, "emphasis");
  assertEquals((k2.children[0] as md.Text).value, "italic");
});

Deno.test("materializeMdastTree: link url と title", () => {
  using mdast = markdown_to_mdast('[text](https://example.com "my title")');
  const tree = materializeMdastTree(mdast.to_buffer());
  const link = (tree.children[0] as md.Paragraph).children[0] as md.Link;

  assertEquals(link.type, "link");
  assertEquals(link.url, "https://example.com");
  assertEquals(link.title, "my title");
  assertEquals((link.children[0] as md.Text).value, "text");
});

Deno.test("materializeMdastTree: link title なし → null", () => {
  using mdast = markdown_to_mdast("[text](https://example.com)");
  const tree = materializeMdastTree(mdast.to_buffer());
  const link = (tree.children[0] as md.Paragraph).children[0] as md.Link;

  assertEquals(link.url, "https://example.com");
  assertEquals(link.title, null);
});

Deno.test("materializeMdastTree: image url / alt / title", () => {
  using mdast = markdown_to_mdast(
    '![alt text](https://example.com/img.png "caption")',
  );
  const tree = materializeMdastTree(mdast.to_buffer());
  const img = (tree.children[0] as md.Paragraph).children[0] as md.Image;

  assertEquals(img.type, "image");
  assertEquals(img.url, "https://example.com/img.png");
  assertEquals(img.alt, "alt text");
  assertEquals(img.title, "caption");
});

Deno.test("materializeMdastTree: code block lang と value", () => {
  using mdast = markdown_to_mdast("```rust\nfn main() {}\n```");
  const tree = materializeMdastTree(mdast.to_buffer());
  const code = tree.children[0] as md.Code;

  assertEquals(code.type, "code");
  assertEquals(code.lang, "rust");
  assertStringIncludes(code.value, "fn main()");
});

Deno.test("materializeMdastTree: code block lang なし → null", () => {
  using mdast = markdown_to_mdast("```\nplain\n```");
  const tree = materializeMdastTree(mdast.to_buffer());
  const code = tree.children[0] as md.Code;

  assertEquals(code.lang, null);
  assertStringIncludes(code.value, "plain");
});

Deno.test("materializeMdastTree: inline code", () => {
  using mdast = markdown_to_mdast("use `const` here");
  const tree = materializeMdastTree(mdast.to_buffer());
  const ic = (tree.children[0] as md.Paragraph).children[1] as md.InlineCode;

  assertEquals(ic.type, "inlineCode");
  assertEquals(ic.value, "const");
});

Deno.test("materializeMdastTree: ordered list start / spread", () => {
  using mdast = markdown_to_mdast("1. one\n2. two\n3. three");
  const tree = materializeMdastTree(mdast.to_buffer());
  const list = tree.children[0] as md.List;

  assertEquals(list.type, "list");
  assertEquals(list.ordered, true);
  assertEquals(list.start, 1);
  assertEquals(list.spread, false);
  assertEquals(list.children.length, 3);
});

Deno.test("materializeMdastTree: unordered list start → null", () => {
  using mdast = markdown_to_mdast("- a\n- b");
  const tree = materializeMdastTree(mdast.to_buffer());
  const list = tree.children[0] as md.List;

  assertEquals(list.ordered, false);
  assertEquals(list.start, null);
});

Deno.test("materializeMdastTree: blockquote", () => {
  using mdast = markdown_to_mdast("> quoted text");
  const tree = materializeMdastTree(mdast.to_buffer());
  const blockquote = tree.children[0] as md.Blockquote;

  assertEquals(blockquote.type, "blockquote");
  assertEquals(blockquote.children[0].type, "paragraph");
});

Deno.test("materializeMdastTree: thematicBreak", () => {
  using mdast = markdown_to_mdast("---");
  const tree = materializeMdastTree(mdast.to_buffer());

  assertEquals(tree.children[0].type, "thematicBreak");
});

Deno.test("materializeMdastTree: 空文字列 → root with no children", () => {
  using mdast = markdown_to_mdast("");
  const tree = materializeMdastTree(mdast.to_buffer());

  assertEquals(tree.type, "root");
  assertEquals(tree.children.length, 0);
});

Deno.test("materializeMdastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdown_to_mdast(src);
  const fromBuf = materializeMdastTree(mdast.to_buffer());
  const fromJson = JSON.parse(mdast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});

// ---- HAST ----

Deno.test("materializeHastTree: root > element > text", () => {
  using mdast = markdown_to_mdast("**bold**");
  using hast = mdast_to_hast(mdast);
  const tree = materializeHastTree(hast.to_buffer());

  assertEquals(tree.type, "root");
  const p = tree.children[0] as h.Element;
  assertEquals(p.type, "element");
  assertEquals(p.tagName, "p");
  const strong = p.children[0] as h.Element;
  assertEquals(strong.type, "element");
  assertEquals(strong.tagName, "strong");
  assertEquals(strong.children[0].type, "text");
  assertEquals((strong.children[0] as h.Text).value, "bold");
});

Deno.test("materializeHastTree: element properties (href)", () => {
  using mdast = markdown_to_mdast("[click](https://example.com)");
  using hast = mdast_to_hast(mdast);
  const tree = materializeHastTree(hast.to_buffer());
  const a = (tree.children[0] as h.Element).children[0] as h.Element;

  assertEquals(a.type, "element");
  assertEquals(a.tagName, "a");
  assertEquals(a.properties.href, "https://example.com");
});

Deno.test("materializeHastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdown_to_mdast(src);
  using hast = mdast_to_hast(mdast);
  const fromBuf = materializeHastTree(hast.to_buffer());
  const fromJson = JSON.parse(hast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});
