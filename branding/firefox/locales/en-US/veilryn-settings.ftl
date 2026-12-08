# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## Settings > Veilryn (content/veilryn-settings.mjs)

pane-veilryn-title = Veilryn
    .title = { pane-veilryn-title }

pane-veilryn-studio-title = Customization Studio
    .title = { pane-veilryn-studio-title }

veilryn-studio-pane-header =
    .heading = Customization Studio


veilryn-pane-header =
    .heading = Veilryn

## Look

veilryn-look-group =
    .label = Look

veilryn-open-studio =
    .label = Open Customization Studio

veilryn-palette =
    .label = Colour palette
    .description = Recolours the whole browser: toolbars, tabs, menus, the sidebar and Veilryn's pages. Websites are not affected.

veilryn-palette-veilryn =
    .label = Veilryn (default)
veilryn-palette-midnight =
    .label = Midnight Black
veilryn-palette-obsidian =
    .label = Obsidian
veilryn-palette-arctic =
    .label = Arctic Blue
veilryn-palette-cyberpunk =
    .label = Cyberpunk
veilryn-palette-crimson =
    .label = Crimson
veilryn-palette-emerald =
    .label = Emerald
veilryn-palette-violet =
    .label = Violet
veilryn-palette-monochrome =
    .label = Monochrome
veilryn-palette-oled =
    .label = OLED Black
veilryn-palette-synthwave =
    .label = Synthwave

veilryn-accent =
    .label = Accent colour
    .description = For the Veilryn palette; the other palettes bring their own accent.

veilryn-accent-silver =
    .label = Silver
veilryn-accent-crimson =
    .label = Crimson
veilryn-accent-cyan =
    .label = Cyan
veilryn-accent-violet =
    .label = Violet
veilryn-accent-amber =
    .label = Amber
veilryn-accent-white =
    .label = White

veilryn-compact =
    .label = Compact mode
    .description = Smaller tabs, address bar and spacing.

veilryn-square-tabs =
    .label = Square tabs
    .description = Plain rectangular tabs instead of cut corners.

veilryn-font =
    .label = Use the Veilryn font
    .description = Chakra Petch for menus, tabs and Veilryn's pages. Websites keep their own fonts.

## Security level

veilryn-security-group =
    .label = Security level
    .description = How much websites are allowed to run. Higher levels block features attackers use against browsers, and break more sites. NoScript (installed with Veilryn) enforces the script rules and uBlock Origin keeps filtering ads and trackers at every level. Restart Veilryn after changing it so the JavaScript engine switches apply.

veilryn-security-level =
    .label = Level
    .description = { $status }
veilryn-security-balanced =
    .label = Balanced: everything works (recommended)
veilryn-security-strict =
    .label = Strict: scripts only on https sites; some fonts and math off; audio and video need a click
veilryn-security-maximum =
    .label = Maximum: JavaScript off by default, static sites only
veilryn-security-custom =
    .label = Custom (a related setting was changed by hand)

## Fingerprinting

veilryn-fingerprinting-group =
    .label = Fingerprinting
    .description = Everything in this group changes what websites can see about your device. Turning a protection off makes you easier to recognise; the recommended settings are the ones already on.

veilryn-fingerprinting =
    .label = resistFingerprinting
    .description = Firefox's full resist-fingerprinting mode: hides details that identify your device, such as timezone (shown as UTC), screen size, fonts and hardware. Some sites show the wrong time or ask you to confirm English pages. When off, Veilryn's lighter fingerprinting protection still applies.

veilryn-hide-dark-mode =
    .label = Hide dark mode from websites
    .description = Websites always see light mode (recommended). Showing your dark theme to sites is one more detail that identifies you; Veilryn's dark mode still darkens pages for you.

veilryn-block-canvas-extraction =
    .label = Block canvas image reading
    .description = Sites get random noise instead of images read back from a canvas until you allow them. Strongest canvas protection, but images you upload on many chat and social sites arrive scrambled. When off, canvas readouts still get subtle per-session noise.

veilryn-webgpu =
    .label = Allow WebGPU
    .description = Lets sites use your graphics card directly. Off by default: it exposes details about the card, and sites fall back to WebGL. Turning it on makes you easier to recognise.

