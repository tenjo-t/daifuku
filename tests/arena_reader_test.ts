import { test } from "node:test";
import assert from "node:assert/strict";
import {
  markdownToMdast,
  materializeHastTree,
  materializeMdastTree,
  mdastHandleToHastHandle,
} from "../js/mod.ts";
import { assertHastHandleMatch, assertMdastHandleMatch } from "./utils.ts";

const assertMdastMatch = assertMdastHandleMatch;
const assertHastMatch = assertHastHandleMatch;

// ---- MDAST ----

test("materializeMdastTree: root > heading > text", () => {
  assertMdastMatch("# Hello\n\nworld");
});

test("materializeMdastTree: strong / emphasis", () => {
  assertMdastMatch("**bold** and *italic*");
});

test("materializeMdastTree: link url と title", () => {
  assertMdastMatch('[text](https://example.com "my title")');
});

test("materializeMdastTree: link title なし → null", () => {
  assertMdastMatch("[text](https://example.com)");
});

test("materializeMdastTree: image url / alt / title", () => {
  assertMdastMatch('![alt text](https://example.com/img.png "caption")');
});

test("materializeMdastTree: code block lang と value", () => {
  assertMdastMatch("```rust\nfn main() {}\n```");
});

test("materializeMdastTree: code block lang なし → null", () => {
  assertMdastMatch("```\nplain\n```");
});

test("materializeMdastTree: inline code", () => {
  assertMdastMatch("use `const` here");
});

test("materializeMdastTree: ordered list start / spread", () => {
  assertMdastMatch("1. one\n2. two\n3. three");
});

test("materializeMdastTree: unordered list start → null", () => {
  assertMdastMatch("- a\n- b");
});

test("materializeMdastTree: blockquote", () => {
  assertMdastMatch("> quoted text");
});

test("materializeMdastTree: thematicBreak", () => {
  assertMdastMatch("---");
});

test("materializeMdastTree: 空文字列 → root with no children", () => {
  assertMdastMatch("");
});

test("materializeMdastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdownToMdast(src);
  const fromBuf = materializeMdastTree(mdast.to_buffer());
  const fromJson = JSON.parse(mdast.to_json());

  assert.deepEqual(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});

// ---- HAST ----

test("materializeHastTree: root > element > text", () => {
  assertHastMatch("**bold**");
});

test("materializeHastTree: element properties (href)", () => {
  assertHastMatch("[click](https://example.com)");
});

test("materializeHastTree: to_json() と構造が一致する", () => {
  const src =
    `# Title\n\nParagraph with [link](https://example.com) and **bold**.\n\n\`\`\`js\nconsole.log("hi")\n\`\`\``;
  using mdast = markdownToMdast(src);
  using hast = mdastHandleToHastHandle(mdast);
  const fromBuf = materializeHastTree(hast.to_buffer());
  const fromJson = JSON.parse(hast.to_json());

  assert.deepEqual(JSON.stringify(fromBuf), JSON.stringify(fromJson));
});
