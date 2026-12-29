import type md from "mdast";
import type h from "hast";
import { toHast } from "mdast-util-to-hast";

export type { Raw } from "mdast-util-to-hast";

// satteri-pulldown-cmark が生成する拡張 MDAST ノード型
export interface MdastYaml extends md.Literal {
  type: "yaml";
}
export interface MdastToml extends md.Literal {
  type: "toml";
}
export interface MdastMath extends md.Literal {
  type: "math";
  meta: string | null;
}
export interface MdastInlineMath extends md.Literal {
  type: "inlineMath";
}
export interface MdastSuperscript extends md.Parent {
  type: "superscript";
}
export interface MdastSubscript extends md.Parent {
  type: "subscript";
}

export type ExtendedMdastNodes =
  | md.Nodes
  | MdastYaml
  | MdastToml
  | MdastMath
  | MdastInlineMath
  | MdastSuperscript
  | MdastSubscript;

/** Convert an MDAST tree to a HAST tree. HTML in Markdown is kept as `raw` nodes. */
export function mdastToHast(tree: ExtendedMdastNodes): h.Nodes {
  return toHast(tree as md.Nodes, { allowDangerousHtml: true });
}
