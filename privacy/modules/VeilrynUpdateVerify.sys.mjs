/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Platform-independent verification of Veilryn's signed update metadata
 * (docs/update-architecture.md). The same file, with the same root keys, ships on Windows, macOS and Linux.
 * Nothing here knows how a package is installed; it only answers "is this metadata genuine, current, and for
 * THIS operating system, architecture and channel?" and throws UpdateError if not.
 *
 * Two layers, shaped like TUF's root and delegated targets roles:
 *
 *  1. ROOT keys (compiled in below, offline, used rarely) sign `delegations.json`: which signing keys may
 *     authorise releases for each operating system ("win", "mac", "linux"). Replacing or revoking a platform key
 *     is a new delegations file: no new browser build.
 *  2. A platform key signs that platform's release manifest (`latest-<os>-<arch>.json`). A key delegated for
 *     "linux" cannot authorise a Windows package: the manifest's `os` selects which delegated keys are valid.
 *
 * Signatures are raw Ed25519 (64 bytes, base64) over the exact bytes of the file. Public keys are the raw
 * 32 bytes, base64.
 */

// Base64 of the raw 32-byte Ed25519 ROOT public keys: [active, backup]. Empty until the real keys exist
// (they live offline, never in this repository); while empty the browser verifies and installs nothing.
export const UPDATE_ROOT_KEYS = [
  "GHPJ/wQAUH3bcw7821oXf7fdKin7Dph4ggbub96iwZ4=", // root, active
  "yRbv2xGi2r/XL+xzN3vuA1YqqXnmmuwN5vDvGocIwgg=", // root, backup (offline)
];

// Lowest delegations version this build accepts. Raised in a release after a platform key is revoked, so an
// old (still root-signed) delegations file that lists the revoked key cannot be replayed to a fresh install.
export const MIN_DELEGATIONS_VERSION = 1;

export const OSES = ["win", "mac", "linux"];
export const ARCHES = ["x64", "arm64"];
export const CHANNELS = ["release", "beta", "nightly"];

export class UpdateError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // "signature" | "format" | "expired" | "rollback" | "target" | "hash" | "delegation"
  }
}

function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text), c => c.charCodeAt(0));
  } catch (e) {
    throw new UpdateError("format", "Not valid base64.");
  }
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
}

function isKey(text) {
  try {
    return typeof text == "string" && fromBase64(text).length == 32 && btoa(String.fromCharCode(...fromBase64(text))) == text;
  } catch (e) {
    return false;
  }
}

async function signedBy(keyBase64, data, signature) {
  try {
    let key = await crypto.subtle.importKey("raw", fromBase64(keyBase64), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, signature, data);
  } catch (e) {
    return false; // a malformed key or signature simply does not verify
  }
}

async function anySigned(keys, text, signatureBase64) {
  let data = new TextEncoder().encode(text);
  let sig = fromBase64(signatureBase64);
  let ok = false;
  for (let key of keys) {
    ok = (await signedBy(key, data, sig)) || ok; // try all: no early exit that leaks which key matched
  }
  return ok;
}

