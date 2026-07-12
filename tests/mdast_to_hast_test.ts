import type md from "mdast";
import { assertEquals } from "@std/assert";
import init, { markdown_to_mdast } from "../pkg/daifuku.js";
import { materializeMdastTree } from "../arena-reader.ts";
import { mdastToHast } from "../mdast-to-hast.ts";
import { toHast } from "mdast-util-to-hast";
import { toHtml } from "hast-util-to-html";

await init({
  module_or_path: new URL("../pkg/daifuku_bg.wasm", import.meta.url),
});

// ---- ヘルパー ----

function parse(md: string) {
  using m = markdown_to_mdast(md);
  return materializeMdastTree(m.to_buffer());
}

// function hast(md: string) {
//   return mdastToHast(parse(md)) as h.Root;
// }

// function el(
//   tagName: string,
//   props: h.Properties,
//   children: h.ElementContent[],
// ): h.Element {
//   return { type: "element", tagName, properties: props, children };
// }

// function tx(value: string): h.Text {
//   return { type: "text", value };
// }

// const NL: h.Text = { type: "text", value: "\n" };

function assertHastMatch(md: string): void {
  const mdastJs = parse(md);
  const expected = toHast(mdastJs, { allowDangerousHtml: true });
  const actual = mdastToHast(mdastJs);
  assertEquals(actual, expected);
}

/**
 * mdast-util-to-hast と HTML レベルで一致するか検証。
 * ブロック要素間の \n はブラウザ上で無視されるため正規化して比較する。
 */
function assertHtmlMatch(md: string): void {
  const mdastJs = parse(md);
  const expected = toHtml(toHast(mdastJs), { allowDangerousHtml: true });
  const actual = toHtml(mdastToHast(mdastJs), { allowDangerousHtml: true });
  assertEquals(actual, expected);
}

// ---- ブロック要素 ----

Deno.test("mdastToHast: root (空文字列)", () => {
  assertHastMatch("");
  // assertEquals(hast(""), { type: "root", children: [] });
});

Deno.test("mdastToHast: paragraph > text", () => {
  assertHastMatch("Hello world");
  // const tree = hast("Hello world");
  // assertEquals(tree, {
  //   type: "root",
  //   children: [
  //     el("p", {}, [tx("Hello world")]),
  //   ],
  // });
});

Deno.test("mdastToHast: heading h1〜h3", () => {
  assertHastMatch("# H1\n\n## H2\n\n### H3");
  // const tree = hast("# H1\n\n## H2\n\n### H3");
  // assertEquals(tree.children[0], el("h1", {}, [tx("H1")]));
  // assertEquals(tree.children[2], el("h2", {}, [tx("H2")]));
  // assertEquals(tree.children[4], el("h3", {}, [tx("H3")]));
});

Deno.test("mdastToHast: thematicBreak", () => {
  assertHastMatch("---");
  // const tree = hast("---");
  // assertEquals(tree.children[0], el("hr", {}, []));
});

Deno.test("mdastToHast: blockquote", () => {
  assertHastMatch("> quoted");
  // const tree = hast("> quoted");
  // assertEquals(
  //   tree.children[0],
  //   el("blockquote", {}, [
  //     NL,
  //     el("p", {}, [tx("quoted")]),
  //     NL,
  //   ]),
  // );
});

Deno.test("mdastToHast: unordered tight list", () => {
  assertHastMatch("- alpha\n- beta");
  // const tree = hast("- alpha\n- beta");
  // assertEquals(
  //   tree.children[0],
  //   el("ul", {}, [
  //     NL,
  //     el("li", {}, [tx("alpha")]),
  //     NL,
  //     el("li", {}, [tx("beta")]),
  //     NL,
  //   ]),
  // );
});

Deno.test("mdastToHast: ordered list start=1 (属性なし)", () => {
  assertHastMatch("1. one\n2. two");
  // const list = hast("1. one\n2. two").children[0] as h.Element;
  // assertEquals(list.tagName, "ol");
  // assertEquals(list.properties, {});
});

Deno.test("mdastToHast: ordered list start=3 (start 属性あり)", () => {
  assertHastMatch("3. three\n4. four");
  // const list = hast("3. three\n4. four").children[0] as h.Element;
  // assertEquals(list.tagName, "ol");
  // assertEquals(list.properties, { start: 3 });
});

