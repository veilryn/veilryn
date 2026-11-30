// Veilryn production release-signing tool (Node 20+, no dependencies). Run it on YOUR machine only.
// Full procedure: docs/update-signing.md. Trust design: docs/update-architecture.md.
//
// Two kinds of key (the same encrypted file format; the role is stored in the file):
//   root         offline, rarely used; signs delegations.json (which platform keys are allowed). Its PUBLIC half is
//                compiled into the browser (embed-keys). Two root keys: active + backup.
//   win|mac|linux  signs release manifests for that operating system only.
//
//   keygen   --role <root|win|mac|linux> --out <file>   new Ed25519 key, encrypted with a passphrase you type
//   pubkey   --key <file>                               public key (base64 raw) and fingerprint
//   delegations --out delegations.json --version <n> [--days 180] [--win <pub>[,<pub>]] [--mac ...] [--linux ...]
//   manifest --installer <file> --os <win|mac|linux> --arch <x64|arm64> --channel <release|beta|nightly>
//            --format <nsis-setup|...> --version <v> --url <https url> [--days 30] [--page <url>] [--out <file>]
//   sign     --file <delegations.json | latest-*.json> --key <file> [--delegations <delegations.json>]
//            writes <file>.sig. A manifest is signed only if the key is delegated for its OS in the given
//            (root-signed) delegations file; delegations are signed only with a root key that is built in.
//   verify   --file <json> --sig <file> [--delegations <json> --delegations-sig <file>] [--root <b64> ...] [--raw]
//   check-keys                                          list the root keys built into the browser
//   embed-keys --pub <b64> --pub <b64> [--replace]      write the root key list into VeilrynUpdateVerify.sys.mjs
//
// The private key never leaves its encrypted file except in this process's memory while signing, is never
// printed, and the passphrase is read from the terminal without echo (or, when stdin is not a terminal, from
// the first line of stdin: only for automated tests; never put a production passphrase in a script).
// A key file inside this repository is refused.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash, createCipheriv, createDecipheriv, randomBytes, scryptSync, webcrypto } from "node:crypto";
import { basename, dirname, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERIFY_SRC = resolve(REPO, "privacy/modules/VeilrynUpdateVerify.sys.mjs");
const FORMAT = "veilryn-update-key-v2";
const FORMAT_V1 = "veilryn-update-key-v1"; // earlier files: always a root key
const SCRYPT = { N: 1 << 17, r: 8, p: 1 };
const OSES = ["win", "mac", "linux"], ARCHES = ["x64", "arm64"], CHANNELS = ["release", "beta", "nightly"];
const ROLES = ["root", ...OSES];
const subtle = webcrypto.subtle;
const b64 = b => Buffer.from(b).toString("base64");
const die = m => { console.error("error: " + m); process.exit(1); };

function parseArgs(list) {
  const o = { _: [] };
  for (let i = 0; i < list.length; i++) {
    if (!list[i].startsWith("--")) { o._.push(list[i]); continue; }
    const k = list[i].slice(2);
    const v = list[i + 1] && !list[i + 1].startsWith("--") ? list[++i] : true;
    (o[k] ??= []).push(v);
  }
  return o;
}
const one = (o, k, req = true) => { const v = o[k]?.[0]; if (req && (v === undefined || v === true)) die(`--${k} is required`); return v; };

// --- passphrase (hidden) -------------------------------------------------------------------------
let stdinLines = null;
async function readStdinLines() {
  if (stdinLines) return stdinLines;
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return (stdinLines = data.split(/\r?\n/));
}
async function askHidden(prompt) {
  if (!process.stdin.isTTY) {
    process.stderr.write("note: stdin is not a terminal, so the passphrase is read from stdin (typed text would be visible). Use PowerShell or Windows Terminal, not Git Bash." + String.fromCharCode(10));
    return (await readStdinLines()).shift() ?? "";
  }
  process.stderr.write(prompt);
  return new Promise(res => {
    let text = "";
    process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding("utf8");
    const on = ch => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off("data", on); process.stderr.write("\n"); return res(text); }
        if (c === "\u0003") { process.stdin.setRawMode(false); process.exit(130); }
        if (c === "\u007f" || c === "\b") text = text.slice(0, -1); else text += c;
      }
    };
    process.stdin.on("data", on);
  });
}

// --- key files -----------------------------------------------------------------------------------
function refuseInsideRepo(path) {
  const rel = relative(REPO, resolve(path));
  if (!rel.startsWith("..") && !isAbsolute(rel)) die(`${path} is inside the Veilryn repository. Keep key files on an offline drive, outside it.`);
}
const fingerprint = pubB64 => createHash("sha256").update(Buffer.from(pubB64, "base64")).digest("hex").slice(0, 16);
const aad = (format, role, pub) => Buffer.from(format === FORMAT_V1 ? FORMAT_V1 + pub : `${format}|${role}|${pub}`);

