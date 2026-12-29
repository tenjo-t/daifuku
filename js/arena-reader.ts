/**
 * arena-reader.ts
 *
 * JS-side materializer for Arena raw buffers produced by
 * `MdastHandle.to_buffer()` and `HastHandle.to_buffer()`.
 *
 * No Rust/WASM call involved: reads the binary format defined in
 * satteri-arena `raw_buffer.rs` / `node.rs` and the codec layouts
 * in satteri-ast `mdast/codec.rs` and `hast/codec.rs`.
 *
 * Node offsets and string refs are UTF-16 code units, so they index JS
 * strings directly and match unist positions.
 */

import type md from "mdast";
import type h from "hast";
import type { Data, Position } from "unist";

// ---- Header (all u32 LE, byte offsets) ----

const MAGIC = 0x5241444d; // "MDAR"
const FORMAT_VERSION = 1;
const KIND_MDAST = 1;
const KIND_HAST = 2;
const OFFSET_UNIT_UTF16 = 0;

const H_MAGIC = 0;
const H_KIND = 4;
const H_FORMAT_VERSION = 8;
const H_OFFSET_UNIT = 12;
const H_NODE_STRUCT_SZ = 16;
const H_NODES_OFF = 24;
const H_CHILDREN_OFF = 32;
const H_TYPE_DATA_OFF = 40;
const H_POOL_LEN = 44;
const H_POOL_OFF = 48;
const H_NODE_DATA_COUNT = 56;
const H_NODE_DATA_OFF = 60;
const H_SIZE = 64;

// ---- ArenaNode field offsets within each slot ----

const N_NODE_TYPE = 4; // u8 (3-byte pad follows)
const N_START_OFFSET = 12;
const N_END_OFFSET = 16;
const N_START_LINE = 20; // 1-indexed (0 = no position)
const N_START_COL = 24;
const N_END_LINE = 28;
const N_END_COL = 32;
const N_CHILDREN_START = 36;
const N_CHILDREN_COUNT = 40;
const N_DATA_OFFSET = 44;

const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** Accessors for one node. `at` is relative to the node's type data. */
interface Fields {
  /** Materialize the children in order. */
  kids(): unknown[];
  u8(at: number): number;
  u32(at: number): number;
  /** Resolve the StringRef (offset: u32, len: u32) at `at`. */
  str(at: number): string;
}

type Build = (nodeType: number, fields: Fields) => object;

function materialize(buf: Uint8Array, kind: number, build: Build): unknown {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);

  if (
    buf.byteLength < H_SIZE || u32(H_MAGIC) !== MAGIC || u32(H_KIND) !== kind ||
    u32(H_FORMAT_VERSION) !== FORMAT_VERSION ||
    u32(H_OFFSET_UNIT) !== OFFSET_UNIT_UTF16
  ) {
    const handle = kind === KIND_MDAST ? "MdastHandle" : "HastHandle";
    throw new TypeError(`Expected a buffer from ${handle}.to_buffer()`);
  }

  const nodeSize = u32(H_NODE_STRUCT_SZ);
  const nodesOff = u32(H_NODES_OFF);
  const childrenOff = u32(H_CHILDREN_OFF);
  const typeDataOff = u32(H_TYPE_DATA_OFF);
  const poolOff = u32(H_POOL_OFF);
  const pool = decoder.decode(
    buf.subarray(poolOff, poolOff + u32(H_POOL_LEN)),
  );

  // Per-node JSON blobs: [node_id: u32][len: u32][bytes...]
  const nodeData = new Map<number, Data>();
  for (let i = u32(H_NODE_DATA_COUNT), at = u32(H_NODE_DATA_OFF); i > 0; i--) {
    const end = at + 8 + u32(at + 4);
    nodeData.set(
      u32(at),
      JSON.parse(decoder.decode(buf.subarray(at + 8, end))),
    );
    at = end;
  }

  function visit(id: number): unknown {
    const slot = nodesOff + id * nodeSize;
    const typeData = typeDataOff + u32(slot + N_DATA_OFFSET);

    const node = build(view.getUint8(slot + N_NODE_TYPE), {
      kids() {
        const start = childrenOff + u32(slot + N_CHILDREN_START) * 4;
        const count = u32(slot + N_CHILDREN_COUNT);
        const out: unknown[] = [];
        for (let i = 0; i < count; i++) out.push(visit(u32(start + i * 4)));
        return out;
      },
      u8: (at) => view.getUint8(typeData + at),
      u32: (at) => u32(typeData + at),
      str(at) {
        const start = u32(typeData + at);
        return pool.substring(start, start + u32(typeData + at + 4));
      },
    }) as { data?: Data; position?: Position };

    const data = nodeData.get(id);
    if (data) node.data = { ...node.data, ...data };

    if (u32(slot + N_START_LINE) !== 0) {
      node.position = {
        start: {
          line: u32(slot + N_START_LINE),
          column: u32(slot + N_START_COL),
          offset: u32(slot + N_START_OFFSET),
        },
        end: {
          line: u32(slot + N_END_LINE),
          column: u32(slot + N_END_COL),
          offset: u32(slot + N_END_OFFSET),
        },
      };
    }
    return node;
  }

  return visit(0);
}