Deno.test("mdastToHast: tight listItem は paragraph を剥がす", () => {
  assertHastMatch("- item");
  // const li = (hast("- item").children[0] as h.Element).children[1];
  // assertEquals(li, el("li", {}, [tx("item")]));
});

Deno.test("mdastToHast: loose listItem は paragraph を保持する", () => {
  assertHastMatch("- a\n\n- b");
  // const li = (hast("- a\n\n- b").children[0] as h.Element).children[1];
  // assertEquals(li, el("li", {}, [NL, el("p", {}, [tx("a")]), NL]));
});

// GFM task list は Options::empty() では無効なので MDAST を直接構築してテスト
function makeTaskMdast(checked: boolean | null): md.Root {
  return {
    type: "root",
    children: [{
      type: "list",
      ordered: false,
      spread: false,
      start: null,
      children: [{
        type: "listItem",
        spread: false,
        checked,
        children: [{
          type: "paragraph",
          children: [{ type: "text", value: "item" }],
        }],
      }],
    }],
  } as md.Root;
}

Deno.test("mdastToHast: task list checked=true", () => {
  const mdastJs = makeTaskMdast(true);
  const expected = toHast(mdastJs);
  const actual = mdastToHast(mdastJs);
  assertEquals(actual, expected);
  // const li = (makeTaskMdast(true).children[0] as h.Element)
  //   .children[1] as h.Element;
  // assertEquals(li.tagName, "li");
  // assertEquals(li.properties.className, ["task-list-item"]);
  // const input = li.children[0] as h.Element;
  // assertEquals(input.tagName, "input");
  // assertEquals(input.properties.type, "checkbox");
  // assertEquals(input.properties.disabled, true);
  // assertEquals(input.properties.checked, true);
});

Deno.test("mdastToHast: task list checked=false (checked 属性なし)", () => {
  const mdastJs = makeTaskMdast(true);
  const expected = toHast(mdastJs);
  const actual = mdastToHast(mdastJs);
  assertEquals(actual, expected);
  // const li = (makeTaskMdast(false).children[0] as h.Element)
  //   .children[1] as h.Element;
  // assertEquals(li.tagName, "li");
  // const input = li.children[0] as h.Element;
  // assertEquals(input.properties.checked, undefined);
  // assertEquals(input.properties.disabled, true);
});

Deno.test("mdastToHast: html block → raw ノード", () => {
  assertHastMatch("<div>hello</div>");
  // const tree = hast("<div>hello</div>");
  // // パーサーが value に末尾 \n を付けない仕様（入力に \n がなければそのまま）
  // assertEquals(tree.children[0], { type: "raw", value: "<div>hello</div>" });
});

Deno.test("mdastToHast: code block lang あり", () => {
  assertHastMatch("```rust\nfn main() {}\n```");
  // const pre = (hast("```rust\nfn main() {}\n```")).children[0] as h.Element;
  // assertEquals(pre.tagName, "pre");
  // const code = pre.children[0] as h.Element;
  // assertEquals(code.tagName, "code");
  // assertEquals(code.properties.className, ["language-rust"]);
  // assertEquals((code.children[0] as h.Text).value, "fn main() {}\n");
});

Deno.test("mdastToHast: code block lang なし (className なし)", () => {
  assertHastMatch("```\nplain\n```");
  // const code = (hast("```\nplain\n```").children[0] as h.Element)
  //   .children[0] as h.Element;
  // assertEquals(code.properties, {});
});

// ---- インライン要素 ----

Deno.test("mdastToHast: emphasis", () => {
  assertHastMatch("*italic*");
  // const em = (hast("*italic*").children[0] as h.Element).children[0];
  // assertEquals(em, el("em", {}, [tx("italic")]));
});

Deno.test("mdastToHast: strong", () => {
  assertHastMatch("**bold**");
  // const strong = (hast("**bold**").children[0] as h.Element).children[0];
  // assertEquals(strong, el("strong", {}, [tx("bold")]));
});

