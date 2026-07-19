import { assertEquals } from "@std/assert";
import {
  init,
  markdownToMdast,
  materializeHastTree,
  materializeMdastTree,
  mdastHandleToHastHandle,
} from "../js/mod.ts";
import { assertHastHandleMatch, assertMdastHandleMatch } from "./utils.ts";

await init();

const assertMdastMatch = assertMdastHandleMatch;
const assertHastMatch = assertHastHandleMatch;

// ---- MDAST ----

Deno.test("materializeMdastTree: root > heading > text", () => {
  assertMdastMatch("# Hello\n\nworld");
});

Deno.test("materializeMdastTree: strong / emphasis", () => {
  assertMdastMatch("**bold** and *italic*");
});

Deno.test("materializeMdastTree: link url と title", () => {
  assertMdastMatch('[text](https://example.com "my title")');
});

Deno.test("materializeMdastTree: link title なし → null", () => {
  assertMdastMatch("[text](https://example.com)");
});

Deno.test("materializeMdastTree: image url / alt / title", () => {
  assertMdastMatch('![alt text](https://example.com/img.png "caption")');
});

Deno.test("materializeMdastTree: code block lang と value", () => {
  assertMdastMatch("```rust\nfn main() {}\n```");
});

Deno.test("materializeMdastTree: code block lang なし → null", () => {
  assertMdastMatch("```\nplain\n```");
});

Deno.test("materializeMdastTree: inline code", () => {
  assertMdastMatch("use `const` here");
});

Deno.test("materializeMdastTree: ordered list start / spread", () => {
  assertMdastMatch("1. one\n2. two\n3. three");
});

Deno.test("materializeMdastTree: unordered list start → null", () => {
  assertMdastMatch("- a\n- b");
});

Deno.test("materializeMdastTree: blockquote", () => {
  assertMdastMatch("> quoted text");
});

Deno.test("materializeMdastTree: thematicBreak", () => {
  assertMdastMatch("---");
});

Deno.test("materializeMdastTree: 空文字列 → root with no children", () => {
  assertMdastMatch("");
});

Deno.test("materializeMdastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdownToMdast(src);
  const fromBuf = materializeMdastTree(mdast.to_buffer());
  const fromJson = JSON.parse(mdast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});

// ---- HAST ----

Deno.test("materializeHastTree: root > element > text", () => {
  assertHastMatch("**bold**");
});

Deno.test("materializeHastTree: element properties (href)", () => {
  assertHastMatch("[click](https://example.com)");
});

Deno.test("materializeHastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdownToMdast(src);
  using hast = mdastHandleToHastHandle(mdast);
  const fromBuf = materializeHastTree(hast.to_buffer());
  const fromJson = JSON.parse(hast.to_json());

  assertEquals(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});