veilryn-webmidi =
    .label = Allow Web MIDI
    .description = Lets sites see and use connected music devices. Off by default. Turning it on makes you easier to recognise.

veilryn-letterboxing =
    .label = Letterboxing
    .description = Adds margins around web pages so sites only see a few common window sizes instead of your exact one. Turning it off makes your window size a strong identifier, and changes like compact mode alter it.

## Privacy profile

veilryn-profile-group =
    .label = Privacy profile
    .description = A profile sets fingerprinting, WebRTC, referrer, tracking and cookie protections together. Change any of them yourself and the profile shows as custom; save it as a preset to switch back to it later.

veilryn-profile =
    .label = Profile
veilryn-profile-balanced =
    .label = Balanced: strong privacy, few broken sites (recommended)
veilryn-profile-strict =
    .label = Strict: adds stricter WebRTC and trimmed referrers
veilryn-profile-preset =
    .label = { $name } (your preset)
veilryn-profile-unsaved =
    .label = Custom (not saved)

veilryn-profile-save =
    .label = Save current settings as a preset…
veilryn-profile-delete =
    .label = Delete this preset

## Network privacy

veilryn-network-group =
    .label = Network privacy
    .description = Levels for protections Firefox already has, then advanced options. Stricter levels can break some sites. None of this hides your IP address; a VPN or Tor mode does that.

veilryn-bounce-tracking =
    .label = Bounce tracking protection
    .description = Some links pass you through a tracker's site for a moment ("bounce") so it can set a cookie. Veilryn regularly clears data from sites that only ever do that.

veilryn-clear-on-exit =
    .label = Clear history, cookies and cache when Veilryn closes
    .description = On for new installs. Removes browsing, search and download history, cookies, site data and cached files at exit. Bookmarks, saved passwords, extensions and settings are kept. You stay signed in to sites only until you close Veilryn.

veilryn-doh =
    .label = DNS over HTTPS
    .description = { $state } Change it under Privacy and security. Veilryn does not pick a resolver for you.

veilryn-speculative =
    .label = Connect to a site only when I open it
    .description = Advanced. Firefox normally opens connections to sites before you click (link hovers and page hints), which tells servers what you are about to visit. Turning this off speeds some pages up slightly.

veilryn-remote-settings =
    .label = Update only the lists that protect me
    .description = Advanced. Mozilla's update service normally sends about 35 sets of lists to every browser, including ones for features Veilryn removed. When on, Veilryn fetches only certificate revocation, blocklists and tracking-protection data (13 instead of 35 requests, measured). Anything else keeps the version that came with Veilryn.

veilryn-block-ntlm =
    .label = Block Windows sign-in (NTLM and Kerberos)
    .description = Advanced. Stops sites from asking your computer to sign you in automatically, which can reveal who you are on a work or school network. Always on in Tor mode. Turn on only if you do not rely on company or school sign-in.

veilryn-webrtc =
    .label = Video and voice calls (WebRTC)
    .description = Which of your network addresses websites can learn during calls. Your local IP addresses are always hidden.
veilryn-webrtc-standard =
    .label = Standard: every network route
