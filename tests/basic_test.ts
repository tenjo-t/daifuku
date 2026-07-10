import { assertEquals, assertStringIncludes } from "jsr:@std/assert";
import init, {
  hast_to_html,
  hast_to_text,
  markdown_to_mdast,
  mdast_to_hast,
} from "../pkg/daifuku.js";

// wasm 初期化（テストスイート全体で一度だけ実行）
await init({ module_or_path: new URL("../pkg/daifuku_bg.wasm", import.meta.url) });

// ---- ヘルパー ----

/** Markdown → HTML を一気に通すパイプライン */
function toHtml(md: string): string {
  using mdast = markdown_to_mdast(md);
  using hast = mdast_to_hast(mdast);
  return hast_to_html(hast);
}

/** Markdown → プレーンテキストを一気に通すパイプライン */
function toText(md: string): string {
  using mdast = markdown_to_mdast(md);
  using hast = mdast_to_hast(mdast);
  return hast_to_text(hast);
}

// ---- テスト ----

Deno.test("見出し → <h1> タグが生成される", () => {
  const html = toHtml("# Hello");
  assertStringIncludes(html, "<h1>Hello</h1>");
});

Deno.test("強調 → <strong> タグが生成される", () => {
  const html = toHtml("**bold**");
  assertStringIncludes(html, "<strong>bold</strong>");
});

Deno.test("リンク → <a> タグが生成される", () => {
  const html = toHtml("[example](https://example.com)");
  assertStringIncludes(html, 'href="https://example.com"');
  assertStringIncludes(html, ">example</a>");
});

Deno.test("コードブロック → <code> タグが生成される", () => {
  const html = toHtml("`code`");
  assertStringIncludes(html, "<code>code</code>");
});

Deno.test("空文字列 → 空の HTML が返る", () => {
  const html = toHtml("");
  assertEquals(html, "");
});

Deno.test("hast_to_text はタグを除いたテキストを返す", () => {
  const text = toText("# Hello\n\nWorld");
  assertStringIncludes(text, "Hello");
  assertStringIncludes(text, "World");
});

Deno.test("各段階が独立して呼び出せる", () => {
  const md = "hello *world*";

  const mdast = markdown_to_mdast(md);
  const hast = mdast_to_hast(mdast);
  const html = hast_to_html(hast);
  hast.free();
  mdast.free();

  assertStringIncludes(html, "<em>world</em>");
});

// ---- to_json テスト ----

Deno.test("MdastArena.to_json() が unist 互換ツリーを返す", () => {
  using mdast = markdown_to_mdast("# Hello\n\nworld");
  const tree = JSON.parse(mdast.to_json());

  assertEquals(tree.type, "root");
  assertEquals(tree.children[0].type, "heading");
  assertEquals(tree.children[0].depth, 1);
  assertEquals(tree.children[0].children[0].type, "text");
  assertEquals(tree.children[0].children[0].value, "Hello");
});

Deno.test("HastArena.to_json() が unist 互換ツリーを返す", () => {
  using mdast = markdown_to_mdast("**bold**");
  using hast = mdast_to_hast(mdast);
  const tree = JSON.parse(hast.to_json());

  assertEquals(tree.type, "root");
  // <p><strong>bold</strong></p>
  const p = tree.children[0];
  assertEquals(p.type, "element");
  assertEquals(p.tagName, "p");
  const strong = p.children[0];
  assertEquals(strong.type, "element");
  assertEquals(strong.tagName, "strong");
  assertEquals(strong.children[0].type, "text");
  assertEquals(strong.children[0].value, "bold");
});

Deno.test("to_json() でリンクの url と title が取れる", () => {
  using mdast = markdown_to_mdast('[text](https://example.com "title")');
  const tree = JSON.parse(mdast.to_json());
  const link = tree.children[0].children[0]; // root > paragraph > link
  assertEquals(link.type, "link");
  assertEquals(link.url, "https://example.com");
  assertEquals(link.title, "title");
});

Deno.test("to_json() でコードブロックの lang と value が取れる", () => {
  using mdast = markdown_to_mdast("```rust\nfn main() {}\n```");
  const tree = JSON.parse(mdast.to_json());
  const code = tree.children[0]; // root > code
  assertEquals(code.type, "code");
  assertEquals(code.lang, "rust");
  assertStringIncludes(code.value, "fn main()");
});
