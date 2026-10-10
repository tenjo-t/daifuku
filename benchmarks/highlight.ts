import {
  hastHandleToHtml,
  highlightCodeBlocks,
  init,
  markdownToMdast,
  materializeHastTree,
  materializeMdastTree,
  mdastHandleToHastHandle,
  mdastToHast,
} from "../js/mod.ts";
import { toHtml } from "hast-util-to-html";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeShiki from "@shikijs/rehype";
import rehypeStringify from "rehype-stringify";
import {
  markdownParse,
  mdastToHast as mdastToHastPlugin,
} from "@tenjo/daifuku/unified";

// ---- 初期化 ----

await init();

const remarkProcessor = unified()
  .use(remarkParse)
  .use(remarkRehype)
  .use(rehypeShiki, { theme: "vitesse-dark" })
  .use(rehypeStringify);

const daifukuProcessor = unified()
  .use(markdownParse)
  .use(mdastToHastPlugin)
  .use(rehypeShiki, { theme: "vitesse-dark" })
  .use(rehypeStringify);

// ---- 入力データ ----

// ~1 KB: 短い README 的な文書
const SMALL = `\
# Getting Started

Welcome to **daifuku**, a fast Markdown processing library built with Rust and WebAssembly.
It provides a four-stage pipeline: Markdown → MDAST → HAST → HTML / plain text.

## Installation

\`\`\`sh
npm install daifuku
\`\`\`

## Quick Start

\`\`\`js
import init, { markdown_to_mdast, mdast_to_hast, hast_to_html } from "daifuku";
await init();

const mdast = markdown_to_mdast("# Hello");
const hast  = mdast_to_hast(mdast);
const html  = hast_to_html(hast);
console.log(html); // <h1>Hello</h1>
\`\`\`

## Why daifuku?

- **CommonMark compliant** — passes the full spec test suite
- **Fast** — Rust core compiled to WASM; no native addons required
- **Composable** — each pipeline stage is an independent function

> The name *daifuku* (大福) is a Japanese sweet. Sweet, fast, and no additives.

See the [documentation](https://example.com/docs) for the full API reference.
`;

// ~10 KB: 技術記事相当の文書（SMALL を構造ごと繰り返して多様な要素を確保）
const SECTION = `\
## Section: Parsing Internals

The parser converts raw Markdown source into an **arena-allocated** AST.
Each node is stored contiguously in memory, which improves cache locality
compared to pointer-chased tree structures.

### Node Layout

Every node occupies a fixed 52-byte slot:

| Field | Type | Description |
|---|---|---|
| \`id\` | u32 | Unique node identifier |
| \`node_type\` | u8 | Discriminant byte |
| \`parent\` | u32 | Parent node id (u32::MAX for root) |
| \`start_offset\` | u32 | Byte offset in the original source |
| \`children_start\` | u32 | Index into the flat children array |
| \`data_offset\` | u32 | Offset into the type-data byte slice |

### Type-Specific Data

Nodes that carry extra information (links, headings, code blocks, …)
store their data in a contiguous \`type_data\` byte buffer.
The codec functions decode these bytes into typed structs:

\`\`\`rust
let d = decode_link_data(arena.get_type_data(node_id));
let url = arena.get_str(d.url);
\`\`\`

> **Note:** Text nodes do *not* use the type-data buffer.
> Their value is read directly from \`source[start_offset..end_offset]\`.

### String Pool

All internable strings (URLs, language identifiers, attribute values) are
stored once in a UTF-8 string pool. Nodes reference them via \`StringRef\`,
a \`(offset: u32, len: u32)\` pair, avoiding repeated heap allocations.

- Pool is append-only during parsing
- Strings are looked up via \`arena.get_str(string_ref)\`
- Empty \`StringRef\` (len == 0) signals an absent optional value

---

`;

const MEDIUM = SMALL + SECTION.repeat(8);

// ~100 KB
const LARGE = MEDIUM.repeat(10);

