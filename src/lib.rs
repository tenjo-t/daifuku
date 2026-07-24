mod highlight;
mod json;

use satteri_arena::{ArenaBuilder, Arena, Hast, Mdast};
use satteri_ast::{
    convert, hast,
    mdast::{decode_code_data, encode_string_ref_data, MdastNodeType},
    rebuild::{rebuild, Patch},
};
use satteri_pulldown_cmark::{arena_build, Options};
use wasm_bindgen::prelude::*;

/// Opaque handle to a parsed MDAST arena. Appears as an opaque object on the JS side.
#[wasm_bindgen]
pub struct MdastHandle(Arena<Mdast>);

#[wasm_bindgen]
impl MdastHandle {
    /// Return the raw binary buffer readable by satteri's arena layout.
    pub fn to_buffer(&self) -> Vec<u8> {
        self.0.to_raw_buffer()
    }

    /// Serialize the MDAST tree to a unist-compatible JSON string.
    pub fn to_json(&self) -> Result<String, JsValue> {
        let v = json::serialize_mdast(&self.0, 0);
        serde_json::to_string(&v).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

/// Opaque handle to a HAST arena. Appears as an opaque object on the JS side.
#[wasm_bindgen]
pub struct HastHandle(Arena<Hast>);

#[wasm_bindgen]
impl HastHandle {
    /// Return the raw binary buffer readable by satteri's arena layout.
    pub fn to_buffer(&self) -> Vec<u8> {
        self.0.to_raw_buffer()
    }

    /// Serialize the HAST tree to a unist-compatible JSON string.
    pub fn to_json(&self) -> Result<String, JsValue> {
        let v = json::serialize_hast(&self.0, 0);
        serde_json::to_string(&v).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

/// Parse Markdown into an MDAST handle. `options` is an `Options` bitflags value (defaults to 0).
#[wasm_bindgen]
pub fn markdown_to_mdast(source: &str, options: Option<u32>) -> Result<MdastHandle, JsValue> {
    let opts = options
        .map(|o| Options::from_bits_truncate(o))
        .unwrap_or(Options::empty());
    let (arena, _) = arena_build::parse(source, opts);
    Ok(MdastHandle(arena))
}

/// Convert an MDAST handle into a HAST handle.
#[wasm_bindgen]
pub fn mdast_to_hast(handle: &MdastHandle) -> Result<HastHandle, JsValue> {
    Ok(HastHandle(convert::mdast_arena_to_hast_arena(&handle.0)))
}

/// Serialize a HAST handle to an HTML string.
#[wasm_bindgen]
pub fn hast_to_html(handle: &HastHandle) -> Result<String, JsValue> {
    Ok(hast::hast_arena_to_html(&handle.0))
}

/// Extract plain text content from a HAST handle. The root node ID is 0.
#[wasm_bindgen]
pub fn hast_to_text(handle: &HastHandle) -> Result<String, JsValue> {
    Ok(hast::text_content(&handle.0, 0))
}

/// Return a JSON array of unique, non-empty language tokens found in the code blocks of an
/// MDAST handle. The JS layer uses this list to decide which syntax files to fetch before
/// calling `highlight_code_blocks`.
#[wasm_bindgen]
pub fn get_code_languages(handle: &MdastHandle) -> String {
    let arena = &handle.0;
    let mut langs: Vec<String> = Vec::new();
    for node_id in 0..arena.len() as u32 {
        if arena.get_node(node_id).node_type != MdastNodeType::Code as u8 {
            continue;
        }
        let code_data = decode_code_data(arena.get_type_data(node_id));
        let lang = arena.get_str(code_data.lang);
        if !lang.is_empty() && !langs.iter().any(|l| l == lang) {
            langs.push(lang.to_string());
        }
    }
    serde_json::to_string(&langs).unwrap_or_else(|_| "[]".to_string())
}

/// Return true if a syntax for `token` (file extension or syntax name) is already loaded.
/// The JS layer calls this to skip fetching syntax files that are already registered.
#[wasm_bindgen]
pub fn has_syntax(token: &str) -> bool {
    highlight::has_syntax(token)
}

/// Register a new syntax by passing the content of a `.sublime-syntax` YAML file.
/// After this call, the language token defined in that file becomes available
/// for `highlight_code_blocks`. Can be called multiple times.
#[wasm_bindgen]
pub fn add_syntax(yaml: &str) -> Result<(), JsValue> {
    highlight::add_syntax_from_yaml(yaml).map_err(|e| JsValue::from_str(&e))
}

/// Apply syntax highlighting to all code blocks in an MDAST handle.
/// Returns a new MDAST handle where `code` nodes are replaced with `html`
/// nodes containing syntect-highlighted HTML.
#[wasm_bindgen]
pub fn highlight_code_blocks(handle: &MdastHandle) -> Result<MdastHandle, JsValue> {
    let arena = &handle.0;
    let mut patches: Vec<Patch<Mdast>> = Vec::new();

    for node_id in 0..arena.len() as u32 {
        if arena.get_node(node_id).node_type != MdastNodeType::Code as u8 {
            continue;
        }
        let type_data = arena.get_type_data(node_id);
        let code_data = decode_code_data(type_data);
        let lang = arena.get_str(code_data.lang);
        let value = arena.get_str(code_data.value);
        let html = highlight::highlight(value, lang);

        let mut b = ArenaBuilder::<Mdast>::new(String::new());
        let html_ref = b.alloc_string(&html);
        b.open_node(MdastNodeType::Html as u8);
        b.set_data_current(&encode_string_ref_data(html_ref));
        b.close_node();

        patches.push(Patch::Replace {
            node_id,
            new_tree: b.finish(),
            keep_children: false,
        });
    }

    let new_arena = if patches.is_empty() {
        arena.clone()
    } else {
        rebuild(arena, &patches).map_err(|e| JsValue::from_str(&e.to_string()))?
    };

    Ok(MdastHandle(new_arena))
}
