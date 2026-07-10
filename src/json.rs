use satteri_arena::{Arena, Hast, Mdast, StringRef};
use satteri_ast::{hast::codec as hast_codec, mdast};
use serde_json::{json, Value};

// ---- 共通ヘルパー ----

fn opt_str_mdast(arena: &Arena<Mdast>, sr: StringRef) -> Value {
    if sr.is_empty() {
        Value::Null
    } else {
        Value::String(arena.get_str(sr).to_string())
    }
}

// MDAST の Text/Html/InlineCode などソース位置から値を取る
fn src_value(arena: &Arena<Mdast>, node_id: u32) -> String {
    let node = arena.get_node(node_id);
    let src = arena.source();
    src[node.start_offset as usize..node.end_offset as usize].to_string()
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
        1 => "shortcut",
        2 => "collapsed",
        _ => "full",
    }
}

// ---- MDAST シリアライザ ----

pub fn serialize_mdast(arena: &Arena<Mdast>, node_id: u32) -> Value {
    let node = arena.get_node(node_id);
    let data = arena.get_type_data(node_id);

    match node.node_type {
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
                1 => Value::Bool(false),
                2 => Value::Bool(true),
                _ => Value::Null,
            };
            json!({ "type": "listItem", "spread": d.spread, "checked": checked, "children": mdast_children(arena, node_id) })
        }
        7 => json!({ "type": "html", "value": src_value(arena, node_id) }),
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
        10 => json!({ "type": "text", "value": src_value(arena, node_id) }),
        11 => json!({ "type": "emphasis", "children": mdast_children(arena, node_id) }),
        12 => json!({ "type": "strong", "children": mdast_children(arena, node_id) }),
        13 => json!({ "type": "inlineCode", "value": src_value(arena, node_id) }),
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
    }
}

// ---- HAST シリアライザ ----

pub fn serialize_hast(arena: &Arena<Hast>, node_id: u32) -> Value {
    let node = arena.get_node(node_id);
    let data = arena.get_type_data(node_id);

    match node.node_type {
        0 => json!({ "type": "root", "children": hast_children(arena, node_id) }),
        1 => {
            let tag = hast_codec::decode_element_tag(data);
            let prop_count = hast_codec::decode_element_prop_count(data);
            let mut props = serde_json::Map::new();
            for i in 0..prop_count {
                let (name_ref, _value_type, value_ref) = hast_codec::decode_element_prop(data, i);
                let name = arena.get_str(name_ref).to_string();
                let value = if value_ref.is_empty() {
                    Value::Bool(true)
                } else {
                    Value::String(arena.get_str(value_ref).to_string())
                };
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
    }
}
