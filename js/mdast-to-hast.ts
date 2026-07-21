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

// declare module "hast" {
//   interface RootContentMap {
//     raw: Raw;
//   }
// }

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

type DefMap = Map<string, { url: string; title: string | null }>;

interface FnCtx {
  defs: Map<string, md.FootnoteDefinition>;
  order: Map<string, number>; // identifier → 1-based 出現順
  count: number;
}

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

/** Convert an MDAST tree to a HAST tree. */
export function mdastToHast(tree: ExtendedMdastNodes): h.Nodes | Raw {
  const defs: DefMap = new Map();
  const fnCtx: FnCtx = { defs: new Map(), order: new Map(), count: 0 };
  collectDefs(tree, defs, fnCtx.defs);
  return conv(tree, defs, fnCtx) ?? { type: "root", children: [] };
}

function collectDefs(
  node: ExtendedMdastNodes,
  out: DefMap,
  fnDefs: Map<string, md.FootnoteDefinition>,
): void {
  if (node.type === "definition") {
    out.set(node.identifier, {
      url: node.url ?? "",
      title: node.title ?? null,
    });
  } else if (node.type === "footnoteDefinition") {
    if (!fnDefs.has(node.identifier)) {
      fnDefs.set(node.identifier, node as md.FootnoteDefinition);
    }
  }
  const c = (node as md.Root).children as ExtendedMdastNodes[] | undefined;
  if (c) { for (let i = 0; i < c.length; i++) collectDefs(c[i], out, fnDefs); }
}

function mapKids(
  nodes: ExtendedMdastNodes[],
  defs: DefMap,
  fnCtx: FnCtx,
  wrap: boolean | "loose",
): h.RootContent[] {
  const out: h.RootContent[] = [];
  if (wrap === "loose") out.push(NL);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const h = conv(node, defs, fnCtx) as h.RootContent;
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

function conv(
  n: ExtendedMdastNodes,
  defs: DefMap,
  fnCtx: FnCtx,
): h.Nodes | Raw | null {
  switch (n.type) {
    // ---- ブロック ----

    case "root": {
      const kids = mapKids(n.children ?? [], defs, fnCtx, true);
      const section = buildFootnoteSection(fnCtx, defs);
      if (section) {
        kids.push(NL);
        kids.push(section);
      }
      return { type: "root", children: kids, position: n.position };
    }

    case "paragraph":
      return el(
        "p",
        {},
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
        n.position,
      );

    case "heading":
      return el(
        `h${n.depth}`,
        {},
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
        n.position,
      );

    case "thematicBreak":
      return el("hr", {}, [], n.position);

    case "blockquote": {
      const cs = mapKids(
        n.children ?? [],
        defs,
        fnCtx,
        true,
      ) as h.ElementContent[];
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
        const h = convListItem(cs[i], defs, fnCtx, listSpread);
        if (h) {
          out.push(h);
          out.push(NL);
        }
      }
      return el(n.ordered ? "ol" : "ul", props, out, n.position);
    }

    // listItem が list 外に現れた場合のフォールバック
    case "listItem":
      return convListItem(n, defs, fnCtx, false);

    case "html":
      return { type: "raw", value: n.value ?? "", position: n.position };

    case "code": {
      const props: h.Properties = {};
      if (n.lang) props.className = [`language-${n.lang}`];
      const codeEl = el("code", props, [tx(`${n.value ?? ""}\n`)], n.position);
      if (n.lang) {
        (codeEl as unknown as Record<string, unknown>).data = { lang: n.lang };
      }
      return el("pre", {}, [codeEl], n.position);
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
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
        n.position,
      );

    case "strong":
      return el(
        "strong",
        {},
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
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
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
        n.position,
      );

    case "link": {
      const props: h.Properties = { href: n.url ?? "" };
      if (n.title) props.title = n.title;
      return el(
        "a",
        props,
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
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
          children: mapKids(n.children ?? [], defs, fnCtx, true),
        } as h.Root;
      }
      const props: h.Properties = { href: def.url };
      if (def.title) props.title = def.title;
      return el(
        "a",
        props,
        mapKids(n.children ?? [], defs, fnCtx, false) as h.ElementContent[],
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

    // ---- GFM footnote ----

    case "footnoteDefinition":
      // ルート変換後に buildFootnoteSection でまとめて出力するため、ここでは消す
      return null;

    case "footnoteReference": {
      let idx = fnCtx.order.get(n.identifier);
      if (idx === undefined) {
        idx = ++fnCtx.count;
        fnCtx.order.set(n.identifier, idx);
      }
      const id = n.identifier;
      return el("sup", {}, [
        el(
          "a",
          {
            href: `#user-content-fn-${id}`,
            id: `user-content-fnref-${id}`,
            dataFootnoteRef: true,
            ariaDescribedBy: ["footnote-label"],
          },
          [tx(String(idx))],
          n.position,
        ),
      ], n.position);
    }

    // ---- GFM テーブル ----

    case "table": {
      const rows = n.children ?? [];
      if (rows.length === 0) return el("table", {}, [NL], n.position);
      const align = n.align ?? [];
      const headRow = rows[0];
      const thKids: h.ElementContent[] = [NL];
      for (let i = 0; i < (headRow.children ?? []).length; i++) {
        const c = headRow.children[i];
        const props: h.Properties = {};
        if (align[i]) props.style = `text-align: ${align[i]}`;
        thKids.push(
          el(
            "th",
            props,
            mapKids(c.children ?? [], defs, fnCtx, true) as h.ElementContent[],
            c.position,
          ),
        );
        thKids.push(NL);
      }
      const thead = el("thead", {}, [
        NL,
        el("tr", {}, thKids, headRow.position),
        NL,
      ], headRow.position);
      const tbodyRows: h.ElementContent[] = [NL];
      for (let i = 1; i < rows.length; i++) {
        const tdKids: h.ElementContent[] = [NL];
        for (let j = 0; j < (rows[i].children ?? []).length; j++) {
          const c = rows[i].children[j];
          const props: h.Properties = {};
          if (align[j]) props.style = `text-align: ${align[j]}`;
          tdKids.push(
            el(
              "td",
              props,
              mapKids(
                c.children ?? [],
                defs,
                fnCtx,
                true,
              ) as h.ElementContent[],
              c.position,
            ),
          );
          tdKids.push(NL);
        }
        tbodyRows.push(el("tr", {}, tdKids, rows[i].position));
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
        mapKids(n.children ?? [], defs, fnCtx, true) as h.ElementContent[],
        n.position,
      );

    case "tableCell":
      return el(
        "td",
        {},
        mapKids(n.children ?? [], defs, fnCtx, true) as h.ElementContent[],
        n.position,
      );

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
        ),
      ], n.position);

    case "inlineMath":
      return el(
        "code",
        { className: ["language-math", "math-inline"] },
        [tx((n as MdastInlineMath).value ?? "")],
        n.position,
      );

    case "superscript":
      return el(
        "sup",
        {},
        mapKids(
          (n as MdastSuperscript).children as ExtendedMdastNodes[],
          defs,
          fnCtx,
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
          fnCtx,
          false,
        ) as h.ElementContent[],
        n.position,
      );

    default:
      return null;
  }
}