function byteLabel(s: string): string {
  const b = new TextEncoder().encode(s).length;
  return b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`;
}

const G_SMALL = `small  (${byteLabel(SMALL)})`;
const G_MEDIUM = `medium (${byteLabel(MEDIUM)})`;
const G_LARGE = `large  (${byteLabel(LARGE)})`;

// ---- ウォームアップ: 全言語のシンタックスをロードしてキャッシュ ----

{
  using mdast = markdownToMdast(MEDIUM);
  await highlightCodeBlocks(mdast);
}

// ---- ヘルパー ----

async function daifuku_html(md: string): Promise<string> {
  using mdast = markdownToMdast(md);
  using highlighted = await highlightCodeBlocks(mdast);
  using hast = mdastHandleToHastHandle(highlighted);
  return hastHandleToHtml(hast);
}

async function daifuku_mdast_buf(md: string): Promise<string> {
  using mdast = markdownToMdast(md);
  using highlighted = await highlightCodeBlocks(mdast);
  const mdastJs = materializeMdastTree(highlighted.to_buffer());
  const hastJs = mdastToHast(mdastJs);
  return toHtml(hastJs);
}

async function daifuku_hast_buf(md: string): Promise<string> {
  using mdast = markdownToMdast(md);
  using highlighted = await highlightCodeBlocks(mdast);
  using hast = mdastHandleToHastHandle(highlighted);
  const hastJs = materializeHastTree(hast.to_buffer());
  return toHtml(hastJs);
}

async function remark_html(md: string): Promise<string> {
  return String(await remarkProcessor.process(md));
}

async function daifuku_shiki(md: string): Promise<string> {
  return String(await daifukuProcessor.process(md));
}

// ---- ステップ分解用の事前計算 ----

async function precompute(md: string) {
  const mdast = markdownToMdast(md);
  const highlighted = await highlightCodeBlocks(mdast);
  const hast = mdastHandleToHastHandle(highlighted);
  return { mdast, highlighted, hast };
}

const preLarge = await precompute(LARGE);

// ---- [Group 1] フルパイプライン比較 ----

for (
  const [label, input] of [
    [G_SMALL, SMALL],
    [G_MEDIUM, MEDIUM],
    [G_LARGE, LARGE],
  ] as [string, string][]
) {
  Deno.bench(
    { name: "daifuku → html", group: label, baseline: true },
    async () => {
      await daifuku_html(input);
    },
  );
  Deno.bench({ name: "daifuku → mdast+buf → html", group: label }, async () => {
    await daifuku_mdast_buf(input);
  });
  Deno.bench({ name: "daifuku → hast+buf → html", group: label }, async () => {
    await daifuku_hast_buf(input);
  });
  Deno.bench({ name: "remark  → html", group: label }, async () => {
    await remark_html(input);
  });
  Deno.bench({ name: "daifuku → shiki → html", group: label }, async () => {
    await daifuku_shiki(input);
  });
}

// ---- [Group 2] パイプラインのステップ分解 (LARGE) ----
// highlight_code_blocks の JS ラッパー版 と raw WASM 版の両方を計測し、
// JS オーバーヘッド（manifest 参照・Promise 等）を可視化する。

const G_STEPS = `steps: ${G_LARGE}`;
Deno.bench({ name: "① md → mdast", group: G_STEPS, baseline: true }, () => {
  using _ = markdownToMdast(LARGE);
});
Deno.bench(
  { name: "② mdast → highlighted (JS wrapper)", group: G_STEPS },
  async () => {
    using _ = await highlightCodeBlocks(preLarge.mdast);
  },
);
Deno.bench({ name: "③ highlighted → hast", group: G_STEPS }, () => {
  using _ = mdastHandleToHastHandle(preLarge.highlighted);
});
Deno.bench({ name: "④ hast → html", group: G_STEPS }, () => {
  hastHandleToHtml(preLarge.hast);
});
