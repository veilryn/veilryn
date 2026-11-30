// Veilryn update manifest tool (Node 20+). See docs/updater-design.md.
//
//   node build/update-sign.mjs keygen <name>            THROWAWAY test keys only: writes <name>.pub (base64 raw)
//                                                          and <name>.key (PKCS8 base64). Real keys live on a
//                                                          hardware token and are never generated here.
//   node build/update-sign.mjs sign <manifest.json> <key-file>
//                                                          writes <manifest.json>.sig (base64, raw 64 bytes, over the
//                                                          exact bytes of the file). Production signing can use any
//                                                          tool that produces a raw Ed25519 signature (token, minisign
//                                                          with the prehash off, ...): the browser only checks the bytes.
//   node build/update-sign.mjs manifest <installer> <version> <platform> <url> <days> > latest.json
import { readFileSync, writeFileSync } from "node:fs";
import { createHash, webcrypto } from "node:crypto";
import { basename } from "node:path";

const [cmd, ...args] = process.argv.slice(2);
const b64 = bytes => Buffer.from(bytes).toString("base64");

if (cmd === "keygen") {
  const pair = await webcrypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  writeFileSync(`${args[0]}.pub`, b64(await webcrypto.subtle.exportKey("raw", pair.publicKey)));
  writeFileSync(`${args[0]}.key`, b64(await webcrypto.subtle.exportKey("pkcs8", pair.privateKey)));
  console.log(`wrote ${args[0]}.pub and ${args[0]}.key (test keys)`);
} else if (cmd === "sign") {
  const [file, keyFile] = args;
  const key = await webcrypto.subtle.importKey("pkcs8", Buffer.from(readFileSync(keyFile, "utf8"), "base64"), "Ed25519", false, ["sign"]);
  const sig = await webcrypto.subtle.sign("Ed25519", key, readFileSync(file));
  writeFileSync(`${file}.sig`, b64(sig));
  console.log(`wrote ${file}.sig`);
} else if (cmd === "manifest") {
  const [installer, version, platform, url, days] = args;
  const bytes = readFileSync(installer);
  const now = Math.floor(Date.now() / 1000);
  console.log(JSON.stringify({
    version, platform, issued: now, expires: now + Number(days) * 86400,
    files: [{ name: basename(installer), url, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length }],
  }, null, 2));
} else {
  console.error("usage: keygen <name> | sign <manifest> <keyfile> | manifest <installer> <version> <platform> <url> <days>");
  process.exit(1);
}
