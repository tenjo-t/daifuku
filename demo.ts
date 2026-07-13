import {
  hast_to_html,
  init,
  markdownToMdast,
  materializeMdastTree,
  mdast_to_hast,
  mdastToHast,
} from "@tenjo/daifuku";
import { toHtml } from "hast-util-to-html";

await init();

console.log(
  "[wasm]",
  hast_to_html(mdast_to_hast(markdownToMdast("$$\n\\sum\n$$", { math: true }))),
);

console.log(
  "[js]  ",
  toHtml(
    mdastToHast(
      materializeMdastTree(
        markdownToMdast("$$\n\\sum\n$$", { math: true }).to_buffer(),
      ),
    ),
  ),
);
