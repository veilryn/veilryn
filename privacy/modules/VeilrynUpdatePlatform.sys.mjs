/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Everything operating-system specific about updating: which target this installation is, and how a verified
 * package is installed. VeilrynUpdateVerify.sys.mjs and the fetching code never look inside a package; only
 * the adapter for the running OS does, and only after the package passed the signed size and SHA-256 check.
 *
 * Adapters (docs/update-architecture.md sections 6 to 8):
 *  - win:   built. Starts the NSIS installer the user asked for.
 *  - mac:   not built. Design: notarized .dmg or .zip; check the Developer ID Team ID; replace the app bundle.
 *  - linux: not built. Design: AppImage replaced in place; deb/rpm are updated by the package manager.
 * A format an adapter does not list is never installed: the notice offers the release page instead.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { UpdateError } from "resource:///modules/VeilrynUpdateVerify.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
});

const OS_NAMES = { win: "win", macosx: "mac", linux: "linux" };
const ARCH_NAMES = { "x86-64": "x64", x86_64: "x64", aarch64: "arm64", arm64: "arm64" };

/** What this installation is: { os, arch, channel }. An empty os or arch means "unsupported here". */
/**
 * True for the portable build: build/release.ps1 puts a `veilryn-portable` file next to the program. A portable
 * copy keeps everything in its own folder, and installers can't update it (they install a separate copy).
 */
export function isPortable() {
  try {
    let marker = Services.dirsvc.get("XREExeF", Ci.nsIFile).parent;
    marker.append("veilryn-portable");
    return marker.exists();
  } catch (e) {
    return false;
  }
}

export function currentTarget() {
  let arch = ARCH_NAMES[Services.sysinfo.getProperty("arch")] || "";
  return { os: OS_NAMES[AppConstants.platform] || "", arch, channel: "release" };
}

const windows = {
  formats: ["nsis-setup"],
  /** Starts the installer. The user already clicked "Update now". Returns the path started. */
  install(path) {
    try {
      let process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
      process.init(new lazy.FileUtils.File(path));
      process.run(false, [], 0);
    } catch (e) {
      // Recovery: the verified installer stays on disk so it can be run by hand.
      throw new UpdateError("install", `The installer could not be started. It is saved at ${path}; you can run it yourself.`);
    }
  },
};

/** Adapters by operating system. Tests replace `launch`-level behaviour through `installers.win.install`. */
export const installers = {
  win: windows,
  mac: { formats: [], install() { throw new UpdateError("install", "Automatic updates are not available on macOS yet."); } },
  linux: { formats: [], install() { throw new UpdateError("install", "Automatic updates are not available on Linux yet."); } },
};
