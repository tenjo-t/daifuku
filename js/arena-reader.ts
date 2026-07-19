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
 * All byte offsets held by DataView are relative to buf.byteOffset
 * (i.e. relative to the logical start of the buffer), which matches
 * the offsets stored in the header fields.
 *
 * Known limitation: start_offset / end_offset in the buffer are
 * Unicode code-point indices. JS substring() uses UTF-16 code-unit
 * indices, so supplementary-plane characters (emoji, etc.) can
 * cause off-by-one results in source-derived text values.
 */

import type md from "mdast";
import type h from "hast";

const _dec = new TextDecoder();

// ---- Header field byte offsets (all u32 LE, 52-byte header) ----

const H_NODE_STRUCT_SZ = 8;
const H_NODE_COUNT = 12;
const H_NODES_OFF = 16;
const H_CHILDREN_COUNT = 20;
const H_CHILDREN_OFF = 24;
const H_TYPE_DATA_LEN = 28;
const H_TYPE_DATA_OFF = 32;
const H_POOL_LEN = 36;
const H_POOL_OFF = 40;

// ---- ArenaNode field offsets within each 52-byte slot ----

const N_NODE_TYPE = 4;      // u8 (3-byte pad follows)
const N_START_OFFSET = 12;  // code-point offset
const N_END_OFFSET = 16;    // code-point offset
const N_START_LINE = 20;    // u32 LE, 1-indexed (0 = no position)
const N_START_COL = 24;     // u32 LE, 1-indexed
const N_END_LINE = 28;      // u32 LE, 1-indexed
const N_END_COL = 32;       // u32 LE, 1-indexed
const N_CHILDREN_START = 36;
const N_CHILDREN_COUNT = 40;
const N_DATA_OFFSET = 44;
const N_DATA_LEN = 48;

// ---- helpers ----

function u32v(v: DataView, off: number): number {
  return v.getUint32(off, true);
}

/** Decode pool bytes [off .. off+len] to a string, or null if len===0. */
function mkStr(pool: Uint8Array, off: number, len: number): string | null {
  return len === 0 ? null : _dec.decode(pool.subarray(off, off + len));
}

/** Read a StringRef (8 bytes: u32 LE offset, u32 LE len) from `src` at `at`. */
function readSR(src: Uint8Array, at: number): [number, number] {
  const dv = new DataView(src.buffer, src.byteOffset + at, 8);
  return [dv.getUint32(0, true), dv.getUint32(4, true)];
}

/** reference_kind → mdast referenceType (codec.rs: 0=Shortcut, 1=Collapsed, 2=Full) */
function refKind(k: number): "shortcut" | "collapsed" | "full" {
  return k === 0 ? "shortcut" : k === 1 ? "collapsed" : "full";
}

// ======================================================================
// MDAST materializer
// ======================================================================