// ======================================================================
// MDAST
// ======================================================================

const REFERENCE_TYPES = ["shortcut", "collapsed", "full"];
const COLUMN_ALIGNS = [null, "left", "right", "center"];

// Nodes outside mdast-util-to-hast's built-in set carry `data.hName`, so that it and
// remark-rehype can convert them without extra handlers.
const buildMdast: Build = (nodeType, { kids, u8, u32, str }) => {
  switch (nodeType) {
    case 0:
      return { type: "root", children: kids() };
    case 1:
      return { type: "paragraph", children: kids() };
    case 2:
      return { type: "heading", depth: u8(0), children: kids() };
    case 3:
      return { type: "thematicBreak" };
    case 4:
      return { type: "blockquote", children: kids() };
    // [start:u32][ordered:u8][spread:u8]
    case 5: {
      const ordered = u8(4) !== 0;
      return {
        type: "list",
        ordered,
        start: ordered ? u32(0) : null,
        spread: u8(5) !== 0,
        children: kids(),
      };
    }
    // [checked:u8][spread:u8], checked: 0=unchecked, 1=checked, 2=not a task
    case 6: {
      const checked = u8(0);
      return {
        type: "listItem",
        spread: u8(1) !== 0,
        checked: checked === 2 ? null : checked === 1,
        children: kids(),
      };
    }
    case 7:
      return { type: "html", value: str(0) };
    case 8:
      return {
        type: "code",
        lang: str(0) || null,
        meta: str(8) || null,
        value: str(16),
      };
    case 9:
      return {
        type: "definition",
        url: str(0),
        title: str(8) || null,
        identifier: str(16),
        label: str(24),
      };
    case 10:
      return { type: "text", value: str(0) };
    case 11:
      return { type: "emphasis", children: kids() };
    case 12:
      return { type: "strong", children: kids() };
    case 13:
      return { type: "inlineCode", value: str(0) };
    case 14:
      return { type: "break" };
    case 15:
      return {
        type: "link",
        url: str(0),
        title: str(8) || null,
        children: kids(),
      };
    case 16:
      return {
        type: "image",
        url: str(0),
        alt: str(8),
        title: str(16) || null,
      };
    case 17:
      return {
        type: "linkReference",
        identifier: str(0),
        label: str(8),
        referenceType: REFERENCE_TYPES[u8(16)],
        children: kids(),
      };
    case 18:
      return {
        type: "imageReference",
        identifier: str(0),
        label: str(8),
        referenceType: REFERENCE_TYPES[u8(16)],
        alt: str(20),
      };
    case 19:
      return {
        type: "footnoteDefinition",
        identifier: str(0),
        label: str(8),
        children: kids(),
      };
    case 20:
      return { type: "footnoteReference", identifier: str(0), label: str(8) };
    // [align_count:u32] + align_count × [ColumnAlign:u8]
    case 21: {
      const align = [];
      for (let i = 0; i < u32(0); i++) align.push(COLUMN_ALIGNS[u8(4 + i)]);
      return { type: "table", align, children: kids() };
    }
    case 22:
      return { type: "tableRow", children: kids() };
    case 23:
      return { type: "tableCell", children: kids() };
    case 24:
      return { type: "delete", children: kids() };
    case 25:
      return { type: "yaml", value: str(0) };
    case 26:
      return { type: "toml", value: str(0) };
    // [meta:SR][value:SR]。data は remark-math と同じ形
    case 27: {
      const value = str(8);
      return {
        type: "math",
        meta: str(0) || null,
        value,
        data: {
          hName: "pre",
          hChildren: [{
            type: "element",
            tagName: "code",
            properties: { className: ["language-math", "math-display"] },
            children: [{ type: "text", value }],
          }],
        },
      };
    }
    case 28: {
      const value = str(8);
      return {
        type: "inlineMath",
        value,
        data: {
          hName: "code",
          hProperties: { className: ["language-math", "math-inline"] },
          hChildren: [{ type: "text", value }],
        },
      };
    }
    case 30:
      return directive("containerDirective");
    case 31:
      return directive("leafDirective");
    case 32:
      return directive("textDirective");
    case 33:
      return { type: "superscript", children: kids(), data: { hName: "sup" } };
    case 34:
      return { type: "subscript", children: kids(), data: { hName: "sub" } };
    case 35:
      return {
        type: "descriptionList",
        children: kids(),
        data: { hName: "dl" },
      };
    case 36:
      return {
        type: "descriptionTerm",
        children: kids(),
        data: { hName: "dt" },
      };
    case 37:
      return {
        type: "descriptionDetails",
        spread: u8(0) !== 0,
        children: kids(),
        data: { hName: "dd" },
      };
    default:
      return { type: "unknown", _nodeType: nodeType };
  }

  // [name:SR][attr_count:u32][_pad:u32] + attr_count × [key:SR][value:SR]
  function directive(type: string) {
    const attributes: Record<string, string> = {};
    for (let i = 0; i < u32(8); i++) {
      attributes[str(16 + i * 16)] = str(24 + i * 16);
    }
    return { type, name: str(0), attributes, children: kids() };
  }
};

