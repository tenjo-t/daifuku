import type { VFile } from "vfile";
import type { Processor } from "unified";
import type { Root as HastRoot } from "hast";
import type { Root as MdastRoot } from "mdast";
import {
  markdownToMdast,
  materializeMdastTree,
  mdastToHast as toHast,
  type Options,
} from "./mod.ts";

export function markdownParse(this: Processor, options?: Options) {
  this.parser = function (document) {
    using mdast = markdownToMdast(String(document ?? ""), options);
    return materializeMdastTree(mdast.to_buffer());
  };
}

export function mdastToHast(
  destination?: Processor,
): (tree: MdastRoot, file: VFile) => Promise<void> | HastRoot {
  if (destination && "run" in destination) {
    return async function (tree: MdastRoot, file: VFile) {
      const hastTree = toHast(tree);
      await destination.run(hastTree, file);
    };
  }
  return function (tree: MdastRoot, _file: VFile) {
    return toHast(tree) as HastRoot;
  };
}
