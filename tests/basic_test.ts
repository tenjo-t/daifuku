import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hastHandleToHtml,
  hastHandleToText,
  markdownToMdast,
  mdastHandleToHastHandle,
} from "../js/mod.ts";

// ---- ヘルパー ----

/** Markdown → HTML を一気に通すパイプライン */
function toHtml(md: string): string {
  using mdast = markdownToMdast(md);
  using hast = mdastHandleToHastHandle(mdast);
  return hastHandleToHtml(hast);
}

/** Markdown → プレーンテキストを一気に通すパイプライン */
function toText(md: string): string {
  using mdast = markdownToMdast(md);
  using hast = mdastHandleToHastHandle(mdast);
  return hastHandleToText(hast);
}

// ---- テスト ----

test("見出し → <h1> タグが生成される", () => {
  const html = toHtml("# Hello");
  assert.ok(html.includes("<h1>Hello</h1>"));
});

test("強調 → <strong> タグが生成される", () => {
  const html = toHtml("**bold**");
  assert.ok(html.includes("<strong>bold</strong>"));
});

test("リンク → <a> タグが生成される", () => {
  const html = toHtml("[example](https://example.com)");
  assert.ok(html.includes('href="https://example.com"'));
  assert.ok(html.includes(">example</a>"));
});

test("コードブロック → <code> タグが生成される", () => {
  const html = toHtml("`code`");
  assert.ok(html.includes("<code>code</code>"));
});

test("空文字列 → 空の HTML が返る", () => {
  const html = toHtml("");
  assert.deepEqual(html, "");
});

test("hast_to_text はタグを除いたテキストを返す", () => {
  const text = toText("# Hello\n\nWorld");
  assert.ok(text.includes("Hello"));
  assert.ok(text.includes("World"));
});

test("各段階が独立して呼び出せる", () => {
  const md = "hello *world*";

  const mdast = markdownToMdast(md);
  const hast = mdastHandleToHastHandle(mdast);
  const html = hastHandleToHtml(hast);
  hast.free();
  mdast.free();

  assert.ok(html.includes("<em>world</em>"));
});

// ---- to_json テスト ----

test("MdastHandle.to_json() が unist 互換ツリーを返す", () => {
  using mdast = markdownToMdast("# Hello\n\nworld");
  const tree = JSON.parse(mdast.to_json());

  assert.deepEqual(tree.type, "root");
  assert.deepEqual(tree.children[0].type, "heading");
  assert.deepEqual(tree.children[0].depth, 1);
  assert.deepEqual(tree.children[0].children[0].type, "text");
  assert.deepEqual(tree.children[0].children[0].value, "Hello");
});

test("HastHandle.to_json() が unist 互換ツリーを返す", () => {
  using mdast = markdownToMdast("**bold**");
  using hast = mdastHandleToHastHandle(mdast);
  const tree = JSON.parse(hast.to_json());

  assert.deepEqual(tree.type, "root");
  // <p><strong>bold</strong></p>
  const p = tree.children[0];
  assert.deepEqual(p.type, "element");
  assert.deepEqual(p.tagName, "p");
  const strong = p.children[0];
  assert.deepEqual(strong.type, "element");
  assert.deepEqual(strong.tagName, "strong");
  assert.deepEqual(strong.children[0].type, "text");
  assert.deepEqual(strong.children[0].value, "bold");
});

test("to_json() でリンクの url と title が取れる", () => {
  using mdast = markdownToMdast('[text](https://example.com "title")');
  const tree = JSON.parse(mdast.to_json());
  const link = tree.children[0].children[0]; // root > paragraph > link
  assert.deepEqual(link.type, "link");
  assert.deepEqual(link.url, "https://example.com");
  assert.deepEqual(link.title, "title");
});

test("to_json() でコードブロックの lang と value が取れる", () => {
  using mdast = markdownToMdast("```rust\nfn main() {}\n```");
  const tree = JSON.parse(mdast.to_json());
  const code = tree.children[0]; // root > code
  assert.deepEqual(code.type, "code");
  assert.deepEqual(code.lang, "rust");
  assert.ok(code.value.includes("fn main()"));
});

test("to_json() の offset は UTF-16 単位になる", () => {
  using mdast = markdownToMdast("😀 日本 *x*");
  using hast = mdastHandleToHastHandle(mdast);
  for (const handle of [mdast, hast]) {
    const { end } = JSON.parse(handle.to_json()).children[0].position;
    assert.deepEqual(end, { line: 1, column: 10, offset: 9 });
  }
});
