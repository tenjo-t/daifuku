mod json;

use satteri_arena::{Arena, Hast, Mdast};
use satteri_ast::{convert, hast, mdast_to_html};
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
        let v = json::serialize_mdast(&json::with_utf16_offsets(&self.0), 0);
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
        let v = json::serialize_hast(&json::with_utf16_offsets(&self.0), 0);
        serde_json::to_string(&v).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

fn parse_options(bits: Option<u32>) -> Options {
    Options::from_bits_truncate(bits.unwrap_or(0))
}

/// Parse Markdown into an MDAST handle. `options` is an `Options` bitflags value (defaults to 0).
#[wasm_bindgen]
pub fn markdown_to_mdast(source: &str, options: Option<u32>) -> Result<MdastHandle, JsValue> {
    let (arena, _) = arena_build::parse(source, parse_options(options));
    Ok(MdastHandle(arena))
}

/// Convert Markdown to HTML without computing positions or building a HAST arena.
/// The output is the same as that of the three separate steps.
#[wasm_bindgen]
pub fn markdown_to_html(source: &str, options: Option<u32>) -> Result<String, JsValue> {
    let (arena, _) = arena_build::parse_no_positions(source, parse_options(options));
    Ok(mdast_to_html(&arena))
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