/** Deserialize the binary buffer returned by `MdastHandle.to_buffer()` into an `md.Root` object. */
export function materializeMdastTree(buf: Uint8Array): md.Root {
  // DataView offsets are relative to buf.byteOffset (= buf logical start).
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const base = buf.byteOffset; // for typed-array constructors that need absolute offsets

  const nodeSz = u32v(view, H_NODE_STRUCT_SZ);
  const nodesOff = u32v(view, H_NODES_OFF);
  const childrenOff = u32v(view, H_CHILDREN_OFF);
  const childrenCnt = u32v(view, H_CHILDREN_COUNT);
  const typeDataOff = u32v(view, H_TYPE_DATA_OFF);
  const typeDataLen = u32v(view, H_TYPE_DATA_LEN);
  const poolOff = u32v(view, H_POOL_OFF);
  const poolLen = u32v(view, H_POOL_LEN);

  // Typed array views into the buffer sections (absolute ArrayBuffer offsets)
  const pool = new Uint8Array(buf.buffer, base + poolOff, poolLen);
  const childArr = new Uint32Array(buf.buffer, base + childrenOff, childrenCnt);
  const typeData = new Uint8Array(buf.buffer, base + typeDataOff, typeDataLen);

  /** Read a u32 field from node slot (offset relative to buf start). */
  function nf(id: number, field: number): number {
    return u32v(view, nodesOff + id * nodeSz + field);
  }

  function nodeTypeByte(id: number): number {
    return view.getUint8(nodesOff + id * nodeSz + N_NODE_TYPE);
  }

  function dataSlice(id: number): Uint8Array {
    const off = nf(id, N_DATA_OFFSET);
    const len = nf(id, N_DATA_LEN);
    return typeData.subarray(off, off + len);
  }

  /** Resolve a StringRef at byte offset `at` in `data` through the pool. */
  function sp(data: Uint8Array, at: number): string | null {
    const [off, len] = readSR(data, at);
    return mkStr(pool, off, len);
  }

  function kids(id: number): unknown[] {
    const start = nf(id, N_CHILDREN_START);
    const count = nf(id, N_CHILDREN_COUNT);
    const out: unknown[] = [];
    for (let i = 0; i < count; i++) out.push(buildMdast(childArr[start + i]));
    return out;
  }

  function buildMdast(id: number): unknown {
    const node = buildNode(id);
    if (node !== null && node !== undefined) {
      const startLine = nf(id, N_START_LINE);
      if (startLine !== 0) {
        (node as Record<string, unknown>).position = {
          start: {
            line: startLine,
            column: nf(id, N_START_COL),
            offset: nf(id, N_START_OFFSET),
          },
          end: {
            line: nf(id, N_END_LINE),
            column: nf(id, N_END_COL),
            offset: nf(id, N_END_OFFSET),
          },
        };
      }
    }
    return node;
  }

  function buildNode(id: number): unknown {
    const ty = nodeTypeByte(id);
    const d = dataSlice(id);

    switch (ty) {
      case 0:
        return { type: "root", children: kids(id) };
      case 1:
        return { type: "paragraph", children: kids(id) };
      case 2:
        return { type: "heading", depth: d[0], children: kids(id) };
      case 3:
        return { type: "thematicBreak" };
      case 4:
        return { type: "blockquote", children: kids(id) };
      case 5: {
        const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
        const start = dv.getUint32(0, true);
        const ordered = d[4] !== 0;
        const spread = d[5] !== 0;
        return {
          type: "list",
          ordered,
          start: ordered ? start : null,
          spread,
          children: kids(id),
        };
      }
      case 6: {
        // checked: 0=unchecked(false), 1=checked(true), 2+=not-task(null)  ← codec.rs 定義
        const cb = d[0];
        return {
          type: "listItem",
          spread: d[1] !== 0,
          checked: cb === 0 ? false : cb === 1 ? true : null,
          children: kids(id),
        };
      }
      case 7:
        return { type: "html", value: sp(d, 0) ?? "" };
      // code: [lang:SR][meta:SR][value:SR][fence_char:u8][_pad:3] = 28B
      case 8:
        return {
          type: "code",
          lang: sp(d, 0),
          meta: sp(d, 8),
          value: sp(d, 16),
        };
      // definition: [url:SR][title:SR][identifier:SR][label:SR] = 32B
      case 9:
        return {
          type: "definition",
          url: sp(d, 0),
          title: sp(d, 8),
          identifier: sp(d, 16),
          label: sp(d, 24),
        };
      case 10:
        return { type: "text", value: sp(d, 0) ?? "" };
      case 11:
        return { type: "emphasis", children: kids(id) };
      case 12:
        return { type: "strong", children: kids(id) };
      case 13:
        return { type: "inlineCode", value: sp(d, 0) ?? "" };
      case 14:
        return { type: "break" };
      // link: [url:SR][title:SR] = 16B
      case 15:
        return {
          type: "link",
          url: sp(d, 0),
          title: sp(d, 8),
          children: kids(id),
        };
      // image: [url:SR][alt:SR][title:SR] = 24B
      case 16:
        return {
          type: "image",
          url: sp(d, 0),
          alt: sp(d, 8),
          title: sp(d, 16),
        };
      // linkReference: [identifier:SR][label:SR][refKind:u8][_pad:3] = 20B
      case 17:
        return {
          type: "linkReference",
          identifier: sp(d, 0),
          label: sp(d, 8),
          referenceType: refKind(d[16]),
          children: kids(id),
        };
      // imageReference: 20B ReferenceData + [alt:SR] = 28B
      case 18:
        return {
          type: "imageReference",
          identifier: sp(d, 0),
          label: sp(d, 8),
          referenceType: refKind(d[16]),
          alt: sp(d, 20),
        };
      // footnoteDefinition: [identifier:SR][label:SR] = 16B
      case 19:
        return {
          type: "footnoteDefinition",
          identifier: sp(d, 0),
          label: sp(d, 8),
          children: kids(id),
        };
      // footnoteReference: [identifier:SR][label:SR][referenceKind:u8][_pad:3] = 20B
      // satteri は footnoteReference に referenceType を含めないため省略する
      case 20:
        return {
          type: "footnoteReference",
          identifier: sp(d, 0),
          label: sp(d, 8),
        };
      // table: [align_count:u32(4)] + align_count × [ColumnAlign:u8]
      // ColumnAlign: None=0→null, Left=1, Right=2, Center=3
      case 21: {
        const alignCount = new DataView(d.buffer, d.byteOffset, 4).getUint32(0, true);
        const align: (string | null)[] = [];
        for (let i = 0; i < alignCount; i++) {
          const v = d[4 + i];
          align.push(v === 1 ? "left" : v === 2 ? "right" : v === 3 ? "center" : null);
        }
        return { type: "table", align, children: kids(id) };
      }
      case 22:
        return { type: "tableRow", children: kids(id) };
      case 23:
        return { type: "tableCell", children: kids(id) };
      case 24:
        return { type: "delete", children: kids(id) };
      // yaml/toml: [value:SR] = 8B (html と同じレイアウト)
      case 25:
        return { type: "yaml", value: sp(d, 0) ?? "" };
      case 26:
        return { type: "toml", value: sp(d, 0) ?? "" };
      // math (block): MathData [meta:SR(0)][value:SR(8)] = 16B
      case 27:
        return { type: "math", meta: sp(d, 0), value: sp(d, 8) ?? "" };
      // inlineMath: MathData 同レイアウトだが meta は常に空、value at 8
      case 28:
        return { type: "inlineMath", value: sp(d, 8) ?? "" };
      // superscript / subscript: 子ノードのみ、type_data なし
      case 33:
        return { type: "superscript", children: kids(id) };
      case 34:
        return { type: "subscript", children: kids(id) };
      default:
        return { type: "unknown", _nodeType: ty };
    }
  }

  return buildMdast(0) as md.Root;
}

