import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  hastHandleToHtml,
  highlightCodeBlocks,
  markdownToMdast,
  materializeMdastTree,
  mdastHandleToHastHandle,
} from "../js/mod.ts";

test("highlightCodeBlocks", async (t) => {
  await t.test("code block is replaced with html node", async () => {
    using mdast = markdownToMdast("```js\nconsole.log('hi');\n```");
    using highlighted = await highlightCodeBlocks(mdast);

    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children[0].type, "html");
  });

  await t.test("highlighted html contains syntect markup", async () => {
    using mdast = markdownToMdast("```js\nconsole.log('hi');\n```");
    using highlighted = await highlightCodeBlocks(mdast);

    const tree = materializeMdastTree(highlighted.to_buffer());
    const html = (tree.children[0] as { type: string; value: string }).value;
    assert.match(html, /<pre/);
    assert.match(html, /console/);
  });

  await t.test("non-code nodes are preserved", async () => {
    using mdast = markdownToMdast("# Hello\n\n```js\nconst x = 1;\n```");
    using highlighted = await highlightCodeBlocks(mdast);

    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children[0].type, "heading");
    assert.deepEqual(tree.children[1].type, "html");
  });

  await t.test("no code blocks - mdast is unchanged", async () => {
    using mdast = markdownToMdast("# Hello\n\nWorld");
    using highlighted = await highlightCodeBlocks(mdast);

    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children.length, 2);
    assert.deepEqual(tree.children[0].type, "heading");
    assert.deepEqual(tree.children[1].type, "paragraph");
  });

  await t.test("unknown language falls back to plain text", async () => {
    using mdast = markdownToMdast("```xyzlang\nhello world\n```");
    // xyzlang は manifest にも default set にもないのでプレーンテキスト
    using highlighted = await highlightCodeBlocks(mdast, {
      loader: async (_lang) => null,
    });

    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children[0].type, "html");
    const html = (tree.children[0] as { type: string; value: string }).value;
    assert.match(html, /hello world/);
  });

  await t.test("no lang - treated as plain text", async () => {
    using mdast = markdownToMdast("```\nhello\n```");
    using highlighted = await highlightCodeBlocks(mdast);

    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children[0].type, "html");
  });

  await t.test("end-to-end pipeline with highlighting", async () => {
    using mdast = markdownToMdast("```js\nconst x = 1;\n```");
    using highlighted = await highlightCodeBlocks(mdast);
    using hast = mdastHandleToHastHandle(highlighted);
    const html = hastHandleToHtml(hast);
    assert.match(html, /<pre/);
    assert.match(html, /const/);
  });

  for (const lang of ["cs", "c#"]) {
    await t.test(`bundled C# syntax is used for "${lang}"`, async () => {
      using mdast = markdownToMdast(`\`\`\`${lang}\nclass A {}\n\`\`\``);
      using highlighted = await highlightCodeBlocks(mdast);

      const tree = materializeMdastTree(highlighted.to_buffer());
      const html = (tree.children[0] as { type: string; value: string }).value;
      // Plain text is emitted as a single span; a real syntax splits the tokens.
      assert.match(html, />class ?<\/span>/);
    });
  }

  await t.test("custom loader is called for unknown language", async () => {
    const called: string[] = [];
    using mdast = markdownToMdast("```mylang\nfoo bar\n```");
    using highlighted = await highlightCodeBlocks(mdast, {
      loader: async (lang) => {
        called.push(lang);
        return null;
      },
    });
    assert.deepEqual(called, ["mylang"]);
    // still produces html node (plain text fallback)
    const tree = materializeMdastTree(highlighted.to_buffer());
    assert.deepEqual(tree.children[0].type, "html");
  });
});

// An endless loop inside WebAssembly blocks the event loop, so a test timeout cannot
// stop it. Highlight in a child process that can be killed instead.
function highlightInChild(markdown: string): string {
  const script = `
    import { highlightCodeBlocks, markdownToMdast, materializeMdastTree } from
      ${JSON.stringify(new URL("../js/mod.ts", import.meta.url).href)};
    const mdast = markdownToMdast(process.argv[1]);
    const tree = materializeMdastTree((await highlightCodeBlocks(mdast)).to_buffer());
    process.stdout.write(tree.children[0].value);
  `;
  const { status, signal, stdout, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script, "--", markdown],
    { encoding: "utf8", timeout: 10_000, killSignal: "SIGKILL" },
  );
  assert.equal(signal, null, "highlighting did not finish in time");
  assert.equal(status, 0, stderr);
  return stdout.replace(/<[^>]*>/g, "").trim();
}

test("js block comment at the end of a line does not loop forever", async (t) => {
  const cases = {
    "after an expression": "a /** b */",
    "unterminated on the line": "a /* b\n*/ + c",
    "indented after a return statement":
      "function f() {\n  return start\n\n  /** @type {State} */\n  function open() {}\n}",
    "after a variable declaration": "let a = 1 /* b */\nlet c",
  };
  for (const [name, code] of Object.entries(cases)) {
    await t.test(name, () => {
      assert.equal(highlightInChild("```js\n" + code + "\n```"), code);
    });
  }
});
