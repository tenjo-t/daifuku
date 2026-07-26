use std::cell::RefCell;
use std::sync::OnceLock;
use syntect::highlighting::ThemeSet;
use syntect::html::highlighted_html_for_string;
use syntect::parsing::{SyntaxDefinition, SyntaxSet, SyntaxSetBuilder};

static THEME_SET: OnceLock<ThemeSet> = OnceLock::new();

fn theme_set() -> &'static ThemeSet {
    THEME_SET.get_or_init(ThemeSet::load_defaults)
}

// Start with an empty SyntaxSet; all syntaxes (including Plain Text) are loaded dynamically.
thread_local! {
    static SYNTAX_SET: RefCell<SyntaxSet> = RefCell::new(SyntaxSetBuilder::new().build());
}

fn escape_html(code: &str) -> String {
    let escaped = code
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!("<pre><code>{escaped}</code></pre>")
}

/// Returns true if a syntax for the given token (file extension or name) is already loaded.
pub fn has_syntax(token: &str) -> bool {
    SYNTAX_SET.with(|cell| cell.borrow().find_syntax_by_token(token).is_some())
}

/// Parse a `.sublime-syntax` YAML string and add it to the active syntax set.
pub fn add_syntax_from_yaml(yaml: &str) -> Result<(), String> {
    let syntax = SyntaxDefinition::load_from_str(yaml, true, None)
        .map_err(|e| e.to_string())?;

    SYNTAX_SET.with(|cell| {
        let mut builder = cell.borrow().clone().into_builder();
        builder.add(syntax);
        *cell.borrow_mut() = builder.build();
    });

    Ok(())
}

/// Syntax-highlight `code` using syntect. Returns an HTML string.
/// Falls back to escaped plain text when the language is unknown or no syntax is loaded.
pub fn highlight(code: &str, lang: &str) -> String {
    let theme = &theme_set().themes["base16-ocean.dark"];

    SYNTAX_SET.with(|cell| {
        let ss = cell.borrow();
        // find_syntax_by_name returns Option so it never panics on an empty set.
        let syntax = if lang.is_empty() {
            ss.find_syntax_by_name("Plain Text")
        } else {
            ss.find_syntax_by_token(lang)
                .or_else(|| ss.find_syntax_by_name("Plain Text"))
        };

        match syntax {
            Some(syntax) => {
                highlighted_html_for_string(code, &ss, syntax, theme)
                    .unwrap_or_else(|_| escape_html(code))
            }
            None => escape_html(code),
        }
    })
}