/** Deserialize the binary buffer returned by `MdastHandle.to_buffer()` into an `md.Root` object. */
export function materializeMdastTree(buf: Uint8Array): md.Root {
  return materialize(buf, KIND_MDAST, buildMdast) as md.Root;
}

// ======================================================================
// HAST
// ======================================================================

// wire_constants: 0=STRING, 1=BOOL_TRUE, 2=BOOL_FALSE,
//                 3=SPACE_SEP(array), 4=COMMA_SEP(array), 5=INT, 6=NULL
function propertyValue(valueType: number, value: string) {
  switch (valueType) {
    case 1:
      return true;
    case 2:
      return false;
    case 3:
      return value ? value.split(" ") : [];
    case 4:
      return value ? value.split(",").map((s) => s.trim()) : [];
    case 5:
      return parseInt(value, 10);
    case 6:
      return null;
    default:
      return value;
  }
}

const buildHast: Build = (nodeType, { kids, u8, u32, str }) => {
  switch (nodeType) {
    case 0:
      return { type: "root", children: kids() };
    // [tag_name:SR][prop_count:u32][_pad:u32]
    //   + prop_count × [name:SR][value_type:u8][_pad:3][value:SR]
    case 1: {
      const properties: h.Properties = {};
      for (let i = 0; i < u32(8); i++) {
        const at = 16 + i * 20;
        properties[str(at)] = propertyValue(u8(at + 8), str(at + 12));
      }
      return {
        type: "element",
        tagName: str(0),
        properties,
        children: kids(),
      };
    }
    case 2:
      return { type: "text", value: str(0) };
    case 3:
      return { type: "comment", value: str(0) };
    case 4:
      return { type: "doctype" };
    case 5:
      return { type: "raw", value: str(0) };
    default:
      return { type: "unknown", _nodeType: nodeType };
  }
};

/** Deserialize the binary buffer returned by `HastHandle.to_buffer()` into an `h.Root` object. */
export function materializeHastTree(buf: Uint8Array): h.Root {
  return materialize(buf, KIND_HAST, buildHast) as h.Root;
}
