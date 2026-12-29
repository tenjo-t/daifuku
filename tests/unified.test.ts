import { test } from "node:test";
import assert from "node:assert/strict";
import { unified } from "unified";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import { remarkAlert } from "remark-github-blockquote-alert";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { visit } from "unist-util-visit";
import type { Code, Heading, Root as MdastRoot, Table, Text } from "mdast";
import type { Root as HastRoot } from "hast";
import { markdownParse, mdastToHast } from "../js/unified.ts";

test("markdownParse", async (t) => {
  await t.test("heading", () => {
    const tree = unified().use(markdownParse).parse("# Hello") as MdastRoot;
    assert.deepEqual(tree.type, "root");
    const h = tree.children[0] as Heading;
    assert.deepEqual(h.type, "heading");
    assert.deepEqual(h.depth, 1);
    assert.deepEqual((h.children[0] as Text).value, "Hello");
  });

  await t.test("code block with lang", () => {
    const tree = unified()
      .use(markdownParse)
      .parse("```js\nconsole.log('hi');\n```") as MdastRoot;
    const code = tree.children[0] as Code;
    assert.deepEqual(code.type, "code");
    assert.deepEqual(code.lang, "js");
    assert.deepEqual(code.value, "console.log('hi');");
  });

  await t.test("gfm: { tables: true } enables tables", () => {
    const src = "| a | b |\n|---|---|\n| 1 | 2 |";
    const tree = unified()
      .use(markdownParse, { gfm: { tables: true } })
      .parse(src) as MdastRoot;
    assert.deepEqual((tree.children[0] as Table).type, "table");
  });

  await t.test("gfm: true enables tables", () => {
    const src = "| a | b |\n|---|---|\n| 1 | 2 |";
    const tree = unified()
      .use(markdownParse, { gfm: true })
      .parse(src) as MdastRoot;
    assert.deepEqual((tree.children[0] as Table).type, "table");
  });
});

test("mdastToHast", async (t) => {
  await t.test("produces hast root", async () => {
    const processor = unified().use(markdownParse).use(mdastToHast);
    const mdast = processor.parse("# Hello") as MdastRoot;
    const hast = await processor.run(mdast) as HastRoot;
    assert.deepEqual(hast.type, "root");
    assert.deepEqual(hast.children.length > 0, true);
  });
});

test("full pipeline", async (t) => {
  const process = (
    src: string,
    options?: Parameters<typeof markdownParse>[0],
  ) =>
    unified()
      .use(markdownParse, options)
      .use(mdastToHast)
      .use(rehypeStringify)
      .process(src)
      .then((r) => String(r).trim());

  await t.test("heading", async () => {
    assert.deepEqual(await process("# Hello"), "<h1>Hello</h1>");
  });

  await t.test("paragraph with inline markup", async () => {
    assert.deepEqual(
      await process("Hello **world**!"),
      "<p>Hello <strong>world</strong>!</p>",
    );
  });

  await t.test("code block", async () => {
    assert.match(
      await process("```js\nconsole.log('hi');\n```"),
      /<code class="language-js">/,
    );
  });

  await t.test("gfm table", async () => {
    const html = await process("| a | b |\n|---|---|\n| 1 | 2 |", {
      gfm: { tables: true },
    });
    assert.match(html, /<table>/);
    assert.match(html, /<td>1<\/td>/);
  });
});

test("既存プラグインの出力が remark と一致する", async (t) => {
  /** `:::note` を `<aside>` にする、remark-directive の README と同じ形のプラグイン。 */
  const directiveToAside = () => (tree: MdastRoot) => {
    visit(tree, (node) => {
      if (node.type === "containerDirective") {
        node.data = { hName: "aside", hProperties: { className: [node.name] } };
      }
    });
  };

  const source = [
    "# Héllo 😀",
    "> [!NOTE]\n> alert",
    "a $x^2$",
    "$$\ny\n$$",
    ":::note\nhi\n:::",
    "| a |\n|:-:|\n| ~~b~~ |",
  ].join("\n\n");

  const expected = String(
    await unified()
      .use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)
      .use(remarkAlert).use(directiveToAside)
      .use(remarkRehype)
      .use(rehypeSlug).use(rehypeKatex).use(rehypeStringify)
      .process(source),
  );
  const parse = () =>
    unified()
      .use(markdownParse, { gfm: true, math: true, directive: true })
      .use(remarkAlert).use(directiveToAside);

  await t.test("mdastToHast", async () => {
    const actual = await parse().use(mdastToHast)
      .use(rehypeSlug).use(rehypeKatex).use(rehypeStringify).process(source);
    assert.equal(String(actual), expected);
  });

  await t.test("remark-rehype", async () => {
    const actual = await parse().use(remarkRehype)
      .use(rehypeSlug).use(rehypeKatex).use(rehypeStringify).process(source);
    assert.equal(String(actual), expected);
  });

  assert.match(expected, /<aside class="note">/);
  assert.match(expected, /markdown-alert-note/);
  assert.match(expected, /class="katex"/);
});
