import { test } from "node:test";
import assert from "node:assert/strict";
import { type Processor, unified } from "unified";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {
  markdownToMdast,
  materializeMdastTree,
  mdastToHast,
  type Options,
} from "../js/mod.ts";

// JS 側のツリーは remark と同じ形でなければ、既存の remark / rehype プラグインが動かない。

/** remark は省略可能なフィールドを undefined、daifuku は null にするため、両方とも除いて比べる。 */
function dropNullish(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => v === null ? undefined : v),
  );
}

function assertSameAsRemark(
  source: string,
  options?: Options,
  extend: (processor: Processor) => unknown = () => {},
): void {
  using handle = markdownToMdast(source, options);
  const actual = materializeMdastTree(handle.to_buffer());

  const processor = unified().use(remarkParse);
  extend(processor as unknown as Processor);
  const expected = processor.parse(source);
  assert.deepEqual(dropNullish(actual), dropNullish(expected));

  const toHast = unified().use(remarkRehype, { allowDangerousHtml: true });
  assert.deepEqual(
    dropNullish(mdastToHast(actual)),
    dropNullish(toHast.runSync(expected)),
  );
}

const COMMONMARK: Record<string, string> = {
  "空文字列": "",
  "見出しと段落": "# h1\n\n## h2\n\npara *em* **strong** `code`",
  "リンクと画像": '[a](https://example.com "t") ![alt](/i.png "t")',
  "空の URL と alt": "[a]() ![](/i.png)",
  "URL のエンコード": "[a](</my url>) <https://example.com?a=\\*>",
  "参照は最初の定義を使う": "[a] ![a]\n\n[a]: /first\n[a]: /second",
  "tight list": "- a\n- b\n\n3. c\n4. d",
  "loose list": "- a\n\n- b",
  "引用と区切り線": "> quote\n\n---",
  "改行": "a  \nb\\\nc",
  "コードブロック": "```js meta\nconst x = 1;\n```\n\n```\n```",
  "HTML": "<div>x</div>\n\na <b>c</b>",
  "絵文字と日本語の位置情報": "# 😀 a **b** c\n\n日本語 *x* 😀 [l](u)",
};

for (const [name, source] of Object.entries(COMMONMARK)) {
  test(`remark とツリーが一致する: ${name}`, () => assertSameAsRemark(source));
}

const GFM: Record<string, string> = {
  "取り消し線": "~~text~~",
  "表": "| a | b | c |\n|:--|:-:|---|\n| d | ~~e~~ | f |",
  "タスクリスト": "- [x] a\n- [ ] b\n- c",
  "脚注": "a[^1] b[^n] c[^1]\n\n[^1]: one\n\n[^n]: two **bold**",
};

for (const [name, source] of Object.entries(GFM)) {
  test(`remark-gfm とツリーが一致する: ${name}`, () =>
    assertSameAsRemark(source, { gfm: true }, (p) => p.use(remarkGfm)));
}

test("remark-math とツリーが一致する", () =>
  assertSameAsRemark("a $x^2$ b\n\n$$\ny\n$$", { math: true }, (p) =>
    p.use(remarkMath)));

test("remark-directive とツリーが一致する", () =>
  assertSameAsRemark(
    ":::note[T]{#a .b k=v}\nhi\n:::\n\n::leaf{x=1}\n\na :t[z] b",
    { directive: true },
    (p) => p.use(remarkDirective),
  ));

test("superscript / subscript を sup / sub に変換する", () => {
  using handle = markdownToMdast("x^2^ H~2~O", {
    superscript: true,
    subscript: true,
  });
  const hast = mdastToHast(materializeMdastTree(handle.to_buffer()));
  const tags = JSON.stringify(hast).match(/"tagName":"\w+"/g);
  assert.deepEqual(tags, ['"tagName":"p"', '"tagName":"sup"', '"tagName":"sub"']);
});

test("別種のバッファは TypeError になる", () => {
  assert.throws(() => materializeMdastTree(new Uint8Array(64)), TypeError);
});