function buildFootnoteSection(fnCtx: FnCtx, defs: DefMap): h.Element | null {
  if (fnCtx.order.size === 0) return null;

  const ordered = [...fnCtx.order.entries()].sort((a, b) => a[1] - b[1]);
  const items: h.ElementContent[] = [NL];

  for (const [identifier, idx] of ordered) {
    const def = fnCtx.defs.get(identifier);
    if (!def) continue;

    const defChildren = (def.children ?? []) as ExtendedMdastNodes[];
    const liKids: h.ElementContent[] = [NL];

    const backref = el("a", {
      href: `#user-content-fnref-${identifier}`,
      dataFootnoteBackref: "",
      ariaLabel: `Back to reference ${idx}`,
      className: ["data-footnote-backref"],
    }, [tx("↩")]);

    for (let i = 0; i < defChildren.length; i++) {
      const child = defChildren[i];
      const isLast = i === defChildren.length - 1;

      if (isLast && child.type === "paragraph") {
        const pKids = mapKids(
          child.children as ExtendedMdastNodes[],
          defs,
          fnCtx,
          false,
        ) as h.ElementContent[];
        // 最後のテキストノードに空白を付与してから backref リンクを追加
        const last = pKids[pKids.length - 1];
        if (last && last.type === "text") {
          (last as h.Text).value += " ";
        } else {
          pKids.push(tx(" "));
        }
        pKids.push(backref);
        liKids.push(el("p", {}, pKids, child.position));
      } else {
        const h = conv(child, defs, fnCtx) as h.ElementContent | null;
        if (h) liKids.push(h);
      }
      liKids.push(NL);
    }

    items.push(
      el("li", { id: `user-content-fn-${identifier}` }, liKids, def.position),
    );
    items.push(NL);
  }

  return el("section", { dataFootnotes: true, className: ["footnotes"] }, [
    el("h2", { className: ["sr-only"], id: "footnote-label" }, [
      tx("Footnotes"),
    ]),
    NL,
    el("ol", {}, items),
    NL,
  ]);
}

function convListItem(
  n: md.ListItem,
  defs: DefMap,
  fnCtx: FnCtx,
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
        const pk = mapKids(
          c.children ?? [],
          defs,
          fnCtx,
          false,
        ) as h.ElementContent[];
        for (let j = 0; j < pk.length; j++) inner.push(pk[j]);
      } else {
        const h = conv(c, defs, fnCtx) as h.ElementContent;
        if (h) inner.push(h);
      }
    }
  } else {
    // ルーズリスト: ブロックをそのまま \n で囲む
    inner = mapKids(cs, defs, fnCtx, "loose") as h.ElementContent[];
  }

  if (checked !== null && checked !== undefined) {
    const inputProps: h.Properties = {
      type: "checkbox",
      checked,
      disabled: true,
    };
    return el("li", { className: ["task-list-item"] }, [
      el("input", inputProps, []),
      tx(" "),
      ...inner,
    ], n.position);
  }
  return el("li", {}, inner, n.position);
}
