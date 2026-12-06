/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: websites. Lists what the user chose per site (zoom, dark mode) so it can be seen and forgotten.
// This only reads and clears Firefox's own zoom store and Veilryn's own dark mode lists: nothing here styles a
// website, and nothing is sent anywhere. Privileged page: createElement and textContent only.

const ZOOM_NAME = "browser.content.full-zoom";
const SITE_ZOOM_PREF = "browser.zoom.siteSpecific";
const FULL_ZOOM_PREF = "browser.zoom.full";
const DARK_ENABLED_PREF = "veilryn.darkmode.enabledFor";
const DARK_DISABLED_PREF = "veilryn.darkmode.disabledFor";
const MAX_SITES = 500;
// A host name, or an address in brackets: anything else in a stored list is ignored, never shown.
const HOST = /^[a-z0-9.:_\[\]-]{1,253}$/i;

const $ = selector => document.querySelector(selector);
const cps = Cc["@mozilla.org/content-pref/service;1"].getService(Ci.nsIContentPrefService2);

/** Hosts from one of Veilryn's JSON lists; anything that is not a short host string is dropped. */
function parseHosts(json) {
  let list;
  try {
    list = JSON.parse(json);
  } catch {
    return [];
  }
  return Array.isArray(list) ? [...new Set(list.filter(h => typeof h == "string" && HOST.test(h)))].slice(0, MAX_SITES) : [];
}

/** Saved zoom per site, from Firefox's content preferences (private windows are never stored there). */
function savedZooms() {
  return new Promise(resolve => {
    const sites = [];
    cps.getByName(ZOOM_NAME, null, {
      handleResult(pref) {
        const level = Number(pref.value);
        // No domain: the default zoom for every site, which is not a site's own choice.
        if (typeof pref.domain == "string" && HOST.test(pref.domain) && level > 0 && level < 10 && sites.length < MAX_SITES) {
          sites.push({ host: String(pref.domain), level });
        }
      },
      handleCompletion: () => resolve(sites.sort((a, b) => a.host.localeCompare(b.host))),
      handleError: () => resolve(sites),
    });
  });
}

function row(host, detail, buttonId, onForget) {
  const item = document.createElement("li");
  item.className = "site";
  const name = document.createElement("span");
  name.className = "site-name";
  name.textContent = host;
  const info = document.createElement("span");
  info.className = "site-detail";
  info.textContent = detail;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "bar mini";
  document.l10n.setAttributes(button, buttonId, { site: host });
  button.addEventListener("click", () => onForget().catch(console.error));
  item.append(name, info, button);
  return item;
}

function fill(list, none, rows) {
  list.replaceChildren(...rows);
  none.hidden = rows.length > 0;
}

function removeZoom(host) {
  return new Promise(resolve => cps.removeByDomainAndName(host, ZOOM_NAME, null, { handleCompletion: resolve }));
}

// Removes only this host from the stored list: other entries (even ones this page does not show) are kept as they are.
async function forgetDark(host) {
  for (const pref of [DARK_ENABLED_PREF, DARK_DISABLED_PREF]) {
    let list;
    try {
      list = JSON.parse(Services.prefs.getStringPref(pref, "[]"));
    } catch {
      continue;
    }
    if (Array.isArray(list) && list.includes(host)) {
      Services.prefs.setStringPref(pref, JSON.stringify(list.filter(h => h !== host)));
    }
  }
}

function darkRows() {
  const on = parseHosts(Services.prefs.getStringPref(DARK_ENABLED_PREF, "[]"));
  const off = parseHosts(Services.prefs.getStringPref(DARK_DISABLED_PREF, "[]"));
  return [
    ...on.map(host => ({ host, id: "veilryn-studio-sites-dark-on", forget: () => forgetDark(host) })),
    ...off.map(host => ({ host, id: "veilryn-studio-sites-dark-off", forget: () => forgetDark(host) })),
  ];
}

export async function renderWebsites() {
  $("#sites-zoom-site").checked = Services.prefs.getBoolPref(SITE_ZOOM_PREF, true);
  $("#sites-zoom-text").checked = !Services.prefs.getBoolPref(FULL_ZOOM_PREF, true);
  const zooms = await savedZooms();
  fill(
    $("#sites-zoom"),
    $("#sites-zoom-none"),
    zooms.map(({ host, level }) =>
      row(host, `${Math.round(level * 100)}%`, "veilryn-studio-sites-forget", async () => {
        await removeZoom(host);
        await renderWebsites();
      })
    )
  );
  const dark = darkRows();
  fill(
    $("#sites-dark"),
    $("#sites-dark-none"),
    dark.map(({ host, id, forget }) => {
      const item = row(host, "", "veilryn-studio-sites-forget", forget);
      document.l10n.setAttributes(item.querySelector(".site-detail"), id);
      return item;
    })
  );
}

export function initWebsites() {
  $("#sites-zoom-site").addEventListener("change", event => Services.prefs.setBoolPref(SITE_ZOOM_PREF, event.target.checked));
  // Zoom text only is the opposite of full-page zoom.
  $("#sites-zoom-text").addEventListener("change", event => Services.prefs.setBoolPref(FULL_ZOOM_PREF, !event.target.checked));
  $("#sites-zoom-clear").addEventListener("click", async () => {
    const [title, body] = await document.l10n.formatValues([{ id: "veilryn-studio-sites-clear-title" }, { id: "veilryn-studio-sites-clear-body" }]);
    if (Services.prompt.confirm(window, title, body)) {
      // The name also holds the default zoom of Settings; it is put back.
      const fallback = await new Promise(resolve => {
        let value = null;
        cps.getGlobal(ZOOM_NAME, null, { handleResult: pref => (value = pref.value), handleCompletion: () => resolve(value), handleError: () => resolve(value) });
      });
      await new Promise(resolve => cps.removeByName(ZOOM_NAME, null, { handleCompletion: resolve }));
      if (fallback !== null) {
        await new Promise(resolve => cps.setGlobal(ZOOM_NAME, fallback, null, { handleCompletion: resolve }));
      }
      await renderWebsites();
    }
  });
  // Zoom is also changed from the browser's own controls, which do not touch a pref this page watches.
  window.addEventListener("focus", () => renderWebsites().catch(console.error));
}
