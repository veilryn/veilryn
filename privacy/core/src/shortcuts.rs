//! Keyboard shortcuts for Veilryn's privacy actions.
//!
//! Firefox stays authoritative for whether a combination is valid and whether
//! the browser itself uses it (ShortcutUtils.validate / isSystem, checked by
//! the hub). This module normalises Firefox shortcut strings
//! ("Ctrl+Shift+Y") and finds clashes with shortcuts other add-ons and
//! Veilryn actions already use, so the same combination is never assigned
//! twice.

use serde_json::{json, Value};

const MODIFIER_ORDER: [&str; 5] = ["Ctrl", "Alt", "Command", "MacCtrl", "Shift"];

/// Keys a WebExtension command may use (Firefox's addon-shortcuts.mjs
/// `validKeys`).
const NAMED_KEYS: [&str; 15] = [
    "Home", "End", "PageUp", "PageDown", "Insert", "Delete", "MediaNextTrack", "MediaPlayPause",
    "MediaPrevTrack", "MediaStop", "Up", "Down", "Left", "Right", "Comma",
];

fn is_valid_key(k: &str) -> bool {
    let single = k.len() == 1 && k.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
    let function = k.len() >= 2 && k.starts_with('F') && matches!(k[1..].parse::<u8>(), Ok(1..=19));
    single || function || NAMED_KEYS.contains(&k) || k == "Period" || k == "Space"
}

/// The shortcut string for a key press, built exactly like Firefox's
/// extension shortcut code (addon-shortcuts.mjs getShortcutForEvent/getStringForEvent).
/// `ev`: { key, code, which, ctrl, alt, shift, meta, mac }.
pub fn from_event(ev: &Value) -> String {
    let s = |k: &str| ev.get(k).and_then(Value::as_str).unwrap_or("");
    let b = |k: &str| ev.get(k).and_then(Value::as_bool).unwrap_or(false);
    let trim = |x: &str| {
        for p in ["Digit", "Numpad", "Arrow"] {
            if let Some(rest) = x.strip_prefix(p) {
                return rest.to_string();
            }
        }
        x.to_string()
    };
    let remap = |x: &str| match x {
        "," => "Comma".to_string(),
        "." => "Period".to_string(),
        " " => "Space".to_string(),
        other => other.to_string(),
    };
    let which = ev.get("which").and_then(Value::as_u64).and_then(|w| char::from_u32(w as u32)).map(String::from).unwrap_or_default();
    let candidates = [which, s("code").to_ascii_uppercase(), trim(s("code")), trim(s("key")), remap(s("key"))];
    let key = candidates.into_iter().find(|c| is_valid_key(c)).unwrap_or_default();

    let mods: Vec<(&str, bool)> = if b("mac") {
        vec![("MacCtrl", b("ctrl")), ("Alt", b("alt")), ("Command", b("meta")), ("Shift", b("shift"))]
    } else {
        vec![("Ctrl", b("ctrl")), ("Alt", b("alt")), ("Shift", b("shift"))]
    };
    let mut parts: Vec<String> = mods.into_iter().filter(|(_, down)| *down).map(|(m, _)| m.to_string()).collect();
    parts.push(key);
    parts.join("+")
}

/// Canonical form: modifiers in a fixed order, then the key; None if the
/// string isn't a modifier(s)+key combination or a function key.
pub fn normalize(shortcut: &str) -> Option<String> {
    let parts: Vec<&str> = shortcut.split('+').map(str::trim).collect();
    let (key, mods) = parts.split_last()?;
    if key.is_empty() {
        return None;
    }
    let mut seen = [false; MODIFIER_ORDER.len()];
    for m in mods {
        let i = MODIFIER_ORDER.iter().position(|x| x.eq_ignore_ascii_case(m))?;
        if seen[i] {
            return None;
        }
        seen[i] = true;
    }
    let is_function_key = key.len() >= 2 && key.starts_with('F') && key[1..].parse::<u8>().is_ok();
    if mods.is_empty() && !is_function_key {
        return None;
    }
    let key = if key.chars().count() == 1 { key.to_ascii_uppercase() } else { key.to_string() };
    let mut out: Vec<String> = MODIFIER_ORDER
        .iter()
        .zip(seen)
        .filter(|(_, s)| *s)
        .map(|(m, _)| (*m).to_string())
        .collect();
    out.push(key);
    Some(out.join("+"))
}

/// `taken` is [{ "shortcut", "owner" }] for every shortcut already in use
/// (other add-ons' commands and Veilryn's other actions). Returns
/// { valid, normalized, conflict: owner-or-null }.
pub fn check(shortcut: &str, taken: &[Value]) -> Value {
    let Some(norm) = normalize(shortcut) else {
        return json!({ "valid": false, "normalized": null, "conflict": null });
    };
    let conflict = taken.iter().find_map(|t| {
        let other = t.get("shortcut").and_then(Value::as_str).and_then(normalize)?;
        (other == norm).then(|| t.get("owner").cloned().unwrap_or(Value::Null))
    });
    json!({ "valid": true, "normalized": norm, "conflict": conflict })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalises_modifier_order_and_case() {
        assert_eq!(normalize("Shift+Ctrl+y").as_deref(), Some("Ctrl+Shift+Y"));
        assert_eq!(normalize("alt + ctrl + P").as_deref(), Some("Ctrl+Alt+P"));
        assert_eq!(normalize("F7").as_deref(), Some("F7"));
        assert_eq!(normalize("Ctrl+Space").as_deref(), Some("Ctrl+Space"));
    }

    #[test]
    fn rejects_non_shortcuts() {
        assert!(normalize("Y").is_none()); // a bare key would fire while typing
        assert!(normalize("Ctrl+Ctrl+Y").is_none());
        assert!(normalize("Hyper+Y").is_none());
        assert!(normalize("Ctrl+").is_none());
    }

    #[test]
    fn builds_strings_like_firefox_about_addons() {
        let ev = json!({ "key": "y", "code": "KeyY", "which": 89, "ctrl": true, "shift": true });
        assert_eq!(from_event(&ev), "Ctrl+Shift+Y");
        let digit = json!({ "key": "3", "code": "Digit3", "which": 51, "alt": true });
        assert_eq!(from_event(&digit), "Alt+3");
        let comma = json!({ "key": ",", "code": "Comma", "which": 188, "ctrl": true });
        assert_eq!(from_event(&comma), "Ctrl+Comma");
        let arrow = json!({ "key": "ArrowUp", "code": "ArrowUp", "which": 38, "ctrl": true, "alt": true });
        assert_eq!(from_event(&arrow), "Ctrl+Alt+Up");
        let mac = json!({ "key": "k", "code": "KeyK", "which": 75, "meta": true, "shift": true, "mac": true });
        assert_eq!(from_event(&mac), "Command+Shift+K");
        let bare_modifier = json!({ "key": "Control", "code": "ControlLeft", "which": 17, "ctrl": true });
        assert_eq!(from_event(&bare_modifier), "Ctrl+");
    }

    #[test]
    fn finds_conflicts_regardless_of_spelling() {
        let taken = vec![
            json!({ "shortcut": "Ctrl+Shift+L", "owner": "uBlock Origin: Request Logger" }),
            json!({ "shortcut": "Alt+Shift+Z", "owner": "Other add-on" }),
        ];
        assert_eq!(check("shift+ctrl+l", &taken)["conflict"], "uBlock Origin: Request Logger");
        assert!(check("Ctrl+Shift+K", &taken)["conflict"].is_null());
        assert_eq!(check("K", &taken)["valid"], false);
    }
}