veilryn-webrtc-enhanced =
    .label = Enhanced: only your main network route (doesn't bypass a VPN)
veilryn-webrtc-strict =
    .label = Strict: also stays on your proxy if you use one (may break some calls)
veilryn-webrtc-custom =
    .label = Custom (changed in about:config)

veilryn-referrer =
    .label = Referrer sent to other sites
    .description = The address of the page you came from, when you follow a link or a page loads something from another site.
veilryn-referrer-standard =
    .label = Standard: only the site's address, as most browsers do
veilryn-referrer-trim =
    .label = Always only the site's address, even if a site asks for more
veilryn-referrer-strict =
    .label = Nothing to other sites (can break some logins and payments)
veilryn-referrer-custom =
    .label = Custom (changed in about:config)

## Website Cleanup (privacy panel: Forget This Site)

veilryn-cleanup-group =
    .label = Forget This Site
    .description = What the privacy panel's Forget This Site selects to begin with. You can change it each time. Saved logins are never selected in advance.

veilryn-cleanup-cookies =
    .label = Cookies
veilryn-cleanup-storage =
    .label = Website storage
    .description = Local and session storage, IndexedDB, Cache Storage and service workers.
veilryn-cleanup-history =
    .label = Browsing history
veilryn-cleanup-cache =
    .label = Cached website data
veilryn-cleanup-permissions =
    .label = Site permissions

veilryn-cleanup-scope =
    .label = Forget
veilryn-cleanup-scope-site =
    .label = The whole website, with its subdomains
veilryn-cleanup-scope-origin =
    .label = Only the exact origin (scheme, host and port)

## Cookie and Consent Management (privacy panel)

veilryn-consent-group =
    .label = Cookie and Consent Management
    .description = Answers supported cookie consent banners with your choices, using Consent-O-Matic's rules bundled with Veilryn. Pages are handled on this device; nothing is sent anywhere. Strictly necessary cookies are always accepted.

veilryn-consent-enabled =
    .label = Automatic Consent Management
veilryn-consent-status =
    .label = Show Consent Management Status
    .description = The privacy panel shows what happened with the current site's banner.
veilryn-consent-functional =
    .label = Accept functional cookies
veilryn-consent-analytics =
    .label = Accept analytics
veilryn-consent-advertising =
    .label = Accept advertising and marketing
veilryn-consent-personalization =
    .label = Accept personalization
veilryn-consent-social =
    .label = Accept social media and third-party integrations

## Developer

## Updates

veilryn-updates-group =
    .label = Updates

# $version: this build's version, e.g. 161.0-2
veilryn-update-check =
    .label = Check for Veilryn updates
    .description = You have Veilryn { $version }. When this is on, Veilryn checks about once a day for a newer release and shows a bar. Update now downloads it, checks that it is signed by the Veilryn release keys and unchanged, then starts the installer; nothing installs without your click. The check sends no cookies or identifiers; the update server (GitHub) sees your IP address.

veilryn-update-check-now =
    .label = Check now

veilryn-developer-group =
    .label = Developer

veilryn-browser-toolbox =
    .label = Allow the Browser Toolbox
    .description = Lets developer tools inspect the browser itself (Ctrl+Alt+Shift+I). Leave off unless you need it.

## Links

veilryn-links-group =
    .label = Useful links

veilryn-about-config =
    .label = All advanced settings (about:config)

veilryn-profile-folder =
    .label = Open profile folder

pane-veilryn-extensions-title = Extensions
    .title = { pane-veilryn-extensions-title }

pane-veilryn-plugins-title = Plugins
    .title = { pane-veilryn-plugins-title }

veilryn-extensions-pane-header =
    .heading = Extensions

veilryn-plugins-pane-header =
    .heading = Plugins

veilryn-extensions-group =
    .label = Installed extensions

veilryn-plugins-group =
    .label = Installed plugins

veilryn-extensions-empty = No extensions are installed.

veilryn-plugins-empty = No plugins are installed.

veilryn-addon-state-active = Active
veilryn-addon-state-off = Off
veilryn-addon-enable = Enable
veilryn-addon-disable = Disable
veilryn-addon-options = Options
veilryn-addon-remove = Remove
veilryn-addon-remove-confirm = Remove { $name }? This cannot be undone.
veilryn-addon-private =
    .label = Run in private windows
veilryn-addon-search =
    .placeholder = Find extensions on addons.mozilla.org
    .aria-label = Find extensions on addons.mozilla.org
veilryn-addon-search-button = Search

## Accessibility and languages (Settings > Veilryn)

veilryn-accessibility-group =
    .label = Accessibility
veilryn-reduce-motion =
    .label = Reduce motion
    .description = Stops Veilryn's own animations. Websites that check for reduced motion see it too.
veilryn-min-font =
    .label = Smallest text size
    .description = Pages cannot show text smaller than this. Off lets each site choose.
veilryn-min-font-0 =
    .label = Off
veilryn-min-font-12 =
    .label = 12 px
veilryn-min-font-14 =
    .label = 14 px
veilryn-min-font-16 =
    .label = 16 px
veilryn-min-font-18 =
    .label = 18 px
veilryn-accessibility-more =
    .label = More accessibility options
veilryn-languages-group =
    .label = Languages
veilryn-languages-manage =
    .label = Languages and translations

## Feedback and help (bottom of the settings nav)

veilryn-feedback-button = Feedback and help

## Vector look: the bars above and below the settings nav

veilryn-vector-previous = Previous section
veilryn-vector-next = Next section
