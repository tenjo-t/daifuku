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

type DefMap = Map<string, { url: string; title: string | null }>;

// NL テキストノードはツリー内で不変なので共有して GC 圧を下げる
const NL = Object.freeze({ type: "text", value: "\n" });

function el(
  tag: string,
  props: h.Properties,
  kids: h.ElementContent[],
): h.Element {
  return { type: "element", tagName: tag, properties: props, children: kids };
}

function tx(v: string): h.Text {
  return { type: "text", value: v };
}

/** MDAST ツリーを HAST ツリーに変換する。 */
export function mdastToHast(tree: md.Nodes): h.Nodes {
  const defs: DefMap = new Map();
  collectDefs(tree, defs);
  return conv(tree, defs) ?? { type: "root", children: [] };
}

function collectDefs(node: md.Nodes, out: DefMap): void {
  if (node.type === "definition") {
    out.set(node.identifier, {
      url: node.url ?? "",
      title: node.title ?? null,
    });
  }
  const c: md.RootContent[] | undefined = (node as md.Root).children;
  if (c) { for (let i = 0; i < c.length; i++) collectDefs(c[i], out); }
}

function mapKids(
  nodes: md.RootContent[],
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

function conv(n: md.Nodes, defs: DefMap): h.Nodes | null {
  switch (n.type) {
    // ---- ブロック ----

    case "root":
      return {
        type: "root",
        children: mapKids(n.children ?? [], defs, true),
      };

    case "paragraph":
      return el(
        "p",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );

    case "heading":
      return el(
        `h${n.depth}`,
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );

    case "thematicBreak":
      return el("hr", {}, []);

    case "blockquote": {
      const cs = mapKids(n.children ?? [], defs, true) as h.ElementContent[];
      const out: h.ElementContent[] = [NL];
      for (let i = 0; i < cs.length; i++) {
        out.push(cs[i]);
        out.push(NL);
      }
      return el("blockquote", {}, out);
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
      return el(n.ordered ? "ol" : "ul", props, out);
    }

    // listItem が list 外に現れた場合のフォールバック
    case "listItem":
      return convListItem(n, defs, false);

    case "html":
      return { type: "raw", value: n.value ?? "" } as Raw;

    case "code": {
      const props: h.Properties = {};
      if (n.lang) props.className = [`language-${n.lang}`];
      return el("pre", {}, [el("code", props, [tx(`${n.value ?? ""}\n`)])]);
    }

    case "definition":
      return null;

    // ---- インライン ----

    case "text":
      return tx(n.value ?? "");

    case "emphasis":
      return el(
        "em",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );

    case "strong":
      return el(
        "strong",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );

    case "inlineCode":
      return el("code", {}, [tx(n.value ?? "")]);

    case "break":
      return el("br", {}, []);

    case "delete":
      return el(
        "del",
        {},
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );

    case "link": {
      const props: h.Properties = { href: n.url ?? "" };
      if (n.title) props.title = n.title;
      return el(
        "a",
        props,
        mapKids(n.children ?? [], defs, false) as h.ElementContent[],
      );
    }

    case "image": {
      const props: h.Properties = { src: n.url ?? "", alt: n.alt ?? "" };
      if (n.title) props.title = n.title;
      return el("img", props, []);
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
      );
    }

    case "imageReference": {
      const def = defs.get(n.identifier);
      if (!def) return null;
      const props: h.Properties = { src: def.url, alt: n.alt ?? "" };
      if (def.title) props.title = def.title;
      return el("img", props, []);
    }

    // ---- GFM テーブル ----

    case "table": {
      const rows = n.children ?? [];
      if (rows.length === 0) return el("table", {}, [NL]);
      const headRow = rows[0];
      const thCells = (headRow.children ?? []).map((c) =>
        el(
          "th",
          {},
          mapKids(c.children ?? [], defs, true) as h.ElementContent[],
        )
      );
      const thead = el("thead", {}, [NL, el("tr", {}, thCells), NL]);
      const tbodyRows: h.ElementContent[] = [NL];
      for (let i = 1; i < rows.length; i++) {
        const tds = (rows[i].children ?? []).map((c) =>
          el(
            "td",
            {},
            mapKids(c.children ?? [], defs, true) as h.ElementContent[],
          )
        );
        tbodyRows.push(el("tr", {}, tds));
        tbodyRows.push(NL);
      }
      return el("table", {}, [NL, thead, NL, el("tbody", {}, tbodyRows), NL]);
    }

    case "tableRow":
      return el(
        "tr",
        {},
        mapKids(n.children ?? [], defs, true) as h.ElementContent[],
      );

    case "tableCell":
      return el(
        "td",
        {},
        mapKids(n.children ?? [], defs, true) as h.ElementContent[],
      );

    // footnote は null（末尾収集は未実装）
    case "footnoteDefinition":
    case "footnoteReference":
      return null;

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
    const inputProps: h.Properties = { type: "checkbox", disabled: true };
    if (checked) inputProps.checked = true;
    return el("li", { className: ["task-list-item"] }, [
      el("input", inputProps, []),
      tx(" "),
      ...inner,
    ]);
  }
  return el("li", {}, inner);
}
