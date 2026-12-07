/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// This file contains branding-specific prefs.

pref("startup.homepage_override_url", "");
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");
// The time interval between checks for a new version (in seconds)
pref("app.update.interval", 86400); // 24 hours
// Give the user x seconds to react before showing the big UI. default=24 hours
pref("app.update.promptWaitTime", 86400);
// URL user can browse to manually if for some reason all update installation
// attempts fail.
pref("app.update.url.manual", "https://nightly.mozilla.org");
// A default value for the "More information about this update" link
// supplied in the "An update is available" page of the update wizard.
pref("app.update.url.details", "https://nightly.mozilla.org");

// The number of days a binary is permitted to be old
// without checking for an update.  This assumes that
// app.update.checkInstallTime is true.
pref("app.update.checkInstallTime.days", 2);

// Give the user x seconds to reboot before showing a badge on the hamburger
// button. default=immediately
pref("app.update.badgeWaitTime", 0);

// Number of usages of the web console.
// If this is less than 5, then pasting code into the web console is disabled
// Keep the console paste warning on (Nightly's dev branding sets 5, which disables it).
pref("devtools.selfxss.count", 0);

// Non-official builds turn these on by default (modules/libpref/init/all.js);
// match official Firefox. Developers can flip them in about:config.
// chrome.enabled also suppresses the paste warning above.
pref("devtools.chrome.enabled", false, sticky);
pref("devtools.debugger.remote-enabled", false, sticky);

// Veilryn look (Settings > Veilryn). Read live by veilryn-chrome.css and
// veilryn-content.css through @media -moz-pref().
pref("veilryn.accent", "silver"); // silver, crimson, cyan, violet, amber, white
// Customization Studio (privacy/modules/VeilrynStudio.sys.mjs): palette id, and the user's own colours as JSON.
pref("veilryn.studio.palette", "veilryn");
pref("veilryn.studio.colors", "{}");
pref("veilryn.studio.userPalettes", "[]");
pref("veilryn.studio.css.enabled", false);
// Style profiles (stage 5): the saved list, the one in use and the one applied at startup; "" for none.
pref("veilryn.studio.profile.list", "[]");
pref("veilryn.studio.profile.active", "");
pref("veilryn.studio.profile.default", "");
// Wallpapers (stage 6): {same, all, newtab, pages, sidebar}; images are in <profile>/veilryn-studio/wallpapers/.
pref("veilryn.studio.backgrounds", "{}");
// Interface sounds (stage 7), off by default: {pack, volume, events: {id: {on, volume, custom}}}.
pref("veilryn.studio.sounds.enabled", false);
pref("veilryn.studio.sounds", "{}");
pref("veilryn.studio.keyboard.enabled", false);
pref("veilryn.studio.keyboard", "{}");
pref("veilryn.studio.motion", "default");
pref("veilryn.studio.motion.custom", "{}");
pref("veilryn.studio.effects", "{}");
pref("veilryn.studio.animations", "{}");
// Websites in the sidebar [{id, url, title}] (https only) and where its buttons sit {order, bottom}.
pref("veilryn.studio.webpanels", "[]");
pref("veilryn.studio.sidebar", "{}");
// The Veilryn widgets added to the sidebar. The Studio's button is there from the start.
pref("veilryn.studio.widgets", "[\"studio\"]");
// Size and shape of tabs, and of the toolbar, address bar, sidebar and menus; unset by default.
pref("veilryn.studio.tabs", "{}");
pref("veilryn.studio.chrome", "{}");
// Fonts for parts of Veilryn's interface, and toolbar icons {style, custom}; files in <profile>/veilryn-studio/icons/.
pref("veilryn.studio.fonts", "{}");
pref("veilryn.studio.icons", "{}");
// Custom CSS stylesheets [{id, name, enabled}]; "custom" is <profile>/veilryn-studio/css/custom.css.
pref("veilryn.studio.css.profiles", "[{\"id\":\"custom\",\"name\":\"My stylesheet\",\"enabled\":true}]");
pref("veilryn.density.compact", false);
pref("veilryn.studio.focus.bookmarks", false);
pref("veilryn.tabs.square", false);

// Hide Firefox-only Settings pages. Firefox Labs is turned off by the
// UserMessaging policy in distribution/policies.json.
pref("browser.preferences.moreFromMozilla", false);
pref("veilryn.font.chakra", true); // Chakra Petch in the browser UI and Veilryn's pages

// Privacy panel: Website Cleanup (Forget This Site). Defaults for the panel's
// switches; saved logins are never pre-selected. Scope: "site" or "origin".
pref("veilryn.cleanup.defaults", "{\"cookies\":true,\"storage\":true,\"history\":false,\"cache\":true,\"permissions\":false}");
pref("veilryn.cleanup.scope", "site");
// Privacy panel: Cookie and Consent Management (Consent-O-Matic engine).
// Categories: JSON of functional/analytics/advertising/personalization/social,
// all rejected unless set true. Strictly necessary is always accepted.
pref("veilryn.consent.enabled", true);
// Privacy panel: Clear Tracking Parameters (ClearURLs port).
pref("veilryn.urlclean.enabled", true);
// Updates: Veilryn's version is <Firefox version>-<veilryn.release>. Bump the
// release for each Veilryn build of the same Firefox; back to 1 on a new Firefox.
pref("veilryn.release", 1);
// "Tell me when a new version is out" (asks GitHub's API; off by default).
pref("veilryn.update.check", false);
// Settings > Veilryn > Privacy profile: the user's saved presets (JSON,
// validated by privacy/core/src/profiles.rs).
pref("veilryn.profiles.custom", "[]");
pref("veilryn.consent.showStatus", true);
pref("veilryn.consent.categories", "{}");
