/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Veilryn privacy defaults. Plain defaults, not locked: users can change any
// of them in Settings or about:config.
//
// The "00-" prefix matters: default pref files load in REVERSE alphabetical
// order and the last one wins, so this file must sort first to override
// Firefox's own firefox.js.

// --- Fingerprinting --------------------------------------------------------
// Real resist-fingerprinting (Settings > Veilryn > Resist fingerprinting).
// Firefox's RFP turns every protection on and ignores the overrides list
// (nsRFPService::IsRFPEnabledFor), including the canvas rules that give sites
// random noise instead of the real image when they read a canvas, which
// scrambles uploads on sites that resize pictures. Veilryn's Gecko patch
// (patches/0006) makes those canvas rules a separate switch
// (blockCanvasExtraction, on by default: full RFP canvas blocking) and makes "sites can see dark mode" follow the
// overrides below. Needs Veilryn's full build: an artifact build runs
// Mozilla's unpatched engine, where RFP still scrambles uploaded images.
//
// Underneath, Firefox's fingerprinting protection stays on with every target
// except those canvas rules, so turning RFP off
// still leaves that protection, including per-site canvas randomization.
pref("privacy.resistFingerprinting", true);
pref("privacy.resistFingerprinting.pbmode", true);
pref("privacy.resistFingerprinting.veilryn.blockCanvasExtraction", true);
// Letterboxing (Settings > Veilryn): adds margins so the page area is one of a few
// common sizes. On by default: measured in the Mullvad comparison, with it off every
// window reported its exact size (984x605, 1321x704, ...), a strong identifier.
// Firefox has no default value for it, so privacy profiles couldn't tell "off" from "not set".
pref("privacy.resistFingerprinting.letterboxing", true);
pref("privacy.fingerprintingProtection", true);
pref("privacy.fingerprintingProtection.pbmode", true);
// -EfficientCanvasRandomization: it only adds random metadata to exported PNGs
// and takes precedence over CanvasRandomization, leaving canvas pixels (and
// getImageData) unmodified; without it, every readout gets pixel noise.
pref("privacy.fingerprintingProtection.overrides", "+AllTargets,-CanvasImageExtractionPrompt,-CanvasExtractionBeforeUserInputIsBlocked,-EfficientCanvasRandomization");
// Don't let a remotely updated list relax protections on particular sites.
pref("privacy.fingerprintingProtection.remoteOverrides.enabled", false);

// --- Tracking protection: Firefox's "Strict" set ----------------------------
// Same values as browser.contentblocking.features.strict, so Settings shows
// "Strict" and users can switch to Standard or Custom.
pref("privacy.trackingprotection.enabled", true);
pref("privacy.trackingprotection.pbmode.enabled", true);
pref("privacy.trackingprotection.cryptomining.enabled", true);
pref("privacy.trackingprotection.fingerprinting.enabled", true);
pref("privacy.trackingprotection.socialtracking.enabled", true);
pref("privacy.trackingprotection.emailtracking.enabled", true);
pref("privacy.trackingprotection.emailtracking.pbmode.enabled", true);
pref("privacy.trackingprotection.consentmanager.skip.enabled", false);
pref("privacy.trackingprotection.consentmanager.skip.pbmode.enabled", false);
pref("privacy.annotate_channels.strict_list.enabled", true);
pref("network.cookie.cookieBehavior", 5);          // Total Cookie Protection
pref("network.cookie.cookieBehavior.pbmode", 5);
pref("network.http.referer.disallowCrossSiteRelaxingDefault", true);
pref("network.http.referer.disallowCrossSiteRelaxingDefault.top_navigation", true);
pref("privacy.query_stripping.enabled", true);
pref("privacy.query_stripping.enabled.pbmode", true);
pref("privacy.bounceTrackingProtection.mode", 1);  // MODE_ENABLED
// Global Privacy Control: tells sites not to sell or share your data
// (Sec-GPC header, navigator.globalPrivacyControl). Sites may ignore it.
pref("privacy.globalprivacycontrol.enabled", true);

