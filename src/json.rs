use satteri_arena::{Arena, ArenaKind, Hast, LineIndex, Mdast, StringRef};
use satteri_ast::{hast::codec as hast_codec, mdast};
use serde_json::{json, Value};

// ---- 共通ヘルパー ----

/// Arena のオフセットは UTF-8 バイト単位なので、unist が要求する UTF-16 単位に変換した複製を返す。
pub fn with_utf16_offsets<K: ArenaKind>(arena: &Arena<K>) -> Arena<K> {
    let mut out = arena.clone();
    let index = LineIndex::from_source(arena.source());
    let mut cursor = index.cursor();
    for node in &mut out.nodes {
        node.start_offset = cursor.byte_to_utf16_offset(node.start_offset);
        node.end_offset = cursor.byte_to_utf16_offset(node.end_offset);
    }
    out
}

fn opt_str_mdast(arena: &Arena<Mdast>, sr: StringRef) -> Value {
    if sr.is_empty() {
        Value::Null
    } else {
        Value::String(arena.get_str(sr).to_string())
    }
}

fn mdast_children(arena: &Arena<Mdast>, node_id: u32) -> Vec<Value> {
    arena
        .get_children(node_id)
        .iter()
        .map(|&id| serialize_mdast(arena, id))
        .collect()
}

fn hast_children(arena: &Arena<Hast>, node_id: u32) -> Vec<Value> {
    arena
        .get_children(node_id)
        .iter()
        .map(|&id| serialize_hast(arena, id))
        .collect()
}

fn reference_type_str(kind: u8) -> &'static str {
    match kind {
        0 => "shortcut",
        1 => "collapsed",
        _ => "full",
    }
}

/// data と position があれば Value に追加して返す。
fn with_common_fields<K: ArenaKind>(mut v: Value, arena: &Arena<K>, node_id: u32) -> Value {
    let data = arena.get_node_data(node_id);
    if let Some(data) = data.and_then(|bytes| serde_json::from_slice(bytes).ok()) {
        v["data"] = data;
    }
    let node = arena.get_node(node_id);
    if node.start_line != 0 {
        v["position"] = json!({
            "start": {
                "line": node.start_line,
                "column": node.start_column,
                "offset": node.start_offset,
            },
            "end": {
                "line": node.end_line,
                "column": node.end_column,
                "offset": node.end_offset,
            },
        });
    }
    v
}

// ---- MDAST シリアライザ ----

pub fn serialize_mdast(arena: &Arena<Mdast>, node_id: u32) -> Value {
    let node = arena.get_node(node_id);
    let data = arena.get_type_data(node_id);

    let v = match node.node_type {
        0 => json!({ "type": "root", "children": mdast_children(arena, node_id) }),
        1 => json!({ "type": "paragraph", "children": mdast_children(arena, node_id) }),
        2 => {
            let d = mdast::decode_heading_data(data);
            json!({ "type": "heading", "depth": d.depth, "children": mdast_children(arena, node_id) })
        }
        3 => json!({ "type": "thematicBreak" }),
        4 => json!({ "type": "blockquote", "children": mdast_children(arena, node_id) }),
        5 => {
            let d = mdast::decode_list_data(data);
            let start: Value = if d.ordered {
                Value::Number(d.start.into())
            } else {
                Value::Null
            };
            json!({ "type": "list", "ordered": d.ordered, "start": start, "spread": d.spread, "children": mdast_children(arena, node_id) })
        }
        6 => {
            let d = mdast::decode_list_item_data(data);
            let checked: Value = match d.checked {
                0 => Value::Bool(false),
                1 => Value::Bool(true),
                _ => Value::Null,
            };
            json!({ "type": "listItem", "spread": d.spread, "checked": checked, "children": mdast_children(arena, node_id) })
        }
        7 => json!({ "type": "html", "value": arena.get_str(mdast::decode_string_ref_data(data)) }),
        8 => {
            let d = mdast::decode_code_data(data);
            json!({
                "type": "code",
                "lang": opt_str_mdast(arena, d.lang),
                "meta": opt_str_mdast(arena, d.meta),
                "value": arena.get_str(d.value),
            })
        }
        9 => {
            let d = mdast::decode_definition_data(data);
            json!({
                "type": "definition",
                "url": arena.get_str(d.url),
                "title": opt_str_mdast(arena, d.title),
                "identifier": arena.get_str(d.identifier),
                "label": opt_str_mdast(arena, d.label),
            })
        }
        10 => json!({ "type": "text", "value": arena.get_str(mdast::decode_string_ref_data(data)) }),
        11 => json!({ "type": "emphasis", "children": mdast_children(arena, node_id) }),
        12 => json!({ "type": "strong", "children": mdast_children(arena, node_id) }),
        13 => json!({ "type": "inlineCode", "value": arena.get_str(mdast::decode_string_ref_data(data)) }),
        14 => json!({ "type": "break" }),
        15 => {
            let d = mdast::decode_link_data(data);
            json!({
                "type": "link",
                "url": arena.get_str(d.url),
                "title": opt_str_mdast(arena, d.title),
                "children": mdast_children(arena, node_id),
            })
        }
        16 => {
            let d = mdast::decode_image_data(data);
            json!({
                "type": "image",
                "url": arena.get_str(d.url),
                "alt": arena.get_str(d.alt),
                "title": opt_str_mdast(arena, d.title),
            })
        }
        17 => {
            let d = mdast::decode_reference_data(data);
            json!({
                "type": "linkReference",
                "identifier": arena.get_str(d.identifier),
                "label": opt_str_mdast(arena, d.label),
                "referenceType": reference_type_str(d.reference_kind),
                "children": mdast_children(arena, node_id),
            })
        }
        18 => {
            let d = mdast::decode_reference_data(data);
            let alt = mdast::decode_image_reference_alt(data);
            json!({
                "type": "imageReference",
                "identifier": arena.get_str(d.identifier),
                "label": opt_str_mdast(arena, d.label),
                "alt": arena.get_str(alt),
                "referenceType": reference_type_str(d.reference_kind),
            })
        }
        19 => json!({ "type": "footnoteDefinition", "children": mdast_children(arena, node_id) }),
        20 => json!({ "type": "footnoteReference" }),
        21 => json!({ "type": "table", "children": mdast_children(arena, node_id) }),
        22 => json!({ "type": "tableRow", "children": mdast_children(arena, node_id) }),
        23 => json!({ "type": "tableCell", "children": mdast_children(arena, node_id) }),
        24 => json!({ "type": "delete", "children": mdast_children(arena, node_id) }),
        _ => json!({ "type": "unknown", "_nodeType": node.node_type }),
    };
    with_common_fields(v, arena, node_id)
}

