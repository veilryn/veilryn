//! Validation of Consent-O-Matic rule data (format: `rules.schema.json` in
//! https://github.com/cavi-au/Consent-O-Matic). Veilryn bundles the rules;
//! this check runs over the bundled file in the tests, so a rule update that
//! the engine couldn't run safely fails the build instead of shipping.
//!
//! Checked: every CMP has detectors (`presentMatcher` / `showingMatcher`) and
//! methods; only the engine's matcher types (css, checkbox, url, onoff) and
//! action types; each type's required fields; method names; `runmethod`
//! targets that exist; consent types; and size/depth limits. Unknown extra
//! keys are allowed, as in the schema.

use serde_json::Value;

const MATCHERS: &[&str] = &["css", "checkbox", "url", "onoff"];
const METHODS: &[&str] = &["OPEN_OPTIONS", "DO_CONSENT", "SAVE_CONSENT", "HIDE_CMP", "UTILITY"];
const CONSENT_TYPES: &[&str] = &["A", "B", "D", "E", "F", "X"];
const MAX_DEPTH: usize = 40;
const MAX_STRING: usize = 4096;

struct Check<'a> {
    cmp: &'a str,
    methods: Vec<String>,
    errors: Vec<String>,
}

impl Check<'_> {
    fn err(&mut self, msg: String) {
        self.errors.push(format!("{}: {msg}", self.cmp));
    }

    fn strings(&mut self, v: &Value, depth: usize) {
        if depth > MAX_DEPTH {
            return self.err("nested too deeply".into());
        }
        match v {
            Value::String(s) if s.len() > MAX_STRING => self.err("string too long".into()),
            Value::Array(a) => a.iter().for_each(|x| self.strings(x, depth + 1)),
            Value::Object(o) => o.values().for_each(|x| self.strings(x, depth + 1)),
            _ => {}
        }
    }

    fn selection(&mut self, v: Option<&Value>, what: &str) {
        match v {
            Some(Value::Object(o)) if o.get("selector").map_or(true, Value::is_string) => {}
            _ => self.err(format!("{what} must be a selection object")),
        }
    }

    fn matcher(&mut self, v: &Value) {
        let t = v.get("type").and_then(Value::as_str).unwrap_or("");
        if !MATCHERS.contains(&t) {
            return self.err(format!("unknown matcher type {t:?}"));
        }
        match t {
            "css" | "checkbox" => self.selection(v.get("target"), "matcher target"),
            "url" => {
                if v.get("url").is_none() {
                    self.err("url matcher without url".into())
                }
            }
            // onMatcher/offMatcher are DOM selections (Tools.find), not typed matchers.
            _ => {
                for k in ["onMatcher", "offMatcher"] {
                    match v.get(k) {
                        Some(Value::Object(_)) => {}
                        _ => self.err(format!("onoff matcher without {k}")),
                    }
                }
            }
        }
    }

    fn matchers(&mut self, v: Option<&Value>, what: &str) {
        match v {
            Some(Value::Array(a)) if !a.is_empty() => a.iter().for_each(|m| self.matcher(m)),
            Some(m @ Value::Object(_)) => self.matcher(m),
            _ => self.err(format!("detector without {what}")),
        }
    }

    fn optional_action(&mut self, v: &Value, key: &str) {
        if let Some(a) = v.get(key) {
            self.action(a);
        }
    }

    fn action(&mut self, v: &Value) {
        let t = v.get("type").and_then(Value::as_str).unwrap_or("");
        match t {
            "click" | "multiclick" | "hide" | "ifcss" | "waitcss" => {
                self.selection(v.get("target"), &format!("{t} target"));
                if t == "ifcss" {
                    self.optional_action(v, "trueAction");
                    self.optional_action(v, "falseAction");
                }
            }
            "list" => match v.get("actions").and_then(Value::as_array) {
                Some(a) => a.iter().for_each(|x| self.action(x)),
                None => self.err("list action without actions".into()),
            },
            "consent" => match v.get("consents").and_then(Value::as_array) {
                Some(a) => {
                    for c in a {
                        let ct = c.get("type").and_then(Value::as_str).unwrap_or("");
                        if !CONSENT_TYPES.contains(&ct) {
                            self.err(format!("unknown consent type {ct:?}"));
                        }
                        if let Some(m) = c.get("matcher") {
                            self.matcher(m);
                        }
                        for k in ["toggleAction", "trueAction", "falseAction"] {
                            self.optional_action(c, k);
                        }
                    }
                }
                None => self.err("consent action without consents".into()),
            },
            "slide" => {
                self.selection(v.get("target"), "slide target");
                self.selection(v.get("dragTarget"), "slide dragTarget");
                if !matches!(v.get("axis").and_then(Value::as_str), Some("x" | "y")) {
                    self.err("slide axis must be x or y".into());
                }
            }
            "foreach" | "runrooted" => {
                self.selection(v.get("target"), &format!("{t} target"));
                match v.get("action") {
                    Some(a) => self.action(a),
                    None => self.err(format!("{t} action without action")),
                }
            }
            "wait" => {
                if !v.get("waitTime").map_or(false, Value::is_number) {
                    self.err("wait action without a numeric waitTime".into());
                }
            }
            "runmethod" => match v.get("method").and_then(Value::as_str) {
                Some(m) if self.methods.iter().any(|x| x == m) => {}
                other => self.err(format!("runmethod target {other:?} isn't a method of this CMP")),
            },
            "ifallowall" | "ifallownone" => {
                self.optional_action(v, "trueAction");
                self.optional_action(v, "falseAction");
            }
            "close" => {}
            other => self.err(format!("unknown action type {other:?}")),
        }
    }
}

