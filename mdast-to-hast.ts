/**
 * mdast-to-hast.ts
 *
 * Speed-optimized MDAST → HAST converter for the CommonMark + GFM subset
 * produced by satteri-pulldown-cmark.
 *
 * mdast-util-to-hast との違い:
 *   - unist-util-* の抽象レイヤーを排除し、直接 switch + 再帰で変換
 *   - ハンドラマップの動的ディスパッチを省いてインライン化
 *   - 定義収集を事前の単一パスで完結させる
 *   - 未実装: footnote の末尾収集（footnoteReference は null を返す）
 */

import type md from "mdast";
import type h from "hast";

/** Info associated with hast raw nodes by the ecosystem. */
export interface RawData extends h.Data {}

/** Raw string of HTML embedded into HTML AST. */
export interface Raw extends h.Literal {
  /** Node type of raw. */
  type: "raw";
  /** Data associated with the hast raw. */
  data?: RawData | undefined;
}

declare module "hast" {
  interface RootContentMap {
    raw: Raw;
  }
}

// satteri-pulldown-cmark が生成する拡張 MDAST ノード型
interface MdastYaml extends md.Literal {
  type: "yaml";
}
interface MdastToml extends md.Literal {
  type: "toml";
}
interface MdastMath extends md.Literal {
  type: "math";
  meta: string | null;
}
interface MdastInlineMath extends md.Literal {
  type: "inlineMath";
}
interface MdastSuperscript extends md.Parent {
  type: "superscript";
}
interface MdastSubscript extends md.Parent {
  type: "subscript";
}

type ExtendedMdastNodes =
  | md.Nodes
  | MdastYaml
  | MdastToml
  | MdastMath
  | MdastInlineMath
  | MdastSuperscript
  | MdastSubscript;

type DefMap = Map<string, { url: string; title: string | null }>;

// NL テキストノードはツリー内で不変なので共有して GC 圧を下げる
const NL = Object.freeze({ type: "text", value: "\n" });

function el(
  tag: string,
  props: h.Properties,
  kids: h.ElementContent[],
  position?: h.Element["position"],
): h.Element {
  const node: h.Element = {
    type: "element",
    tagName: tag,
    properties: props,
    children: kids,
  };
  if (position) node.position = position;
  return node;
}

function tx(v: string, position?: h.Text["position"]): h.Text {
  const node: h.Text = { type: "text", value: v };
  if (position) node.position = position;
  return node;
}

/** MDAST ツリーを HAST ツリーに変換する。 */
export function mdastToHast(tree: ExtendedMdastNodes): h.Nodes {
  const defs: DefMap = new Map();
  collectDefs(tree, defs);
  return conv(tree, defs) ?? { type: "root", children: [] };
}

function collectDefs(node: ExtendedMdastNodes, out: DefMap): void {
  if (node.type === "definition") {
    out.set(node.identifier, {
      url: node.url ?? "",
      title: node.title ?? null,
    });
  }
  const c: ExtendedMdastNodes[] | undefined = (node as md.Root)
    .children as ExtendedMdastNodes[];
  if (c) { for (let i = 0; i < c.length; i++) collectDefs(c[i], out); }
}

function mapKids(
  nodes: ExtendedMdastNodes[],
  defs: DefMap,
  wrap: boolean | "loose",
): h.RootContent[] {
  const out: h.RootContent[] = [];
  if (wrap === "loose") out.push(NL);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const h = conv(node, defs) as h.RootContent;
    if (h !== null) {
      if (wrap && i) out.push(NL);
      out.push(h);
      // mdast-util-to-hast の挙動に合わせ、br の直後に \n テキストを追加する
      if (node.type === "break") out.push(NL);
    }
  }
  if (wrap === "loose") out.push(NL);
  return out;
}

