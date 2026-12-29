import {
  hastHandleToHtml,
  markdownToHtml,
  markdownToMdast,
  materializeHastTree,
  materializeMdastTree,
  mdastHandleToHastHandle,
  mdastToHast,
} from "../js/mod.ts";
import { bench, do_not_optimize, group, run, summary } from "mitata";
import { toHtml } from "hast-util-to-html";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { markdownToHtml as satteriToHtml } from "satteri";

// ---- 初期化 ----

const remarkProcessor = unified()
  .use(remarkParse)
  .use(remarkRehype)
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

// ---- ヘルパー ----

function daifuku_steps(md: string): string {
  using mdast = markdownToMdast(md);
  using hast = mdastHandleToHastHandle(mdast);
  return hastHandleToHtml(hast);
}

function daifuku_mdast_buf(md: string) {
  using mdast = markdownToMdast(md);
  const mdastJs = materializeMdastTree(mdast.to_buffer());
  const hastJs = mdastToHast(mdastJs);
  return toHtml(hastJs);
}

function daifuku_hast_buf(md: string) {
  using mdast = markdownToMdast(md);
  using hast = mdastHandleToHastHandle(mdast);
  const hastJs = materializeHastTree(hast.to_buffer());
  return toHtml(hastJs);
}

function remark_html(md: string): string {
  return String(remarkProcessor.processSync(md));
}

// satteri は GFM などが既定で有効なので、CommonMark だけを処理する条件に揃える。
const SATTERI_OPTIONS = { features: { gfm: false, frontmatter: false } };

function satteri_html(md: string): string {
  return (satteriToHtml(md, SATTERI_OPTIONS) as { html: string }).html;
}

// ---- ステップ分解用の事前計算 ----

function precompute(md: string) {
  using mdast = markdownToMdast(md);
  const mdastJs = materializeMdastTree(mdast.to_buffer());
  return { mdastJs, hastJs: mdastToHast(mdastJs) };
}

const preLarge = precompute(LARGE);

// ---- ベンチマーク ----

for (
  const [label, input] of [
    [G_SMALL, SMALL],
    [G_MEDIUM, MEDIUM],
    [G_LARGE, LARGE],
  ] as [string, string][]
) {
  summary(() =>
    group(label, () => {
      bench("daifuku → html", () => do_not_optimize(markdownToHtml(input)))
        .baseline(true);
      bench(
        "daifuku → mdast → hast → html",
        () => do_not_optimize(daifuku_steps(input)),
      );
      bench(
        "daifuku → mdast+buf → html",
        () => do_not_optimize(daifuku_mdast_buf(input)),
      );
      bench(
        "daifuku → hast+buf → html",
        () => do_not_optimize(daifuku_hast_buf(input)),
      );
      bench("remark  → html", () => do_not_optimize(remark_html(input)));
      bench("satteri → html", () => do_not_optimize(satteri_html(input)));
    })
  );
}

// ---- js-hast パイプラインのステップ分解 ----

summary(() =>
  group(`steps: ${G_LARGE}`, () => {
    bench("① md → mdast(js) [wasm parse + buf materialize]", () => {
      using mdast = markdownToMdast(LARGE);
      do_not_optimize(materializeMdastTree(mdast.to_buffer()));
    }).baseline(true);
    bench(
      "② mdast(js) → hast(js) [mdast-util-to-hast]",
      () => do_not_optimize(mdastToHast(preLarge.mdastJs)),
    );
    bench(
      "③ hast(js) → html [hast-util-to-html]",
      () => do_not_optimize(toHtml(preLarge.hastJs)),
    );
  })
);

await run();