// ---- HAST シリアライザ ----

// wire_constants: 0=STRING, 1=BOOL_TRUE, 2=BOOL_FALSE,
//                3=SPACE_SEP(array), 4=COMMA_SEP(array), 5=INT, 6=NULL
fn hast_prop_value(arena: &Arena<Hast>, value_type: u8, value_ref: StringRef) -> Value {
    match value_type {
        1 => Value::Bool(true),
        2 => Value::Bool(false),
        3 => {
            if value_ref.is_empty() {
                Value::Array(vec![])
            } else {
                let s = arena.get_str(value_ref);
                Value::Array(s.split(' ').map(|p| Value::String(p.to_string())).collect())
            }
        }
        4 => {
            if value_ref.is_empty() {
                Value::Array(vec![])
            } else {
                let s = arena.get_str(value_ref);
                Value::Array(s.split(',').map(|p| Value::String(p.trim().to_string())).collect())
            }
        }
        5 => {
            if value_ref.is_empty() {
                Value::Null
            } else {
                let s = arena.get_str(value_ref);
                s.parse::<i64>().map(|n| json!(n)).unwrap_or(Value::Null)
            }
        }
        6 => Value::Null,
        _ => Value::String(arena.get_str(value_ref).to_string()),
    }
}

pub fn serialize_hast(arena: &Arena<Hast>, node_id: u32) -> Value {
    let node = arena.get_node(node_id);
    let data = arena.get_type_data(node_id);

    let v = match node.node_type {
        0 => json!({ "type": "root", "children": hast_children(arena, node_id) }),
        1 => {
            let tag = hast_codec::decode_element_tag(data);
            let prop_count = hast_codec::decode_element_prop_count(data);
            let mut props = serde_json::Map::new();
            for i in 0..prop_count {
                let (name_ref, value_type, value_ref) = hast_codec::decode_element_prop(data, i);
                let name = arena.get_str(name_ref).to_string();
                let value = hast_prop_value(arena, value_type, value_ref);
                props.insert(name, value);
            }
            json!({
                "type": "element",
                "tagName": arena.get_str(tag),
                "properties": Value::Object(props),
                "children": hast_children(arena, node_id),
            })
        }
        2 => {
            let sr = hast_codec::decode_text_data(data);
            json!({ "type": "text", "value": arena.get_str(sr) })
        }
        3 => {
            let sr = hast_codec::decode_text_data(data);
            json!({ "type": "comment", "value": arena.get_str(sr) })
        }
        4 => json!({ "type": "doctype" }),
        5 => {
            let sr = hast_codec::decode_text_data(data);
            json!({ "type": "raw", "value": arena.get_str(sr) })
        }
        _ => json!({ "type": "unknown", "_nodeType": node.node_type }),
    };
    with_common_fields(v, arena, node_id)
}
