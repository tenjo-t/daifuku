use satteri_arena::{Arena, Hast, Mdast};
use satteri_ast::{convert, hast};
use satteri_pulldown_cmark::{arena_build, Options};
use wasm_bindgen::prelude::*;

/// MDAST アリーナの不透明ハンドル。JS 側には opaque object として見える。
#[wasm_bindgen]
pub struct MdastArena(Arena<Mdast>);

/// HAST アリーナの不透明ハンドル。JS 側には opaque object として見える。
#[wasm_bindgen]
pub struct HastArena(Arena<Hast>);

/// Markdown → MDAST アリーナ。
#[wasm_bindgen]
pub fn markdown_to_mdast(source: &str) -> Result<MdastArena, JsValue> {
    let (arena, _) = arena_build::parse(source, Options::empty());
    Ok(MdastArena(arena))
}

/// MDAST アリーナ → HAST アリーナ。
#[wasm_bindgen]
pub fn mdast_to_hast(arena: &MdastArena) -> Result<HastArena, JsValue> {
    Ok(HastArena(convert::mdast_arena_to_hast_arena(&arena.0)))
}

/// HAST アリーナ → HTML 文字列。
#[wasm_bindgen]
pub fn hast_to_html(arena: &HastArena) -> Result<String, JsValue> {
    Ok(hast::hast_arena_to_html(&arena.0))
}

/// HAST アリーナ → プレーンテキスト。ルートノード ID は 0。
#[wasm_bindgen]
pub fn hast_to_text(arena: &HastArena) -> Result<String, JsValue> {
    Ok(hast::text_content(&arena.0, 0))
}
