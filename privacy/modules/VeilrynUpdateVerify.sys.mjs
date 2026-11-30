/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Verification of Veilryn's signed update manifest (docs/updater-design.md, option B).
 *
 * The manifest is a JSON text signed with Ed25519; the signature is the raw 64 bytes, base64.
 * Two public keys are accepted (the key in use and an offline backup), so a key can be replaced
 * with one release. Nothing here fetches or installs anything: it only answers "is this
 * manifest / file genuine, current and for this platform?" and throws UpdateError if not.
 *
 * UPDATE_PUBLIC_KEYS stays empty until the real keys exist (they live on a hardware token, never
 * in this repository). While it is empty the browser cannot verify updates and does not install any.
 */

// Base64 of the raw 32-byte Ed25519 public keys: [active, backup].
export const UPDATE_PUBLIC_KEYS = [];

export class UpdateError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // "signature" | "format" | "expired" | "rollback" | "platform" | "hash"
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

async function signedBy(keyBase64, data, signature) {
  try {
    let key = await crypto.subtle.importKey("raw", fromBase64(keyBase64), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, signature, data);
  } catch (e) {
    return false; // a malformed key or signature simply does not verify
  }
}

/** "160.0.1-2" -> negative / 0 / positive like a comparator; later release numbers win. */
export function compareVersions(a, b) {
  let [fa, ra = "0"] = String(a).split("-");
  let [fb, rb = "0"] = String(b).split("-");
  return Services.vc.compare(fa, fb) || Number(ra) - Number(rb);
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/;

function checkShape(m) {
  let bad = why => {
    throw new UpdateError("format", `Update manifest ${why}.`);
  };
  if (!m || typeof m != "object") {
    bad("is not an object");
  }
  if (!/^\d+(\.\d+){1,3}-\d+$/.test(m.version)) {
    bad("has no valid version");
  }
  if (typeof m.platform != "string" || !Number.isInteger(m.issued) || !Number.isInteger(m.expires)) {
    bad("is missing platform or dates");
  }
  if (!Array.isArray(m.files) || !m.files.length || m.files.length > 8) {
    bad("has no files");
  }
  for (let f of m.files) {
    if (!SAFE_NAME.test(f.name) || !/^(https:\/\/|http:\/\/127\.0\.0\.1[:/])/.test(f.url) || !/^[0-9a-f]{64}$/.test(f.sha256) ||
        !Number.isInteger(f.size) || f.size <= 0 || f.size > 600 * 1024 * 1024) {
      bad("has an invalid file entry");
    }
  }
}

/**
 * @param {object} o
 * @param {string} o.manifestText exact bytes that were signed (as text)
 * @param {string} o.signature base64 raw Ed25519 signature
 * @param {string[]} o.keys accepted public keys (base64 raw)
 * @param {number} o.now seconds since the epoch
 * @param {string} o.current running version, "160.0.1-1"
 * @param {string} o.platform e.g. "win-x64"
 * @returns {Promise<object>} the parsed manifest
 */
export async function verifyManifest({ manifestText, signature, keys, now, current, platform }) {
  if (!keys.length) {
    throw new UpdateError("signature", "This build has no update signing keys, so it cannot verify updates.");
  }
  let data = new TextEncoder().encode(manifestText);
  let sig = fromBase64(signature);
  let ok = false;
  for (let key of keys) {
    ok = (await signedBy(key, data, sig)) || ok;
  }
  if (!ok) {
    throw new UpdateError("signature", "The update manifest's signature is not valid.");
  }
  let m;
  try {
    m = JSON.parse(manifestText);
  } catch (e) {
    throw new UpdateError("format", "Update manifest is not valid JSON.");
  }
  checkShape(m);
  if (m.expires < now) {
    throw new UpdateError("expired", "The update manifest has expired.");
  }
  if (m.issued > now + 24 * 3600) {
    throw new UpdateError("format", "The update manifest is dated in the future.");
  }
  if (m.platform !== platform) {
    throw new UpdateError("platform", "The update manifest is for another platform.");
  }
  if (compareVersions(m.version, current) <= 0) {
    throw new UpdateError("rollback", "The update manifest is not newer than this version.");
  }
  return m;
}

/** Checks downloaded bytes against the manifest entry (size and SHA-256). */
export async function verifyFile(bytes, entry) {
  if (bytes.byteLength !== entry.size) {
    throw new UpdateError("hash", "The downloaded update has the wrong size.");
  }
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== entry.sha256) {
    throw new UpdateError("hash", "The downloaded update does not match its signed checksum.");
  }
}