// ======================================================================
// HAST materializer
// ======================================================================
//
// Element type_data:
//   [tag_name:SR(8)][prop_count:u32(4)][_pad:u32(4)] = 16-byte header
//   + prop_count × [name:SR(8)][value_type:u8(1)][_pad:3][value:SR(8)] (20B each)
//
// Text / Comment / Raw: [SR(8)]

/** Deserialize the binary buffer returned by `HastHandle.to_buffer()` into an `h.Root` object. */
export function materializeHastTree(buf: Uint8Array): h.Root {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const base = buf.byteOffset;

  const nodeSz = u32v(view, H_NODE_STRUCT_SZ);
  const nodesOff = u32v(view, H_NODES_OFF);
  const childrenOff = u32v(view, H_CHILDREN_OFF);
  const childrenCnt = u32v(view, H_CHILDREN_COUNT);
  const typeDataOff = u32v(view, H_TYPE_DATA_OFF);
  const typeDataLen = u32v(view, H_TYPE_DATA_LEN);
  const poolOff = u32v(view, H_POOL_OFF);
  const poolLen = u32v(view, H_POOL_LEN);

  const pool = new Uint8Array(buf.buffer, base + poolOff, poolLen);
  const childArr = new Uint32Array(buf.buffer, base + childrenOff, childrenCnt);
  const typeData = new Uint8Array(buf.buffer, base + typeDataOff, typeDataLen);

  function nf(id: number, field: number): number {
    return u32v(view, nodesOff + id * nodeSz + field);
  }

  function nodeTypeByte(id: number): number {
    return view.getUint8(nodesOff + id * nodeSz + N_NODE_TYPE);
  }

  function dataSlice(id: number): Uint8Array {
    const off = nf(id, N_DATA_OFFSET);
    const len = nf(id, N_DATA_LEN);
    return typeData.subarray(off, off + len);
  }

  function sp(data: Uint8Array, at: number): string | null {
    const [off, len] = readSR(data, at);
    return mkStr(pool, off, len);
  }

  function kids(id: number): unknown[] {
    const start = nf(id, N_CHILDREN_START);
    const count = nf(id, N_CHILDREN_COUNT);
    const out: unknown[] = [];
    for (let i = 0; i < count; i++) out.push(buildHast(childArr[start + i]));
    return out;
  }

  function buildHast(id: number): unknown {
    const node = buildHastNode(id);
    if (node !== null && node !== undefined) {
      const startLine = nf(id, N_START_LINE);
      if (startLine !== 0) {
        (node as Record<string, unknown>).position = {
          start: {
            line: startLine,
            column: nf(id, N_START_COL),
            offset: nf(id, N_START_OFFSET),
          },
          end: {
            line: nf(id, N_END_LINE),
            column: nf(id, N_END_COL),
            offset: nf(id, N_END_OFFSET),
          },
        };
      }
    }
    return node;
  }

  function buildHastNode(id: number): unknown {
    const ty = nodeTypeByte(id);
    const d = dataSlice(id);

    switch (ty) {
      case 0:
        return { type: "root", children: kids(id) };
      case 1: {
        const tagName = sp(d, 0)!;
        const propCount = new DataView(d.buffer, d.byteOffset + 8, 4).getUint32(
          0,
          true,
        );
        // wire_constants: 0=STRING, 1=BOOL_TRUE, 2=BOOL_FALSE,
        //                 3=SPACE_SEP(array), 4=COMMA_SEP(array), 5=INT
        const props: Record<string, unknown> = {};
        for (let i = 0; i < propCount; i++) {
          const at = 16 + i * 20;
          const name = sp(d, at)!;
          const vt = d[at + 8]; // value_type byte
          const value = sp(d, at + 12);
          if (vt === 1) {
            props[name] = true;
          } else if (vt === 2) {
            props[name] = false;
          } else if (vt === 3) {
            props[name] = value != null ? value.split(" ") : [];
          } else if (vt === 4) {
            props[name] = value != null ? value.split(",").map((s) => s.trim()) : [];
          } else if (vt === 5 && value != null) {
            props[name] = parseInt(value, 10);
          } else if (vt === 6) {
            props[name] = null;
          } else {
            // PROP_STRING (0): 空文字列 (len=0) も有効な値
            props[name] = value ?? "";
          }
        }
        return {
          type: "element",
          tagName,
          properties: props,
          children: kids(id),
        };
      }
      case 2:
        return { type: "text", value: sp(d, 0) ?? "" };
      case 3:
        return { type: "comment", value: sp(d, 0) ?? "" };
      case 4:
        return { type: "doctype" };
      case 5:
        return { type: "raw", value: sp(d, 0) ?? "" };
      default:
        return { type: "unknown", _nodeType: ty };
    }
  }

  return buildHast(0) as h.Root;
}
