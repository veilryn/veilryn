# Merges Consent-O-Matic's rule files into the rule set Veilryn bundles.
#
# Rules come from a local checkout of https://github.com/cavi-au/Consent-O-Matic
# (MIT; see consent/LICENSE-consent-o-matic). Veilryn never downloads rules at
# runtime: updating them is this repo step, after which the Rust tests
# (powershell -File privacy\build.ps1 -Test) validate every rule.
#
# Usage: python -I consent/update-rules.py <path to Consent-O-Matic checkout>
import json
import subprocess
import sys
from pathlib import Path

src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"C:\Projects\consent-o-matic-src")
out = Path(__file__).resolve().parent / "extension" / "rules.json"

# Same order and merge as Consent-O-Matic's background.js: the files listed in
# rules-list.json, merged with Object.assign, so a later file's CMP replaces an
# earlier one of the same name.
refs = json.loads((src / "rules-list.json").read_text(encoding="utf-8"))["references"]
merged = {}
for ref in refs:
    f = src / "rules" / ref.rsplit("/", 1)[-1]
    rules = json.loads(f.read_text(encoding="utf-8"))
    for name, cmp in rules.items():
        if name.startswith("$"):
            continue
        if name in merged:
            print(f"note: {f.name} replaces CMP {name!r}, as in Consent-O-Matic")
            del merged[name]  # Object.assign keeps the first key position; the value is what matters
        merged[name] = cmp

# Rules that fail Veilryn's validation (privacy/core/src/consent_rules.rs) because
# the engine would throw on them; left out rather than shipped broken. Recheck
# on every update and drop entries that have been fixed upstream.
BROKEN = {
    "google_consentdomain_2": "consent matchers without a target",
    "hampshire.police": "click action without a target",
}
for name, why in BROKEN.items():
    if merged.pop(name, None) is not None:
        print(f"left out {name!r}: {why}")

commit = subprocess.run(["git", "-C", str(src), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
# "$source" is skipped by the engine adapter and the validator, like "$schema".
result = {"$source": f"Consent-O-Matic rules/ at {commit or 'unknown commit'} (MIT)"}
result.update(merged)
out.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"Wrote {len(merged)} CMP rules to {out} ({out.stat().st_size // 1024} KB)")