// --- Telemetry, studies, data collection ------------------------------------
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.newProfilePing.enabled", false);
pref("toolkit.telemetry.shutdownPingSender.enabled", false);
pref("toolkit.telemetry.updatePing.enabled", false);
pref("toolkit.telemetry.bhrPing.enabled", false);
pref("toolkit.telemetry.firstShutdownPing.enabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("browser.discovery.enabled", false);
pref("browser.crashReports.unsubmittedCheck.autoSubmit2", false);

// --- New tab and address bar: no sponsored or recommended content -----------
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("browser.urlbar.quicksuggest.enabled", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);
// On a search results page, show the page's real address, not the search words.
// Firefox treats persisted search words like typed text and hides every
// address-bar button with them (Veilryn's privacy panel, the Tor button).
pref("browser.urlbar.showSearchTerms.enabled", false);
pref("extensions.getAddons.showPane", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);

// --- Network: no speculative connections, no WebRTC IP leak -------------------
pref("network.prefetch-next", false);
pref("network.dns.disablePrefetch", true);
pref("browser.urlbar.speculativeConnect.enabled", false);
pref("browser.places.speculativeConnect.enabled", false);
// Firefox opens extra connections to a site before a page asks for them (up to 20 at once by
// default: <link rel=preconnect>, link hovers, address-bar hints). That reveals your browsing
// intent to servers and networks. Measured in the Mullvad comparison: with this at 0 a
// preconnect hint opened no connection; at the default it opened one.
pref("network.http.speculative-parallel-limit", 0);
// Resolve names only when a page is actually opened: no DNS lookups for every link on a page
// (the https setting is already off; plain-http pages default to on).
pref("dom.prefetch_dns_for_anchor_http_document", false);
pref("network.dns.disablePrefetchFromHTTPS", true);
// Without Veilryn's "bypass protection" build flag, Firefox lets code mark a request to skip the
// proxy you configured (extensions, internal requests). Off: a VPN or proxy setting applies to all.
pref("network.proxy.allow_bypass", false);
// Rarely used APIs that expose hardware details (a GPU adapter description; connected MIDI
// devices). Sites fall back to WebGL and to no MIDI. Mullvad disables both.
pref("dom.webgpu.enabled", false);
pref("dom.webmidi.enabled", false);
// Remote Settings (Mozilla's update service for lists and rules) normally syncs about 35
// collections in the first minutes, including ones for features Veilryn removed (AI prompts,
// translations, new-tab sponsors, top sites, search telemetry, devtools device lists, password
// recipes...). Veilryn's engine patch (patches/0013) syncs only what protects you:
//   every security-state/* collection (certificate revocation, intermediates, OneCRL) and every
//   blocklists/* collection (add-ons, graphics), by bucket so a new one is never missed; plus the
//   tracking-protection data: tracking-protection-lists, anti-tracking-url-decoration,
//   query-stripping, url-classifier-skip-urls, url-classifier-exceptions, partitioning-exempt-urls
//   (cookie-partitioning exceptions), bounce-tracking-protection-exceptions, hijack-blocklists;
//   and addons-manager-settings.
// Deliberately NOT synced (they keep the data shipped in the browser): fingerprinting-protection-
// overrides (Veilryn turns remote overrides off), webcompat-interventions (Mozilla-pushed page
// fixes), doh-config/doh-providers (Veilryn lets you pick your resolver), and the feature
// collections above. Measured: 35 collections requested before, 13 after. Clear this pref
// (empty string) to sync every collection like Firefox. Revisit this list when Firefox is updated.
pref("services.settings.veilryn.allowed_collections", "security-state/*,blocklists/*,main/tracking-protection-lists,main/anti-tracking-url-decoration,main/query-stripping,main/url-classifier-skip-urls,main/url-classifier-exceptions,main/partitioning-exempt-urls,main/bounce-tracking-protection-exceptions,main/hijack-blocklists,main/addons-manager-settings");
pref("media.peerconnection.ice.default_address_only", true);

// --- HTTPS-Only mode -------------------------------------------------------------
pref("dom.security.https_only_mode", true);

// --- Nothing phones home ------------------------------------------------------
// No telemetry, crash reports, studies, experiments or Mozilla account/cloud
// features. Every pref below exists in Firefox 160 (checked against libpref
// and the tree). Security services that contact Mozilla/Google (blocklists,
// certificate revocation, tracking-protection lists, Safe Browsing, extension
// updates) are listed separately in docs/settings-expansion-plan.md.
// Telemetry: no endpoint, no pings (upload is already off above).
pref("toolkit.telemetry.server", "data:,");
pref("toolkit.telemetry.user_characteristics_ping.opt-out", true);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry.privatePing.enabled", false);
pref("browser.search.serpEventTelemetryCategorization.enabled", false);
// Crash reports: never sent (the build step also turns the crash reporter off).
pref("breakpad.reportURL", "");
pref("browser.tabs.crashReporting.sendReport", false);
pref("browser.crashReports.unsubmittedCheck.enabled", false);
// Windows "default browser agent" scheduled task (reports to Mozilla).
pref("default-browser-agent.enabled", false);
// Studies, experiments, remote recommendations.
pref("app.normandy.api_url", "");
pref("nimbus.rollouts.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("browser.uitour.enabled", false);
pref("browser.vpn_promo.enabled", false);
// New tab: no remote content (sponsored tiles, stories, weather).
pref("browser.newtabpage.activity-stream.discoverystream.enabled", false);
pref("browser.newtabpage.activity-stream.showWeather", false);
pref("browser.topsites.contile.enabled", false);
// Region lookup by IP (Mozilla Location Service).
pref("browser.region.network.url", "");
pref("browser.region.update.enabled", false);
// Connectivity and captive-portal pings (detectportal.firefox.com).
pref("network.connectivity-service.enabled", false);
pref("network.captive-portal-service.enabled", false);
// Mozilla accounts and Sync.
pref("identity.fxaccounts.enabled", false);
// AI features: model downloads from Mozilla and third-party chatbots.
pref("browser.ml.enable", false);
pref("browser.ml.chat.enabled", false);
// Trending searches fetched from the search engine as you type.
pref("browser.urlbar.trending.featureGate", false);
// Daily add-on metadata fetch from addons.mozilla.org (sends installed add-ons).
pref("extensions.getAddons.cache.enabled", false);
// Safe Browsing keeps its local lists, but doesn't send download details to Google.
pref("browser.safebrowsing.downloads.remote.enabled", false);
// Media plugins downloaded at startup: Widevine DRM from Google and OpenH264
// from Cisco, plus their update checks. DRM stays off until the user turns
// on "Play DRM-controlled content" in Settings; OpenH264 can be re-enabled in
// Add-ons > Plugins (WebRTC calls fall back to VP8 without it).
pref("media.eme.enabled", false);
pref("media.gmp-gmpopenh264.enabled", false);
// The add-on manager's periodic plugin check installs missing plugins whatever
// "enabled" says; only "autoupdate" stops it (GMPProvider.findUpdates). To use
// DRM: turn it on in Settings, then allow updates for Widevine in Add-ons > Plugins.
pref("media.gmp-gmpopenh264.autoupdate", false);
pref("media.gmp-widevinecdm.autoupdate", false);
// Firefox's startup task still asks aus5.mozilla.org which plugins exist
// (sending the browser version); an empty address stops that too. Restore
// this pref (about:config) to download DRM or OpenH264 again.
pref("media.gmp-manager.url", "");
// The plugin check asks Google's update service about Widevine before it
// looks at whether DRM is on (GMPInstallManager.adjustForChromiumUpdateService).
pref("media.gmp-widevinecdm.allow-chromium-update", false);
pref("media.gmp-widevinecdm-l1.allow-chromium-update", false);
// OpenH264 still downloads from Cisco unless hidden (the installer's first
// check, GMPUtils.isPluginHidden). Hidden also removes it from Add-ons > Plugins.
pref("media.gmp-gmpopenh264.visible", false);
// Veilryn asks when a site needs DRM or OpenH264 (privacy/modules/
// VeilrynMediaPlugins.sys.mjs), so Firefox's own DRM bar is off to avoid two.
pref("browser.eme.ui.enabled", false);
// Search suggestions from the search engine send what you type as you type.
// History and bookmark suggestions stay on (they are local).
pref("browser.search.suggest.enabled", false);
// System add-on updates from Mozilla (aus5.mozilla.org).
pref("extensions.systemAddon.update.enabled", false);
pref("extensions.systemAddon.update.url", "");
// Web push: a permanent connection to push.services.mozilla.com. Sites can't
// send push notifications while their tab is closed.
pref("dom.push.connection.enabled", false);
// New tab wallpapers downloaded from Mozilla.
pref("browser.newtabpage.activity-stream.newtabWallpapers.enabled", false);
