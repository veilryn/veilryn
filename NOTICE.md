# Licensing

Veilryn's own code is under the Mozilla Public License 2.0 (`LICENSE`), like
Firefox, which it is built from. Firefox's source is under its own licenses
(see `toolkit/content/license.html` in the Firefox source).

Much of Veilryn's own code (the privacy panel, Settings additions, build
scripts and the Firefox patches in `patches/`) was written with the help of an
AI coding assistant (Anthropic's Claude), under human direction.
The Veilryn logo (`branding/source/veilryn-logo.png`) was generated with ChatGPT
(OpenAI's image model).

Parts that come from other projects keep their licenses:

| Part | From | License |
|---|---|---|
| `privacy/core/src/urlclean.rs`, `privacy/core/data/clearurls-rules.json` | [ClearURLs](https://github.com/ClearURLs/Addon) | LGPL-3.0-or-later (`privacy/LICENSE-clearurls`) |
| `darkmode/` (ported dark mode engine and site fixes) | [Dark Reader](https://github.com/darkreader/darkreader) | MIT (`darkmode/LICENSE-darkreader`) |
| `consent/` (consent engine and rules) | [Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic) | MIT (`consent/LICENSE-consent-o-matic`, `consent/extension/engine/LICENSE`) |
| `branding/firefox/content/fonts/ChakraPetch-*` | [Chakra Petch](https://fonts.google.com/specimen/Chakra+Petch) | SIL Open Font License 1.1 (`fonts/OFL.txt`) |
| `branding/firefox/content/fonts/Aquire-*` (privacy panel titles and buttons) | [Aquire](https://www.fontspace.com/aquire-font-f43735644) | Freeware, non-commercial (`fonts/Aquire-LICENSE.txt`). **Not** MPL: anyone redistributing Veilryn commercially must replace it or get a licence from its author. |
