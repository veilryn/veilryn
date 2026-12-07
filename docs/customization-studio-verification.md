# Customization Studio: final verification

Done on Opus, against packaged builds 82 to 84 (Firefox 161.0, Windows 11), on 6 December 2026.
Method: two fresh profiles driven by Marionette.
- **Plain:** every Studio setting left at its default.
- **Customized:** every Studio feature switched on at once. That covers palette, colour override, user palette, fonts, tab shape, motion "futuristic", effects, per-moment animations and compact mode. It also covers two custom stylesheets (one hostile, aimed at websites), custom icons, a wallpaper on every surface, interface and typing sounds with custom sounds, a website in the sidebar, two widgets, a saved style profile, an installed theme pack with its CSS allowed, a theme schedule and the hidden bookmarks bar.

Both profiles loaded the same local test page.

## Results

| Check | Result |
|---|---|
| Unit tests (`node --test privacy/tests/`) | 114 pass, 0 fail |
| Nothing reaches websites | **Identical.** Every computed style of 11 elements (html, body, heading, paragraph, link, button, text, password, textarea, select, email) matched the plain profile. No `--veil-*` property on the page (`--veil-accent` empty), same stylesheet count, no wallpaper layer on the page (the new tab does have it). The hostile sheet (`* { background: red !important; font-family: monospace !important }`) changed nothing on the page: custom CSS loads only into Veilryn's own window documents. |
| Fingerprint seen by the page | **Identical:** screen and window sizes, pixel ratio, colour-scheme, reduced-motion and contrast media queries, cores, user agent, languages, time zone, plugins, canvas behaviour (randomised in both). |
| Typing sounds | **Silent on websites**: 0 sounds in text, password, textarea, email and card-number fields of a tab, and in the password field of a website open in the sidebar. They played in the address bar and the Studio's search box (positive control), so the counter works; also after a restart. |
| Website in the sidebar | The same https test page opened as a sidebar website in a plain and in the customized profile: every computed style and media query **identical**, no `--veil-*` property, no wallpaper layer. |
| Settings changed by customizing | Only appearance prefs (`veilryn.studio.*`). The rest were random per-profile IDs and timestamps that differ between any two new profiles. Fingerprinting protection, letterboxing, canvas blocking, tracking protection category, proxy, DNS, password saving (locked off) and script settings: **unchanged**. |
| Add-ons | Same list and state in both profiles (uBlock Origin active). |
| uBlock Origin | Same in both. On a profile's second start uBlock replaced the Google Analytics script with its stub (page sees `ga` without `gaplugins`). On the very first start its lists were still loading in both profiles. |
| Network | The customized runs contacted no host but the test server and uBlock Origin's filter-list sites (which differ from run to run as lists update). The runs were not of equal length, so this is an inspection of the host list, not an exact comparison. A sidebar website loads only when opened. |
| Persistence across restart | Custom CSS (red border on the toolbar), the keyboard sounds switch (and sounds in the address bar), the hidden bookmarks bar and the installed pack came back. Palette, colours and compact mode were then set by the schedule, which re-applies its profile at startup as designed, so they show the schedule working rather than plain persistence. |
| After restart, page view | Identical to a plain profile after its restart. The window grows by 100 px on any profile's second start: that is Firefox, measured in the plain profile too. |
| Export and import round trip | Whole look exported, look settings cleared, imported again: everything came back. Two exceptions: the wallpaper has a new file ID (it is re-encoded), and the sound switches stay off, because a pack never turns sounds on. |
| Hostile archives (37: stage 12 and 13 sets, rerun on build 84) | 32 refused, each in a few milliseconds, zip bombs included. 5 accepted as designed: `icon_script` (icon cleaned), `markup` and `spoof` (shown as plain text), `palette`, and `prefs_attempt` (only appearance prefs are writable). |
| Malformed CSS | Refused with a line number: `@import`, remote `url()`, `@-moz-document`, `-moz-binding`, over 256 KB, and (**fixed in this pass**) an unclosed `{` or a stray `}`. |
| Tor mode | Not run. No Studio commit touched `tor/`, the Tor launcher, consent, dark mode, the privacy core or the privacy panel CSS. Outside the Studio's own files, the only privacy-side changes were locking password and autofill saving off and sharing the panel's protection list with the sidebar Shield widget, read-only. |

## Fixed during verification

1. **Unbalanced CSS braces were accepted.** Stylesheets are joined, so an unclosed `{` in one swallowed the next one's rules. `validateCss` now reports `brace-open` / `brace-close` with the line. Has a unit test and was checked in build 83. A sheet saved earlier with a stray brace now switches all custom CSS off until fixed; its error shows when the sheet is opened on the Custom CSS page, not before. Your test profile has no saved sheets.
2. **Editing the schedule wiped colours** (stage 15 review). Any edit re-applied the profile already in use. Now only a new mode or profile choice re-applies at once; moving a time switches only if the wanted profile changes. Checked in build 84: colours kept after moving a time; turning the schedule off and on after changing the look by hand applied the profile at once.
3. **Fast wallpaper choices could show the wrong accent** (stage 15 review). Only the newest choice shows its result.

## Not checked

- Tor mode at run time, and Strict and Maximum security levels with the Studio on.
- The file dialogs, opened by hand.
- How it looks by eye beyond earlier screenshots.
- The bookmarks bar's hover and folder menus.
- A real Windows light/dark switch: only the override pref was used.
- Linux and macOS.

## Open items from earlier stages

- **Sidebar websites:** site permissions you saved (location, camera and the like) also apply inside a website's sidebar panel. Isolating them was offered and not decided.
- **Aquire font:** freeware, non-commercial licence; in the repo since the first commit.
- **Stage 15 deferred:** scrollbar width; extra styling for menus, downloads, bookmarks, notifications, privacy panel and update bar; notification position; start-up colour.
