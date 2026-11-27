# Veilryn UI prototype

The Veilryn interface as two CSS files that restyle LibreWolf (or Firefox) without
changing the browser itself. Built and tested against **LibreWolf 157** with Firefox's
"Nova" design. Later versions may need small fixes.

The CSS itself lives with the browser branding, because Veilryn builds now ship it
built in:

| File | Installed as | Styles |
|---|---|---|
| `branding/firefox/content/veilryn-chrome.css` | `userChrome.css` | browser interface: tabs, toolbars, sidebar, menus, panels |
| `branding/firefox/content/veilryn-content.css` | `userContent.css` | built-in pages: new tab, Settings, Add-ons, about:config, errors… |

`install.ps1` copies both into a LibreWolf/Firefox profile under those names. Edit
the files in `branding/firefox/content/`, then re-run the installer (or rebuild Veilryn).

## Install

1. In LibreWolf, open `about:support` and find **Profile Folder** → click **Open Folder**.
   Copy that folder's path from the Explorer address bar.
2. In PowerShell, from this folder, run:

   ```powershell
   .\install.ps1 -ProfilePath "PASTE-PROFILE-PATH-HERE"
   ```

   If Windows blocks the script, run it once with
   `powershell -ExecutionPolicy Bypass -File .\install.ps1 -ProfilePath "..."`.
3. Fully quit LibreWolf (Ctrl+Shift+Q) and start it again.

The installer backs up existing `userChrome.css` / `userContent.css` as
`*.backup-<date>-<time>.css` and turns on custom CSS
(`toolkit.legacyUserProfileCustomizations.stylesheets`) in the profile's `user.js`.

**Uninstall:** delete the two files from `<profile>\chrome\` (or restore a backup) and restart.

## Options (no code needed)

In Veilryn builds these are in **Settings > Veilryn**. In LibreWolf/Firefox, open
`about:config`, type the exact name, choose the type shown, click **+**.
They apply instantly; delete the pref to undo.

| Pref | Type | Effect |
|---|---|---|
| `veilryn.accent` | String | Accent colour: `crimson`, `cyan`, `violet`, `amber` or `white` (default: silver) |
| `veilryn.density.compact` | Boolean | Smaller tabs, address bar and spacing |
| `veilryn.tabs.square` | Boolean | Rectangular tabs instead of cut corners |
| `veilryn.font.chakra` | Boolean | Chakra Petch font in the interface (default: on). The font files ship inside Veilryn builds, so in LibreWolf/Firefox the prototype falls back to the system font. |

## Editing

- Colours, sizes and spacing: the variables at the top of each file (Section 1).
  The palette is defined in **both** files. Change a colour in both.
- CSS files are read **only at browser start**: restart after every edit.
  The about:config switches are the exception; they apply live.
- Inspect the live interface with the Browser Toolbox (Ctrl+Alt+Shift+I). In Veilryn
  builds it is off by default; turn on `devtools.chrome.enabled` in about:config first.
