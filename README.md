# daifuku

A fast, CommonMark-compliant Markdown processing pipeline compiled to WebAssembly.

Markdown → MDAST → HAST → HTML / plain text, exposed as four independent functions that can be called at any stage. `markdownToHtml` converts Markdown to HTML in one call.

## Installation

Requires Node.js 22.12 or later.

```sh
npm install @tenjot/daifuku
```

## Quick start

```ts
import { markdownToHtml } from "@tenjot/daifuku";

console.log(markdownToHtml("# Hello, *world*!"));
// → <h1>Hello, <em>world</em>!</h1>
```

`markdownToHtml` is the fastest way to get HTML. To use the result of an intermediate step, call the steps separately:

```ts
import {
  markdownToMdast,
  mdastHandleToHastHandle,
  hastHandleToHtml,
  hastHandleToText,
} from "@tenjot/daifuku";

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

All extensions are disabled by default. Pass an `Options` object as the second argument of `markdownToHtml` or `markdownToMdast` to enable them.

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
import { markdownToMdast, materializeMdastTree, mdastToHast } from "@tenjot/daifuku";

using mdast = markdownToMdast("**bold**");
const mdastJs = materializeMdastTree(mdast.to_buffer()); // md.Root
const hastJs = mdastToHast(mdastJs); // h.Root
```

The trees have the same shape and positions as the trees that remark produces.

## Using remark and rehype plugins

`@tenjot/daifuku/unified` replaces `remark-parse` in a [unified](https://unifiedjs.com/) pipeline. This example adds heading IDs and highlights code with [Shiki](https://shiki.style/):

```ts
import { unified } from "unified";
import rehypeShiki from "@shikijs/rehype";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import { markdownParse, mdastToHast } from "@tenjot/daifuku/unified";

const file = await unified()
  .use(markdownParse, { gfm: true })
  .use(mdastToHast)
  .use(rehypeSlug)
  .use(rehypeShiki, { theme: "vitesse-dark" })
  .use(rehypeStringify)
  .process("# Hello\n\n```js\nconst x = 1;\n```");

console.log(String(file));
```

Plugins that transform a tree work without changes. Do not add plugins that extend the `remark-parse` syntax, such as `remark-gfm`, `remark-math`, and `remark-directive`. Turn on the matching daifuku option instead.

## Building from source

Requires [Rust](https://www.rust-lang.org/tools/install) and [Node.js](https://nodejs.org/) 24 or later. The tests run the TypeScript sources directly, and the sources use `using` declarations that Node.js 22 cannot parse.

```sh
npm install
npm run build
npm test
```

`npm run build` runs these two steps, which you can also run one at a time:

| Command | Output |
|---|---|
| `npm run build:wasm` | WASM and its JS glue code in `wasm/` |
| `npm run build:js` | JavaScript and type declarations in `dist/` |

## License

MIT — see [LICENSE](./LICENSE).

This project uses [satteri](https://github.com/bruits/satteri) (MIT, Bruits contributors) as its underlying parser and AST library.
