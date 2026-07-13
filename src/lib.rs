mod json;

use satteri_arena::{Arena, Hast, Mdast};
use satteri_ast::{convert, hast};
use satteri_pulldown_cmark::{arena_build, Options};
use wasm_bindgen::prelude::*;

/// MDAST の不透明ハンドル。JS 側には opaque object として見える。
#[wasm_bindgen]
pub struct MdastHandle(Arena<Mdast>);

#[wasm_bindgen]
impl MdastHandle {
    /// satteri の MdastReader が読める生バイナリバッファを返す。
    pub fn to_buffer(&self) -> Vec<u8> {
        self.0.to_raw_buffer()
    }

    /// MDAST ツリーを unist 互換 JSON 文字列に変換する。
    pub fn to_json(&self) -> Result<String, JsValue> {
        let v = json::serialize_mdast(&self.0, 0);
        serde_json::to_string(&v).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

/// HAST の不透明ハンドル。JS 側には opaque object として見える。
#[wasm_bindgen]
pub struct HastHandle(Arena<Hast>);

#[wasm_bindgen]
impl HastHandle {
    /// satteri の HastReader が読める生バイナリバッファを返す。
    pub fn to_buffer(&self) -> Vec<u8> {
        self.0.to_raw_buffer()
    }

    /// HAST ツリーを unist 互換 JSON 文字列に変換する。
    pub fn to_json(&self) -> Result<String, JsValue> {
        let v = json::serialize_hast(&self.0, 0);
        serde_json::to_string(&v).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

/// Markdown → MDAST ハンドル。options は Options の bitflags 値（省略時は 0）。
#[wasm_bindgen]
pub fn markdown_to_mdast(source: &str, options: Option<u32>) -> Result<MdastHandle, JsValue> {
    let opts = options
        .map(|o| Options::from_bits_truncate(o))
        .unwrap_or(Options::empty());
    let (arena, _) = arena_build::parse(source, opts);
    Ok(MdastHandle(arena))
}

/// MDAST ハンドル → HAST ハンドル。
#[wasm_bindgen]
pub fn mdast_to_hast(handle: &MdastHandle) -> Result<HastHandle, JsValue> {
    Ok(HastHandle(convert::mdast_arena_to_hast_arena(&handle.0)))
}

/// HAST ハンドル → HTML 文字列。
#[wasm_bindgen]
pub fn hast_to_html(handle: &HastHandle) -> Result<String, JsValue> {
    Ok(hast::hast_arena_to_html(&handle.0))
}

/// HAST ハンドル → プレーンテキスト。ルートノード ID は 0。
#[wasm_bindgen]
pub fn hast_to_text(handle: &HastHandle) -> Result<String, JsValue> {
    Ok(hast::text_content(&handle.0, 0))
}
