# Veilryn Cookie and Consent Management

A built-in, hidden add-on (`consent@veilryn`) that answers supported cookie
consent banners with the choices set in Veilryn's privacy panel
(Cookie and Consent Management) or Settings > Veilryn. Its user interface is
the privacy panel; the add-on has no popup or options page of its own.

## Consent-O-Matic

The consent engine and the rules come from
[Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic) by Janus Bager
Kristensen and Rolf Bagge, CAVI, Aarhus University, MIT licence
(`LICENSE-consent-o-matic`, also shipped as `extension/engine/LICENSE`).
Veilryn is not an official Consent-O-Matic project and isn't endorsed by its
authors.

| Veilryn file | From Consent-O-Matic (commit `8ca8500`) | Changes |
|---|---|---|
| `extension/engine/ConsentEngine.js`, `CMP.js`, `Detector.js`, `Matcher.js`, `Action.js`, `Consent.js`, `Tools.js` | `Extension/` | None (byte-identical) |
| `extension/rules.json` | `rules/*.json`, merged in `rules-list.json` order like its `background.js` | Two rules left out that the engine would fail on (see `update-rules.py`) |
| `extension/content.css` | `Extension/content.scss` | Only the `.ConsentOMatic-CMP-Hider` rule |
| `extension/content.js` | Replaces `Extension/contentScript.js` | Veilryn settings, bundled rules, no on-page overlay, outcome check |
| `extension/background.js`, `experiments/` | Replaces `background.js`, `GDPRConfig.js`, popup, options | Veilryn's |

Not used: the popup, options page, rule editor, translations (`Language.js`),
icons, and the build tooling.

## Privacy

* Rules are bundled. Nothing is downloaded while browsing; consent detection
  and processing make no network requests.
* Consent-O-Matic's "report this site" feature (it sends the page address to
  Aarhus University) is not included.
* Preferences stay in local prefs; per-site choices made in private windows
  stay in memory.

## Status the panel shows

Consent-O-Matic reports "handled" when its steps ran without an error. Veilryn
additionally checks, 1.5 seconds later, that the banner is no longer showing;
if it still is, the panel says the banner needs the user's choice. A banner no
rule knows looks the same as no banner to the engine, so the panel says
"No supported consent banner found. If you see one, it needs your choice."

## Updating the rules

```powershell
git -C C:\Projects\consent-o-matic-src pull
python -I consent\update-rules.py C:\Projects\consent-o-matic-src
powershell -File privacy\build.ps1 -Test
```

The Rust tests validate every bundled rule (`privacy/core/src/consent_rules.rs`)
and fail the build if one is malformed.