function encrypt(pkcs8, pubB64, role, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, { ...SCRYPT, maxmem: 512 * 1024 * 1024 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(FORMAT, role, pubB64));
  const ct = Buffer.concat([cipher.update(pkcs8), cipher.final()]);
  key.fill(0);
  return { format: FORMAT, role, publicKey: pubB64, kdf: { name: "scrypt", ...SCRYPT, salt: b64(salt) }, cipher: "aes-256-gcm", iv: b64(iv), tag: b64(cipher.getAuthTag()), ciphertext: b64(ct) };
}
function readKeyHeader(file) {
  const k = JSON.parse(readFileSync(file, "utf8"));
  if (k.format !== FORMAT && k.format !== FORMAT_V1) die("not a Veilryn update key file");
  return { ...k, role: k.format === FORMAT_V1 ? "root" : k.role };
}
function decrypt(file, passphrase) {
  const k = readKeyHeader(file);
  const key = scryptSync(passphrase, Buffer.from(k.kdf.salt, "base64"), 32, { N: k.kdf.N, r: k.kdf.r, p: k.kdf.p, maxmem: 512 * 1024 * 1024 });
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(k.iv, "base64"));
  d.setAAD(aad(k.format, k.role, k.publicKey));
  d.setAuthTag(Buffer.from(k.tag, "base64"));
  try { return { pkcs8: Buffer.concat([d.update(Buffer.from(k.ciphertext, "base64")), d.final()]), pub: k.publicKey, role: k.role }; }
  catch { die("wrong passphrase, or the key file was modified"); }
  finally { key.fill(0); }
}

