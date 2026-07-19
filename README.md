# daifuku

A fast, CommonMark-compliant Markdown processing pipeline compiled to WebAssembly.

Markdown → MDAST → HAST → HTML / plain text, exposed as four independent functions that can be called at any stage.

## Installation

```ts
// Deno / JSR
import {
  init,
  markdownToMdast,
  mdastHandleToHastHandle,
  hastHandleToHtml,
} from "jsr:@tenjo/daifuku";

// npm (Node.js / Bun)
// npm install @tenjo/daifuku
import { init, markdownToMdast, mdastHandleToHastHandle, hastHandleToHtml } from "@tenjo/daifuku";
```

## Quick start

```ts
import {
  init,
  markdownToMdast,
  mdastHandleToHastHandle,
  hastHandleToHtml,
  hastHandleToText,
} from "@tenjo/daifuku";

// Initialize the WASM module once at startup
await init();

// Markdown → HTML
{
  using mdast = markdownToMdast("# Hello, *world*!");
  using hast = mdastHandleToHastHandle(mdast);
  console.log(hastHandleToHtml(hast));
  // → <h1>Hello, <em>world</em>!</h1>
}

// Markdown → plain text
{
  using mdast = markdownToMdast("# Hello, *world*!");
  using hast = mdastHandleToHastHandle(mdast);
  console.log(hastHandleToText(hast));
  // → Hello, world!
}
```

Handles are Rust-owned objects. Use the `using` declaration (explicit resource management) or call `.free()` manually to release memory.

## GFM and other extensions

All extensions are disabled by default. Pass an `Options` object as the second argument to enable them.

```ts
// Enable all GFM features at once
using mdast = markdownToMdast(source, { gfm: true });

// Or enable individual features
using mdast = markdownToMdast(source, {
  gfm: { tables: true, footnotes: true },
  math: true,
  smartPunctuation: true,
});
```

## Accessing the AST as a JS object

To work with the AST on the JS side, materialize it from the binary buffer:

```ts
import { init, markdownToMdast, materializeMdastTree, mdastToHast } from "@tenjo/daifuku";

await init();

using mdast = markdownToMdast("**bold**");
const mdastJs = materializeMdastTree(mdast.to_buffer()); // md.Root
const hastJs = mdastToHast(mdastJs); // h.Root
```

## Building from source

Requires [Rust](https://www.rust-lang.org/tools/install), [wasm-pack](https://rustwasm.github.io/wasm-pack/), and [Deno](https://deno.com/).

```sh
deno task build:wasm
```

The compiled WASM and JS glue code are output to `wasm/`.

## License

MIT — see [LICENSE](./LICENSE).

This project uses [satteri](https://github.com/bruits/satteri) (MIT, Bruits contributors) as its underlying parser and AST library.