/// Validates a merged rule set (`{ cmpName: { detectors, methods } }`).
/// Returns the number of CMPs, or every problem found.
pub fn validate(rules: &Value) -> Result<usize, Vec<String>> {
    let Some(map) = rules.as_object() else {
        return Err(vec!["rule set must be an object".into()]);
    };
    let mut errors = Vec::new();
    let mut count = 0;
    for (name, cmp) in map {
        if name.starts_with('$') {
            continue;
        }
        count += 1;
        let methods: Vec<String> = cmp
            .get("methods")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|m| m.get("name")?.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let mut c = Check { cmp: name, methods, errors: Vec::new() };
        c.strings(cmp, 0);
        match cmp.get("detectors").and_then(Value::as_array) {
            Some(d) if !d.is_empty() => {
                for det in d {
                    c.matchers(det.get("presentMatcher"), "presentMatcher");
                    // No showingMatcher means "showing whenever present" (Detector.js).
                    if det.get("showingMatcher").map_or(false, |m| !m.is_null()) {
                        c.matchers(det.get("showingMatcher"), "showingMatcher");
                    }
                }
            }
            _ => c.err("no detectors".into()),
        }
        match cmp.get("methods").and_then(Value::as_array) {
            Some(ms) => {
                for m in ms {
                    let n = m.get("name").and_then(Value::as_str).unwrap_or("");
                    let custom = m.get("custom").and_then(Value::as_bool) == Some(true);
                    if n.is_empty() || n.len() > 64 || !(custom || METHODS.contains(&n)) {
                        c.err(format!("invalid method name {n:?}"));
                    }
                    if let Some(a) = m.get("action") {
                        c.action(a);
                    }
                }
            }
            None => c.err("no methods".into()),
        }
        errors.extend(c.errors);
    }
    if errors.is_empty() { Ok(count) } else { Err(errors) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// The rules Veilryn ships (consent/extension/rules.json) must all pass.
    #[test]
    fn bundled_rules_are_valid() {
        let text = include_str!("../../../consent/extension/rules.json");
        let rules: Value = serde_json::from_str(text).expect("rules.json is JSON");
        let n = validate(&rules).unwrap_or_else(|e| panic!("{} problems, first: {:?}", e.len(), &e[..e.len().min(5)]));
        assert!(n >= 190, "only {n} CMPs: did the merge lose rules?");
    }

    #[test]
    fn rejects_bad_rules() {
        let ok = json!({ "x": {
            "detectors": [{ "presentMatcher": [{ "type": "css", "target": { "selector": "#a" } }],
                            "showingMatcher": { "type": "css", "target": { "selector": "#a" } } }],
            "methods": [{ "name": "DO_CONSENT", "action": { "type": "runmethod", "method": "HIDE_CMP" } },
                        { "name": "HIDE_CMP", "action": { "type": "hide", "target": { "selector": "#a" } } }] } });
        assert_eq!(validate(&ok), Ok(1));
        for bad in [
            json!({ "x": { "detectors": [], "methods": [] } }),
            json!({ "x": { "detectors": [{ "presentMatcher": [{ "type": "eval" }], "showingMatcher": [] }], "methods": [] } }),
            json!({ "x": { "detectors": [{ "presentMatcher": { "type": "url", "url": "a" }, "showingMatcher": { "type": "url", "url": "a" } }],
                           "methods": [{ "name": "DO_CONSENT", "action": { "type": "script", "code": "x" } }] } }),
            json!({ "x": { "detectors": [{ "presentMatcher": { "type": "url", "url": "a" }, "showingMatcher": { "type": "url", "url": "a" } }],
                           "methods": [{ "name": "DO_CONSENT", "action": { "type": "runmethod", "method": "NOPE" } }] } }),
            json!([]),
        ] {
            assert!(validate(&bad).is_err(), "{bad}");
        }
    }
}
