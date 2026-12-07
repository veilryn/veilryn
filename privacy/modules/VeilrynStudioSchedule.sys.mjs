/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Customization Studio: theme schedule (docs/customization-studio-plan.md, stage 15).
 *
 * Switches the style profile by time of day, or with the system's light/dark setting, by calling the same
 * switch the Profiles page uses. The time and the system setting are read in the browser's own process and
 * go nowhere: no website can see them or the schedule. Like any profile switch, it replaces the colour
 * overrides that are not saved in a profile.
 */

const ID = /^[a-z0-9-]{1,40}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const SCHEDULE_PREF = "veilryn.studio.schedule";
export const MODES = ["off", "system", "time"];
export const DEFAULT_SCHEDULE = { mode: "off", light: "", dark: "", from: "19:00", to: "07:00" };

/** The saved schedule as untrusted JSON: anything unexpected falls back to the default for that field. */
export function parseSchedule(json) {
  let raw = null;
  try {
    raw = typeof json == "string" && json.length <= 1024 ? JSON.parse(json) : null;
  } catch (e) {}
  const s = raw && typeof raw == "object" && !Array.isArray(raw) ? raw : {};
  const id = v => (v === "" || (typeof v == "string" && ID.test(v)) ? v : "");
  const time = (v, fallback) => (typeof v == "string" && TIME.test(v) ? v : fallback);
  return {
    mode: MODES.includes(s.mode) ? s.mode : "off",
    light: id(s.light),
    dark: id(s.dark),
    from: time(s.from, DEFAULT_SCHEDULE.from),
    to: time(s.to, DEFAULT_SCHEDULE.to),
  };
}

const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** True from `from` up to (not including) `to`, also across midnight. Equal times never count as night. */
export function isNight(now, from, to) {
  const m = now.getHours() * 60 + now.getMinutes();
  const [f, t] = [minutes(from), minutes(to)];
  return f <= t ? m >= f && m < t : m >= f || m < t;
}

/** The profile id the schedule wants right now, or "" for none. */
export function wanted(schedule, { systemDark, now }) {
  if (schedule.mode == "system") {
    // null: the system setting could not be read yet (no window), so nothing changes.
    return systemDark === null ? "" : systemDark ? schedule.dark : schedule.light;
  }
  if (schedule.mode == "time") {
    return isNight(now, schedule.from, schedule.to) ? schedule.dark : schedule.light;
  }
  return "";
}

// The operating system's own setting. Veilryn's dark toolbar theme does not change it, unlike
// Services.appinfo.chromeColorSchemeIsDark, which would always say dark.
function systemDark() {
  const win = Services.wm.getMostRecentWindow("navigator:browser");
  return win ? win.matchMedia("(-moz-system-dark-theme)").matches : null;
}

let last = "";

export const VeilrynStudioSchedule = {
  /** Called from VeilrynStudio.init, so not in Troubleshoot Mode. */
  init() {
    const { setInterval } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
    // A profile is switched only when the wanted one changes, so a profile picked by hand is not undone every
    // minute. A new mode or profile choice applies at once; moving a time alone switches only if it changes
    // the wanted profile, so colours not saved in a profile are kept.
    let previous = parseSchedule(Services.prefs.getStringPref(SCHEDULE_PREF, "{}"));
    Services.prefs.addObserver(SCHEDULE_PREF, () => {
      const next = parseSchedule(Services.prefs.getStringPref(SCHEDULE_PREF, "{}"));
      if (["mode", "light", "dark"].some(key => next[key] != previous[key])) {
        last = "";
      }
      previous = next;
      this.check().catch(console.error);
    });
    Services.obs.addObserver(() => this.check().catch(console.error), "look-and-feel-changed");
    Services.obs.addObserver(() => this.check().catch(console.error), "browser-delayed-startup-finished");
    setInterval(() => this.check().catch(console.error), 60 * 1000);
    return this.check();
  },

  async check() {
    const schedule = parseSchedule(Services.prefs.getStringPref(SCHEDULE_PREF, "{}"));
    const id = wanted(schedule, { systemDark: systemDark(), now: new Date() });
    if (!id || id == last) {
      return;
    }
    last = id;
    const { VeilrynStudioProfiles } = ChromeUtils.importESModule("resource:///modules/VeilrynStudioProfiles.sys.mjs");
    await VeilrynStudioProfiles.switch(id).catch(e => console.error("Veilryn Studio: scheduled profile not applied", e));
  },
};