function conv(n: ExtendedMdastNodes, defs: DefMap): h.Nodes | null {
  switch (n.type) {
    // ---- ブロック ----

    case "root":
      return {
        type: "root",
        children: mapKids(n.children ?? [], defs, true),
        position: n.position,
      };

    case "paragraph":
      return el(
        "p",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );

    case "heading":
      return el(
        `h${n.depth}`,
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );

    case "thematicBreak":
      return el("hr", {}, [], n.position);

    case "blockquote": {
      const cs = mapKids(n.children ?? [], defs, true) as h.ElementContent[];
      const out: h.ElementContent[] = [NL];
      for (let i = 0; i < cs.length; i++) {
        out.push(cs[i]);
        out.push(NL);
      }
      return el("blockquote", {}, out, n.position);
    }

    case "list": {
      const props: h.Properties = {};
      if (n.ordered && n.start != null && n.start !== 1) props.start = n.start;
      const cs = n.children ?? [];
      const listSpread = !!n.spread;
      // task list を含む場合は contains-task-list クラスを付与（mdast-util-to-hast 互換）
      if (cs.some((c) => c.checked !== null && c.checked !== undefined)) {
        props.className = ["contains-task-list"];
      }
      const out: h.ElementContent[] = [NL];
      for (let i = 0; i < cs.length; i++) {
        const h = convListItem(cs[i], defs, listSpread);
        if (h) {
          out.push(h);
          out.push(NL);
        }
      }
      return el(n.ordered ? "ol" : "ul", props, out, n.position);
    }

    // listItem が list 外に現れた場合のフォールバック
    case "listItem":
      return convListItem(n, defs, false);

    case "html":
      return { type: "raw", value: n.value ?? "", position: n.position } as Raw;

    case "code": {
      const props: h.Properties = {};
      if (n.lang) props.className = [`language-${n.lang}`];
      return el(
        "pre",
        {},
        [el("code", props, [tx(`${n.value ?? ""}\n`)], n.position)],
        n.position,
      );
    }

    case "definition":
      return null;

    // ---- インライン ----

    case "text":
      return tx(n.value ?? "", n.position);

    case "emphasis":
      return el(
        "em",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );

    case "strong":
      return el(
        "strong",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );

    case "inlineCode":
      return el("code", {}, [tx(n.value ?? "", n.position)], n.position);

    case "break":
      return el("br", {}, [], n.position);

    case "delete":
      return el(
        "del",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );

    case "link": {
      const props: h.Properties = { href: n.url ?? "" };
      if (n.title) props.title = n.title;
      return el(
        "a",
        props,
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );
    }

    case "image": {
      const props: h.Properties = { src: n.url ?? "", alt: n.alt ?? "" };
      if (n.title) props.title = n.title;
      return el("img", props, [], n.position);
    }

    case "linkReference": {
      const def = defs.get(n.identifier);
      if (!def) {
        return {
          type: "root",
          children: mapKids(n.children ?? [], defs, true),
        } as h.Root;
      }
      const props: h.Properties = { href: def.url };
      if (def.title) props.title = def.title;
      return el(
        "a",
        props,
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
        n.position,
      );
    }

    case "imageReference": {
      const def = defs.get(n.identifier);
      if (!def) return null;
      const props: h.Properties = { src: def.url, alt: n.alt ?? "" };
      if (def.title) props.title = def.title;
      return el("img", props, [], n.position);
    }

    // ---- GFM テーブル ----

    case "table": {
      const rows = n.children ?? [];
      if (rows.length === 0) return el("table", {}, [NL], n.position);
      const headRow = rows[0];
      const thCells = (headRow.children ?? []).map((c) =>
        el(
          "th",
          {},
          mapKids(c.children ?? [], defs, true) as h.ElementContent[],
          c.position,
        )
      );
      const thead = el("thead", {}, [
        NL,
        el("tr", {}, thCells, headRow.position),
        NL,
      ], headRow.position);
      const tbodyRows: h.ElementContent[] = [NL];
      for (let i = 1; i < rows.length; i++) {
        const tds = (rows[i].children ?? []).map((c) =>
          el(
            "td",
            {},
            mapKids(c.children ?? [], defs, true) as h.ElementContent[],
            c.position,
          )
        );
        tbodyRows.push(el("tr", {}, tds, rows[i].position));
        tbodyRows.push(NL);
      }
      const start = rows[1].position?.start;
      const end = rows[rows.length - 1].position?.end;

      return el(
        "table",
        {},
        [
          NL,
          thead,
          NL,
          el("tbody", {}, tbodyRows, start && end ? { start, end } : undefined),
          NL,
        ],
        n.position,
      );
    }

    case "tableRow":
      return el(
        "tr",
        {},
        mapKids(n.children ?? [], defs, true) as h.ElementContent[],
        n.position,
      );

    case "tableCell":
      return el(
        "td",
        {},
        mapKids(n.children ?? [], defs, true) as h.ElementContent[],
        n.position,
      );

    // footnote は null（末尾収集は未実装）
    case "footnoteDefinition":
    case "footnoteReference":
      return null;

    // ---- 拡張ノード ----

    // frontmatter は HTML 出力しない
    case "yaml":
    case "toml":
      return null;

    case "math":
      return el("pre", {}, [
        el(
          "code",
          { className: ["language-math", "math-display"] },
          [tx((n as MdastMath).value ?? "")],
          n.position,
        ),
      ], n.position);

    case "inlineMath":
      return el(
        "code",
        { className: ["language-math", "math-inline"] },
        [tx((n as MdastInlineMath).value ?? "", n.position)],
        n.position,
      );

    case "superscript":
      return el(
        "sup",
        {},
        mapKids(
          (n as MdastSuperscript).children as ExtendedMdastNodes[],
          defs,
          false,
        ) as h.ElementContent[],
        n.position,
      );

    case "subscript":
      return el(
        "sub",
        {},
        mapKids(
          (n as MdastSubscript).children as ExtendedMdastNodes[],
          defs,
          false,
        ) as h.ElementContent[],
        n.position,
      );

    default:
      return null;
  }
}

function convListItem(
  n: md.ListItem,
  defs: DefMap,
  listSpread: boolean,
): h.Element | null {
  const cs = n.children ?? [];
  const checked = n.checked;
  const isLoose = n.spread || listSpread;
  let inner: h.ElementContent[];

  if (!isLoose) {
    // タイトリスト: paragraph ラッパーを剥がしてインライン化
    inner = [];
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (c.type === "paragraph") {
        const pk = mapKids(c.children ?? [], defs, false) as h.ElementContent[];
        for (let j = 0; j < pk.length; j++) inner.push(pk[j]);
      } else {
        const h = conv(c, defs) as h.ElementContent;
        if (h) inner.push(h);
      }
    }
  } else {
    // ルーズリスト: ブロックをそのまま \n で囲む
    inner = mapKids(cs, defs, "loose") as h.ElementContent[];
  }

  if (checked !== null && checked !== undefined) {
    const inputProps: h.Properties = { type: "checkbox", checked, disabled: true };
    return el("li", { className: ["task-list-item"] }, [
      el("input", inputProps, []),
      tx(" "),
      ...inner,
    ], n.position);
  }
  return el("li", {}, inner, n.position);
}