Deno.test("mdastToHast: inlineCode", () => {
  assertHastMatch("use `const`");
  // const code = (hast("use `const`").children[0] as h.Element).children[1];
  // assertEquals(code, el("code", {}, [tx("const")]));
});

Deno.test("mdastToHast: break (改行)", () => {
  assertHastMatch("line one  \nline two");
  // const br =
  //   (hast("line one  \nline two").children[0] as h.Element).children[1];
  // assertEquals(br, el("br", {}, []));
});

Deno.test("mdastToHast: link url と title", () => {
  assertHastMatch('[text](https://example.com "My Title")');
  // const a =
  //   (hast('[text](https://example.com "My Title")').children[0] as h.Element)
  //     .children[0];
  // assertEquals(
  //   a,
  //   el("a", { href: "https://example.com", title: "My Title" }, [tx("text")]),
  // );
});

Deno.test("mdastToHast: link title なし", () => {
  assertHastMatch("[text](https://example.com)");
  // const a = (hast("[text](https://example.com)").children[0] as h.Element)
  //   .children[0] as h.Element;
  // assertEquals(a.properties.title, undefined);
  // assertEquals(a.properties.href, "https://example.com");
});

Deno.test("mdastToHast: image src / alt / title", () => {
  assertHastMatch('![alt](https://example.com/img.png "caption")');
  // const img = (hast('![alt](https://example.com/img.png "caption")')
  //   .children[0] as h.Element)
  //   .children[0];
  // assertEquals(
  //   img,
  //   el("img", {
  //     src: "https://example.com/img.png",
  //     alt: "alt",
  //     title: "caption",
  //   }, []),
  // );
});

Deno.test("mdastToHast: image title なし", () => {
  assertHastMatch("![alt](https://example.com/img.png)");
  // const img =
  //   (hast("![alt](https://example.com/img.png)").children[0] as h.Element)
  //     .children[0] as h.Element;
  // assertEquals(img.properties.title, undefined);
  // assertEquals(img.properties.alt, "alt");
});

// ---- 参照解決 ----

Deno.test("mdastToHast: linkReference → definition 解決", () => {
  assertHastMatch('[click][ref]\n\n[ref]: https://example.com "Title"');
  // const md = '[click][ref]\n\n[ref]: https://example.com "Title"';
  // const a = (hast(md).children[0] as h.Element).children[0] as h.Element;
  // assertEquals(a.tagName, "a");
  // assertEquals(a.properties.href, "https://example.com");
  // assertEquals(a.properties.title, "Title");
  // assertEquals((a.children[0] as h.Text).value, "click");
});

Deno.test("mdastToHast: imageReference → definition 解決", () => {
  assertHastMatch("![alt][pic]\n\n[pic]: https://example.com/img.png");
  // const md = "![alt][pic]\n\n[pic]: https://example.com/img.png";
  // const img = (hast(md).children[0] as h.Element).children[0] as h.Element;
  // assertEquals(img.tagName, "img");
  // assertEquals(img.properties.src, "https://example.com/img.png");
  // assertEquals(img.properties.alt, "alt");
});

Deno.test("mdastToHast: definition 自体は出力されない", () => {
  assertHastMatch("[ref]: https://example.com");
  // const tree = hast("[ref]: https://example.com");
  // assertEquals(tree.children.length, 0);
});

// ---- mdast-util-to-hast との HTML 一致確認 ----

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致 (見出し+段落+コード)", () => {
  assertHtmlMatch(
    '# Title\n\nParagraph with **bold** and *italic*.\n\n```js\nconsole.log("hi")\n```',
  );
});

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致 (リスト+リンク+画像)", () => {
  assertHtmlMatch(
    "- [link](https://example.com)\n- ![alt](https://example.com/img.png)\n- `code`",
  );
});

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致 (blockquote+thematicBreak)", () => {
  assertHtmlMatch("> A quote with **bold**.\n\n---\n\nAfter break.");
});

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致 (ordered list + linkReference)", () => {
  assertHtmlMatch(
    '1. First\n2. Second with [ref][link]\n\n[link]: https://example.com "Ref"',
  );
});

Deno.test("mdastToHast: HTML 出力が mdast-util-to-hast と一致 (task list)", () => {
  assertHtmlMatch("- [x] done\n- [ ] todo\n- normal");
});
