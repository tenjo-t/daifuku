import { assertEquals, assertStringIncludes } from "jsr:@std/assert";
import init, {
  markdown_to_mdast,
  mdast_to_hast,
} from "../pkg/daifuku.js";
import { materializeHastTree, materializeMdastTree } from "../arena-reader.ts";

await init({ module_or_path: new URL("../pkg/daifuku_bg.wasm", import.meta.url) });

// ---- MDAST ----

Deno.test("materializeMdastTree: root > heading > text", () => {
  using mdast = markdown_to_mdast("# Hello\n\nworld");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;

  assertEquals(tree.type, "root");
  assertEquals(tree.children[0].type, "heading");
  assertEquals(tree.children[0].depth, 1);
  assertEquals(tree.children[0].children[0].type, "text");
  assertEquals(tree.children[0].children[0].value, "Hello");
  assertEquals(tree.children[1].type, "paragraph");
  assertEquals(tree.children[1].children[0].value, "world");
});

Deno.test("materializeMdastTree: strong / emphasis", () => {
  using mdast = markdown_to_mdast("**bold** and *italic*");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const kids = tree.children[0].children;

  assertEquals(kids[0].type, "strong");
  assertEquals(kids[0].children[0].value, "bold");
  assertEquals(kids[2].type, "emphasis");
  assertEquals(kids[2].children[0].value, "italic");
});

Deno.test("materializeMdastTree: link url と title", () => {
  using mdast = markdown_to_mdast('[text](https://example.com "my title")');
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const link = tree.children[0].children[0];

  assertEquals(link.type, "link");
  assertEquals(link.url, "https://example.com");
  assertEquals(link.title, "my title");
  assertEquals(link.children[0].value, "text");
});

Deno.test("materializeMdastTree: link title なし → null", () => {
  using mdast = markdown_to_mdast("[text](https://example.com)");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const link = tree.children[0].children[0];

  assertEquals(link.url, "https://example.com");
  assertEquals(link.title, null);
});

Deno.test("materializeMdastTree: image url / alt / title", () => {
  using mdast = markdown_to_mdast('![alt text](https://example.com/img.png "caption")');
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const img = tree.children[0].children[0];

  assertEquals(img.type, "image");
  assertEquals(img.url, "https://example.com/img.png");
  assertEquals(img.alt, "alt text");
  assertEquals(img.title, "caption");
});

Deno.test("materializeMdastTree: code block lang と value", () => {
  using mdast = markdown_to_mdast("```rust\nfn main() {}\n```");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const code = tree.children[0];

  assertEquals(code.type, "code");
  assertEquals(code.lang, "rust");
  assertStringIncludes(code.value, "fn main()");
});

Deno.test("materializeMdastTree: code block lang なし → null", () => {
  using mdast = markdown_to_mdast("```\nplain\n```");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const code = tree.children[0];

  assertEquals(code.lang, null);
  assertStringIncludes(code.value, "plain");
});

Deno.test("materializeMdastTree: inline code", () => {
  using mdast = markdown_to_mdast("use `const` here");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const ic = tree.children[0].children[1];

  assertEquals(ic.type, "inlineCode");
  assertEquals(ic.value, "const");
});

Deno.test("materializeMdastTree: ordered list start / spread", () => {
  using mdast = markdown_to_mdast("1. one\n2. two\n3. three");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const list = tree.children[0];

  assertEquals(list.type, "list");
  assertEquals(list.ordered, true);
  assertEquals(list.start, 1);
  assertEquals(list.spread, false);
  assertEquals(list.children.length, 3);
});

Deno.test("materializeMdastTree: unordered list start → null", () => {
  using mdast = markdown_to_mdast("- a\n- b");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;
  const list = tree.children[0];

  assertEquals(list.ordered, false);
  assertEquals(list.start, null);
});

Deno.test("materializeMdastTree: blockquote", () => {
  using mdast = markdown_to_mdast("> quoted text");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;

  assertEquals(tree.children[0].type, "blockquote");
  assertEquals(tree.children[0].children[0].type, "paragraph");
});

Deno.test("materializeMdastTree: thematicBreak", () => {
  using mdast = markdown_to_mdast("---");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;

  assertEquals(tree.children[0].type, "thematicBreak");
});

Deno.test("materializeMdastTree: 空文字列 → root with no children", () => {
  using mdast = markdown_to_mdast("");
  const tree = materializeMdastTree(mdast.to_buffer()) as any;

  assertEquals(tree.type, "root");
  assertEquals(tree.children.length, 0);
});

Deno.test("materializeMdastTree: to_json() と構造が一致する", () => {
  const src = `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdown_to_mdast(src);
  const fromBuf  = materializeMdastTree(mdast.to_buffer());
  const fromJson = JSON.parse(mdast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});

// ---- HAST ----

Deno.test("materializeHastTree: root > element > text", () => {
  using mdast = markdown_to_mdast("**bold**");
  using hast = mdast_to_hast(mdast);
  const tree = materializeHastTree(hast.to_buffer()) as any;

  assertEquals(tree.type, "root");
  const p = tree.children[0];
  assertEquals(p.type, "element");
  assertEquals(p.tagName, "p");
  const strong = p.children[0];
  assertEquals(strong.type, "element");
  assertEquals(strong.tagName, "strong");
  assertEquals(strong.children[0].type, "text");
  assertEquals(strong.children[0].value, "bold");
});

Deno.test("materializeHastTree: element properties (href)", () => {
  using mdast = markdown_to_mdast("[click](https://example.com)");
  using hast = mdast_to_hast(mdast);
  const tree = materializeHastTree(hast.to_buffer()) as any;
  const a = tree.children[0].children[0];

  assertEquals(a.type, "element");
  assertEquals(a.tagName, "a");
  assertEquals(a.properties.href, "https://example.com");
});

Deno.test("materializeHastTree: to_json() と構造が一致する", () => {
  const src = `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdown_to_mdast(src);
  using hast = mdast_to_hast(mdast);
  const fromBuf  = materializeHastTree(hast.to_buffer());
  const fromJson = JSON.parse(hast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});
