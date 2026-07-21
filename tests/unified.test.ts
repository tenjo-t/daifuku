import { assertEquals, assertMatch } from "@std/assert";
import { unified } from "unified";
import rehypeStringify from "rehype-stringify";
import type { Code, Heading, Root as MdastRoot, Table, Text } from "mdast";
import type { Root as HastRoot } from "hast";
import { init } from "../js/mod.ts";
import { markdownParse, mdastToHast } from "../js/unified.ts";

await init();

Deno.test("markdownParse", async (t) => {
  await t.step("heading", () => {
    const tree = unified().use(markdownParse).parse("# Hello") as MdastRoot;
    assertEquals(tree.type, "root");
    const h = tree.children[0] as Heading;
    assertEquals(h.type, "heading");
    assertEquals(h.depth, 1);
    assertEquals((h.children[0] as Text).value, "Hello");
  });

  await t.step("code block with lang", () => {
    const tree = unified()
      .use(markdownParse)
      .parse("```js\nconsole.log('hi');\n```") as MdastRoot;
    const code = tree.children[0] as Code;
    assertEquals(code.type, "code");
    assertEquals(code.lang, "js");
    assertEquals(code.value, "console.log('hi');");
  });

  await t.step("gfm: { tables: true } enables tables", () => {
    const src = "| a | b |\n|---|---|\n| 1 | 2 |";
    const tree = unified()
      .use(markdownParse, { gfm: { tables: true } })
      .parse(src) as MdastRoot;
    assertEquals((tree.children[0] as Table).type, "table");
  });

  await t.step("gfm: true enables tables", () => {
    const src = "| a | b |\n|---|---|\n| 1 | 2 |";
    const tree = unified()
      .use(markdownParse, { gfm: true })
      .parse(src) as MdastRoot;
    assertEquals((tree.children[0] as Table).type, "table");
  });
});

Deno.test("mdastToHast", async (t) => {
  await t.step("produces hast root", async () => {
    const processor = unified().use(markdownParse).use(mdastToHast);
    const mdast = processor.parse("# Hello") as MdastRoot;
    const hast = await processor.run(mdast) as HastRoot;
    assertEquals(hast.type, "root");
    assertEquals(hast.children.length > 0, true);
  });
});

Deno.test("full pipeline", async (t) => {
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

  await t.step("heading", async () => {
    assertEquals(await process("# Hello"), "<h1>Hello</h1>");
  });

  await t.step("paragraph with inline markup", async () => {
    assertEquals(
      await process("Hello **world**!"),
      "<p>Hello <strong>world</strong>!</p>",
    );
  });

  await t.step("code block", async () => {
    assertMatch(
      await process("```js\nconsole.log('hi');\n```"),
      /<code class="language-js">/,
    );
  });

  await t.step("gfm table", async () => {
    const html = await process("| a | b |\n|---|---|\n| 1 | 2 |", {
      gfm: { tables: true },
    });
    assertMatch(html, /<table>/);
    assertMatch(html, /<td>1<\/td>/);
  });
});
