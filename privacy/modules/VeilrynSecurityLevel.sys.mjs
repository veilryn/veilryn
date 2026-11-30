/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Veilryn's security levels: Balanced, Strict, Maximum.
 *
 * Adapted from Tor Browser / Mullvad Browser's Security Level
 * (toolkit/components/securitylevel/SecurityLevel.sys.mjs, MPL 2.0): the same
 * prefs and the same NoScript policy per level, without its restart prompts
 * and slider. Balanced = Mullvad "Standard", Strict = "Safer", Maximum = "Safest".
 *
 *  - Prefs: the JavaScript JIT, MathML, Graphite, OpenType-SVG and SVG switches below.
 *    Balanced clears Veilryn's own values (Firefox's defaults apply).
 *  - NoScript (a force-installed add-on) decides what each site may run. Its
 *    policy is sent to its background page whenever it starts, and again when
 *    the level changes. Balanced sends "everything allowed": a stock NoScript
 *    would block most of the web.
 *
 * uBlock Origin is unaffected: it filters network requests; NoScript decides
 * which kinds of content a site may run. They act independently.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
});

const logger = console.createInstance({ maxLogLevel: "Info", prefix: "VeilrynSecurityLevel" });

const PREF_LEVEL = "veilryn.security.level";
const NOSCRIPT_ID = "{73a6fe31-595d-460b-a920-fcc0f8843232}";
const LEVELS = ["balanced", "strict", "maximum"];

// Pref -> value at [balanced, strict, maximum]. Balanced = Firefox's default (the user value is cleared).
const PREFS = {
  "javascript.options.ion": [true, false, false],
  "javascript.options.baselinejit": [true, false, false],
  "javascript.options.native_regexp": [true, false, false],
  // WebAssembly's own compilers: NoScript also blocks WebAssembly at these levels, this keeps
  // "JIT off" true if a site is allowed to run it. (javascript.options.asmjs, which Tor and Mullvad
  // list, does not exist in Firefox 160, so there is nothing to set for asm.js.)
  "javascript.options.wasm_baselinejit": [true, false, false],
  "javascript.options.wasm_optimizingjit": [true, false, false],
  "mathml.disabled": [false, true, true],
  "gfx.font_rendering.graphite.enabled": [true, false, false],
  "gfx.font_rendering.opentype_svg.enabled": [true, false, false],
  "svg.disabled": [false, false, true],
};

// NoScript capabilities. "max" = everything; "min" = only frames and the basics.
const MAX_CAPS = ["fetch", "font", "frame", "media", "object", "other", "script", "wasm", "webgl", "noscript"];
const MIN_CAPS = ["frame", "other", "noscript"];
// Index 0 = balanced, 1 = strict, 2 = maximum.
const UNTRUSTED_CAPS = [MAX_CAPS, ["frame", "font", "object", "other", "noscript"], MIN_CAPS];
const DEFAULT_CAPS = [
  MAX_CAPS,
  ["fetch", "font", "frame", "object", "other", "script", "noscript"], // https sites only (see untrusted)
  MIN_CAPS,
];

function noscriptSettings(index) {
  return {
    __meta: { name: "updateSettings", recipientInfo: null },
    policy: {
      DEFAULT: { capabilities: DEFAULT_CAPS[index], temp: false },
      TRUSTED: { capabilities: MAX_CAPS, temp: false },
      UNTRUSTED: { capabilities: UNTRUSTED_CAPS[index], temp: false },
      // Strict: plain-http sites are untrusted (no script, media, WebGL, WebAssembly, fetch).
      sites: { trusted: [], untrusted: [[], ["http:"], []][index], custom: {}, temp: [] },
      enforced: true,
      autoAllowTop: false,
    },
    sync: {
      // Cross-tab identity leak protection in private windows.
      TabGuardMode: "incognito",
      TabGuardPrompt: "post",
    },
    // Host-specific metadata: lets NoScript cooperate by versioning these settings.
    settingsHost: { id: "veilryn", version: 2 },
    // NoScript's "managed by the browser" mode (what Tor and Mullvad Browser use): the browser's
    // policy applies, the first-run questionnaire closes itself, and site choices are forgotten
    // at exit. The option "overrideTorBrowserPolicy" in NoScript lets a user keep their choices.
    isTorBrowser: true,
    tabId: -1,
  };
}

function prefValue(name, defaultValue) {
  return Services.prefs.getBoolPref(name, defaultValue);
}

export const VeilrynSecurityLevel = {
  _started: false,
  /** True once NoScript has acknowledged the policy for the current level in this session. */
  noscriptApplied: false,

  /** "balanced" | "strict" | "maximum" | "custom" (the prefs were changed by hand). */
  current() {
    const wanted = Services.prefs.getStringPref(PREF_LEVEL, "balanced");
    const index = Math.max(0, LEVELS.indexOf(wanted));
    const match = Object.entries(PREFS).every(([name, values]) => {
      const def = Services.prefs.getDefaultBranch("").getBoolPref(name, values[0]);
      return prefValue(name, def) === values[index];
    });
    return match ? LEVELS[index] : "custom";
  },

  /** Start-up: enforce the level's prefs and configure NoScript whenever it starts. */
  init() {
    if (this._started) {
      return;
    }
    this._started = true;
    this._applyPrefs(this._levelIndex());
    this._listenForNoScript();
    // NoScript may already be running (a startup race): send now too. Failing is harmless: no receiver yet.
    this._sendNoScript();
  },

  /**
   * Every time NoScript starts (including after it is reloaded or updated mid-session) send its policy
   * again, so a restarted NoScript never runs on its stock policy.
   */
  _listenForNoScript() {
    const wait = lazy.ExtensionParent.veilrynWaitForExtensionMessage;
    if (!wait) {
      return;
    }
    wait(NOSCRIPT_ID, msg => msg?.__meta?.name === "started")
      .then(async () => {
        this.noscriptApplied = false;
        await this._sendNoScript();
        this._listenForNoScript();
      })
      .catch(e => logger.error("NoScript listener failed", e));
  },

  _levelIndex() {
    return Math.max(0, LEVELS.indexOf(Services.prefs.getStringPref(PREF_LEVEL, "balanced")));
  },

  _applyPrefs(index) {
    for (const [name, values] of Object.entries(PREFS)) {
      if (index === 0) {
        if (Services.prefs.prefHasUserValue(name)) {
          Services.prefs.clearUserPref(name);
        }
      } else {
        Services.prefs.setBoolPref(name, values[index]);
      }
    }
  },

  async _sendNoScript() {
    const ext = lazy.ExtensionParent.veilrynSendExtensionMessage;
    if (!ext) {
      return;
    }
    try {
      await ext(NOSCRIPT_ID, noscriptSettings(this._levelIndex()));
      this.noscriptApplied = true;
      logger.info(`NoScript configured for the ${LEVELS[this._levelIndex()]} level`);
    } catch (e) {
      this.noscriptApplied = false;
      logger.error("Could not configure NoScript", e);
    }
  },

  /** Changes the level now. The JavaScript engine switches finish after a restart. */
  setLevel(level) {
    if (!LEVELS.includes(level)) {
      throw new Error(`unknown security level: ${level}`);
    }
    Services.prefs.setStringPref(PREF_LEVEL, level);
    this._applyPrefs(LEVELS.indexOf(level));
    this._sendNoScript();
  },

  /** Exposed for tests. */
  _noscriptSettings: noscriptSettings,
};