// --- the root key list built into the browser ----------------------------------------------------
const KEYS_RE = /export const UPDATE_ROOT_KEYS = \[([^\]]*)\];/;
function sourceKeys() {
  const m = readFileSync(VERIFY_SRC, "utf8").match(KEYS_RE);
  if (!m) die("cannot find UPDATE_ROOT_KEYS in " + VERIFY_SRC);
  return [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
}
function checkPub(p) {
  const raw = Buffer.from(p, "base64");
  if (raw.length !== 32 || b64(raw) !== p) die(`"${p}" is not a base64 raw 32-byte Ed25519 public key`);
}
async function sigOk(pub, data, sig) {
  try { return await subtle.verify("Ed25519", await subtle.importKey("raw", Buffer.from(pub, "base64"), "Ed25519", false, ["verify"]), sig, data); }
  catch { return false; }
}
const anyOk = async (keys, data, sig) => { let ok = []; for (const k of keys) if (await sigOk(k, data, sig)) ok.push(fingerprint(k)); return ok; };
const readSig = f => Buffer.from(readFileSync(f, "utf8").trim(), "base64");
const now = () => Math.floor(Date.now() / 1000);

function parseDelegations(data) {
  const d = JSON.parse(data.toString("utf8"));
  if (d.type !== "veilryn-delegations") die("that is not a delegations file");
  return d;
}
async function checkDelegationsFile(file, sigFile, rootKeys) {
  const data = readFileSync(file);
  const hits = await anyOk(rootKeys, data, readSig(sigFile));
  if (!hits.length) die(`${file} is not signed by a root key`);
  const d = parseDelegations(data);
  if (d.expires < now()) die("the delegations file has expired");
  return d;
}

// Same rule as isVeilrynPage in VeilrynUpdateVerify.sys.mjs.
function isVeilrynPage(page) {
  let u;
  try { u = new URL(page); } catch { return false; }
  return u.href === page && u.protocol === "https:" && u.host === "github.com" && !u.username && !u.password &&
    !u.search && !u.hash && u.pathname.startsWith("/veilryn/veilryn/") && !/%|\\/.test(u.pathname);
}

const [cmd, ...rest] = process.argv.slice(2);
const a = parseArgs(rest);

if (cmd === "keygen") {
  const out = one(a, "out"), role = one(a, "role");
  if (!ROLES.includes(role)) die(`--role must be one of ${ROLES.join(", ")}`);
  refuseInsideRepo(out);
  if (existsSync(out)) die(`${out} already exists; refusing to overwrite a key file`);
  const p1 = await askHidden("New passphrase (12+ characters): ");
  if (p1.length < 12) die("passphrase too short");
  if (p1 !== await askHidden("Repeat passphrase: ")) die("passphrases differ");
  const pair = await subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const pub = b64(await subtle.exportKey("raw", pair.publicKey));
  const pkcs8 = Buffer.from(await subtle.exportKey("pkcs8", pair.privateKey));
  writeFileSync(out, JSON.stringify(encrypt(pkcs8, pub, role, p1), null, 2), { flag: "wx" });
  pkcs8.fill(0);
  console.log(`Key (${role}) written to ${out} (encrypted).\npublic key  : ${pub}\nfingerprint : ${fingerprint(pub)}\nWrite the fingerprint down; make an offline copy of the key file now.`);
} else if (cmd === "pubkey") {
  const k = readKeyHeader(one(a, "key"));
  console.log(`role        : ${k.role}\npublic key  : ${k.publicKey}\nfingerprint : ${fingerprint(k.publicKey)}`);
} else if (cmd === "delegations") {
  const out = one(a, "out"), version = Number(one(a, "version")), days = Number(one(a, "days", false) ?? 180);
  if (!Number.isInteger(version) || version < 1) die("--version must be a whole number, 1 or more (it must go up every time)");
  if (!(days >= 1 && days <= 400)) die("--days must be 1 to 400");
  const roles = {};
  for (const os of OSES) {
    const v = one(a, os, false);
    if (!v) continue;
    const keys = String(v).split(",");
    keys.forEach(checkPub);
    if (new Set(keys).size !== keys.length || keys.length > 3) die(`--${os}: 1 to 3 different keys`);
    roles[os] = { keys };
  }
  if (!Object.keys(roles).length) die("give at least one of --win --mac --linux");
  writeFileSync(out, JSON.stringify({ type: "veilryn-delegations", version, issued: now(), expires: now() + days * 86400, roles }, null, 2));
  console.log(`wrote ${out} (version ${version}, roles: ${Object.keys(roles).join(", ")}, expires in ${days} days). Now sign it with a ROOT key.`);
} else if (cmd === "manifest") {
  const installer = one(a, "installer"), version = one(a, "version"), url = one(a, "url");
  const os = one(a, "os"), arch = one(a, "arch"), channel = one(a, "channel"), format = one(a, "format");
  const days = Number(one(a, "days", false) ?? 30), page = one(a, "page", false);
  if (!OSES.includes(os) || !ARCHES.includes(arch) || !CHANNELS.includes(channel)) die(`--os ${OSES}, --arch ${ARCHES}, --channel ${CHANNELS}`);
  if (!/^[a-z0-9-]{1,30}$/.test(format)) die("--format must be lowercase letters, digits and dashes");
  if (!/^\d+(\.\d+){1,3}-\d+$/.test(version)) die("version must look like 160.0.1-2");
  if (!/^https:\/\/github\.com\/veilryn\/veilryn\/releases\/download\//.test(url)) die("url must be a GitHub release asset of veilryn/veilryn");
  if (page && !isVeilrynPage(page)) die("--page must be a normalised https://github.com/veilryn/veilryn/... address (no .., query or fragment)");
  if (!(days >= 1 && days <= 60)) die("--days must be 1 to 60 (a short life limits replay of an old manifest)");
  const bytes = readFileSync(installer);
  const m = { type: "veilryn-release", version, os, arch, channel, format, issued: now(), expires: now() + days * 86400, ...(page ? { page } : {}),
    files: [{ name: basename(installer), url, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length }] };
  const out = one(a, "out", false) ?? `latest-${os}-${arch}.json`;
  writeFileSync(out, JSON.stringify(m, null, 2));
  console.log(`wrote ${out} (${os}-${arch}, ${channel}, version ${version}, expires in ${days} days)`);
} else if (cmd === "sign") {
  const file = one(a, "file"), keyFile = one(a, "key"); refuseInsideRepo(keyFile);
  const data = readFileSync(file);
  const doc = JSON.parse(data.toString("utf8"));
  const header = readKeyHeader(keyFile);
  const roots = sourceKeys();
  if (doc.type === "veilryn-delegations") {
    if (header.role !== "root") die(`delegations must be signed with a root key; this key is "${header.role}"`);
    if (roots.length && !roots.includes(header.publicKey)) die(`this root key (${fingerprint(header.publicKey)}) is not in the browser's root key list`);
  } else if (doc.type === "veilryn-release") {
    if (header.role !== doc.os) die(`this is a "${header.role}" key; the manifest is for "${doc.os}"`);
    const dFile = one(a, "delegations");
    const d = roots.length ? await checkDelegationsFile(dFile, dFile + ".sig", roots) : parseDelegations(readFileSync(dFile));
    if (!d.roles[doc.os]?.keys.includes(header.publicKey)) die(`key ${fingerprint(header.publicKey)} is not delegated for ${doc.os} in ${dFile}; browsers would reject the signature`);
  } else die("that is neither a delegations file nor a release manifest");
  if (!roots.length) console.error("warning: the browser has no root keys built in yet; nothing will verify this until you run embed-keys and rebuild");
  const { pkcs8, pub } = decrypt(keyFile, await askHidden(`Passphrase for ${basename(keyFile)}: `));
  const key = await subtle.importKey("pkcs8", pkcs8, "Ed25519", false, ["sign"]);
  const sig = Buffer.from(await subtle.sign("Ed25519", key, data));
  pkcs8.fill(0);
  if (!(await sigOk(pub, data, sig))) die("self-check of the new signature failed; nothing written");
  writeFileSync(file + ".sig", b64(sig));
  console.log(`wrote ${file}.sig (${header.role} key ${fingerprint(pub)}, ${doc.type === "veilryn-release" ? "version " + doc.version : "delegations version " + doc.version})`);
} else if (cmd === "verify") {
  const file = one(a, "file"), data = readFileSync(file), sig = readSig(one(a, "sig"));
  const roots = a.root?.length ? a.root : sourceKeys();
  if (!roots.length) die("no root keys to verify against (pass --root, or embed keys first)");
  roots.forEach(checkPub);
  if (a.raw) {
    const hits = await anyOk(roots, data, sig);
    if (!hits.length) die("signature does NOT verify against any given key");
    console.log(`signature OK (key ${hits.join(", ")}); raw mode, nothing else checked`); process.exit(0);
  }
  const doc = JSON.parse(data.toString("utf8"));
  if (doc.type === "veilryn-delegations") {
    const hits = await anyOk(roots, data, sig);
    if (!hits.length) die("delegations signature does NOT verify against any root key");
    console.log(`delegations OK (root key ${hits.join(", ")}); version ${doc.version}; roles ${Object.keys(doc.roles).join(", ")}; ${doc.expires < now() ? "EXPIRED" : "expires in " + Math.round((doc.expires - now()) / 86400) + " days"}`);
    if (doc.expires < now()) process.exit(1);
  } else if (doc.type === "veilryn-release") {
    const d = await checkDelegationsFile(one(a, "delegations"), one(a, "delegations-sig"), roots);
    const keys = d.roles[doc.os]?.keys ?? [];
    const hits = await anyOk(keys, data, sig);
    if (!hits.length) die(`manifest is NOT signed by a key delegated for ${doc.os}`);
    console.log(`manifest OK (${doc.os} key ${hits.join(", ")}, delegations v${d.version}); ${doc.os}-${doc.arch} ${doc.channel} ${doc.version}; ${doc.expires < now() ? "EXPIRED" : "expires in " + Math.round((doc.expires - now()) / 86400) + " days"}`);
    if (doc.expires < now()) process.exit(1);
  } else die("unknown document type");
} else if (cmd === "check-keys") {
  const keys = sourceKeys();
  keys.forEach(checkPub);
  console.log(keys.length ? keys.map((k, i) => `${i === 0 ? "root-active" : "root-backup"}  ${fingerprint(k)}  ${k}`).join("\n") : "no root keys are built in yet (the browser installs no signed updates)");
  if (keys.length && keys.length !== 2) console.log("note: the design uses exactly two root keys (active and backup)");
} else if (cmd === "embed-keys") {
  const keys = a.pub ?? [];
  if (keys.length !== 2 || new Set(keys).size !== 2) die("give exactly two different keys: --pub <root active> --pub <root backup>");
  keys.forEach(checkPub);
  const current = sourceKeys();
  if (current.length && !a.replace) die("the source already has root keys; refusing to overwrite them. Rotation: docs/update-signing.md section 8 (use --replace only for that).");
  if (current.length) console.log("replacing:\n  " + current.map(fingerprint).join("\n  ") + "\nwith:\n  " + keys.map(fingerprint).join("\n  "));
  const src = readFileSync(VERIFY_SRC, "utf8").replace(KEYS_RE,
    `export const UPDATE_ROOT_KEYS = [\n  "${keys[0]}", // root, active\n  "${keys[1]}", // root, backup (offline)\n];`);
  writeFileSync(VERIFY_SRC, src);
  console.log("root key list written; rebuild the browser on every platform from this same source, then release signed as in docs/update-signing.md.");
} else {
  console.error("commands: keygen | pubkey | delegations | manifest | sign | verify | check-keys | embed-keys   (see the header of this file)");
  process.exit(1);
}