/** "160.0.1-2" -> negative / 0 / positive like a comparator; later release numbers win. */
export function compareVersions(a, b) {
  let [fa, ra = "0"] = String(a).split("-");
  let [fb, rb = "0"] = String(b).split("-");
  return Services.vc.compare(fa, fb) || Number(ra) - Number(rb);
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/;
const URL_OK = /^(https:\/\/|http:\/\/127\.0\.0\.1[:/])/;

function bad(code, why) {
  throw new UpdateError(code, why);
}

function checkDates(m, now, what) {
  if (!Number.isInteger(m.issued) || !Number.isInteger(m.expires)) {
    bad("format", `${what} is missing its dates.`);
  }
  if (m.expires < now) {
    bad("expired", `The ${what} has expired.`);
  }
  if (m.issued > now + 24 * 3600) {
    bad("format", `The ${what} is dated in the future.`);
  }
}

/**
 * Checks the root-signed delegations file.
 * @param {object} o
 * @param {string} o.text exact signed text
 * @param {string} o.signature base64 raw signature
 * @param {string[]} o.rootKeys accepted root public keys
 * @param {number} o.now seconds since the epoch
 * @param {number} [o.minVersion] highest delegations version seen before (rollback protection)
 * @returns {Promise<{version:number, roles:object}>}
 */
export async function verifyDelegations({ text, signature, rootKeys, now, minVersion = 0 }) {
  if (!rootKeys.length) {
    bad("signature", "This build has no update root keys, so it cannot verify updates.");
  }
  if (!(await anySigned(rootKeys, text, signature))) {
    bad("signature", "The delegations file's signature is not valid.");
  }
  let d;
  try {
    d = JSON.parse(text);
  } catch (e) {
    bad("format", "The delegations file is not valid JSON.");
  }
  if (!d || d.type !== "veilryn-delegations" || !Number.isInteger(d.version) || d.version < 1 || !d.roles || typeof d.roles != "object") {
    bad("format", "The delegations file is malformed.");
  }
  checkDates(d, now, "delegations file");
  if (d.version < Math.max(minVersion, MIN_DELEGATIONS_VERSION)) {
    bad("rollback", "The delegations file is older than one already seen.");
  }
  for (let [os, role] of Object.entries(d.roles)) {
    if (!OSES.includes(os) || !Array.isArray(role.keys) || role.keys.length < 1 || role.keys.length > 3 ||
        !role.keys.every(isKey) || new Set(role.keys).size != role.keys.length) {
      bad("format", "The delegations file has an invalid role.");
    }
  }
  return d;
}

/**
 * True for a normalised https://github.com/veilryn/veilryn/... address and nothing else: parsed, so "..", "%2e",
 * credentials, ports, queries and fragments cannot make a different address look like this one.
 */
export function isVeilrynPage(page) {
  if (typeof page != "string" || page.length > 300) {
    return false;
  }
  let u;
  try {
    u = new URL(page);
  } catch (e) {
    return false;
  }
  return u.href === page && u.protocol === "https:" && u.host === "github.com" && !u.username && !u.password &&
    !u.search && !u.hash && u.pathname.startsWith("/veilryn/veilryn/") && !/%|\\/.test(u.pathname);
}

function checkManifestShape(m) {
  if (!m || m.type !== "veilryn-release") {
    bad("format", "Update manifest is not a Veilryn release manifest.");
  }
  if (!/^\d+(\.\d+){1,3}-\d+$/.test(m.version)) {
    bad("format", "Update manifest has no valid version.");
  }
  if (!OSES.includes(m.os) || !ARCHES.includes(m.arch) || !CHANNELS.includes(m.channel) || typeof m.format != "string" || !/^[a-z0-9-]{1,30}$/.test(m.format)) {
    bad("format", "Update manifest has an invalid os, arch, channel or format.");
  }
  // `page` is opened in a tab by the "Download" button: only a Veilryn page on GitHub, already normalised.
  if (m.page !== undefined && !isVeilrynPage(m.page)) {
    bad("format", "Update manifest has an invalid page address.");
  }
  if (!Array.isArray(m.files) || !m.files.length || m.files.length > 8) {
    bad("format", "Update manifest has no files.");
  }
  for (let f of m.files) {
    if (!SAFE_NAME.test(f.name) || !URL_OK.test(f.url) || !/^[0-9a-f]{64}$/.test(f.sha256) ||
        !Number.isInteger(f.size) || f.size <= 0 || f.size > 800 * 1024 * 1024) {
      bad("format", "Update manifest has an invalid file entry.");
    }
  }
}

/**
 * @param {object} o
 * @param {string} o.manifestText exact signed text
 * @param {string} o.signature base64 raw signature
 * @param {{roles:object}} o.delegations result of verifyDelegations
 * @param {number} o.now seconds since the epoch
 * @param {string} o.current running version, "160.0.1-1"
 * @param {{os:string, arch:string, channel:string}} o.target what this installation is
 * @returns {Promise<object>} the parsed manifest
 */
export async function verifyManifest({ manifestText, signature, delegations, now, current, target }) {
  // The manifest is parsed before it is trusted only to learn which operating system's keys to check it
  // against; nothing else from it is used until the signature verifies.
  let m;
  try {
    m = JSON.parse(manifestText);
  } catch (e) {
    bad("format", "Update manifest is not valid JSON.");
  }
  // Only real OS names: "__proto__" or "constructor" would otherwise find Object's own properties.
  let role = OSES.includes(m?.os) && Object.hasOwn(delegations.roles, m.os) ? delegations.roles[m.os] : null;
  if (!role) {
    bad("delegation", "No signing key is delegated for that operating system.");
  }
  if (!(await anySigned(role.keys, manifestText, signature))) {
    bad("signature", "The update manifest is not signed by a key delegated for its operating system.");
  }
  checkManifestShape(m);
  checkDates(m, now, "update manifest");
  if (m.os !== target.os || m.arch !== target.arch || m.channel !== target.channel) {
    bad("target", "The update manifest is for another operating system, architecture or channel.");
  }
  if (compareVersions(m.version, current) <= 0) {
    bad("rollback", "The update manifest is not newer than this version.");
  }
  return m;
}

/** Checks downloaded bytes against the manifest entry (size and SHA-256). */
export async function verifyFile(bytes, entry) {
  if (bytes.byteLength !== entry.size) {
    bad("hash", "The downloaded update has the wrong size.");
  }
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== entry.sha256) {
    bad("hash", "The downloaded update does not match its signed checksum.");
  }
}
