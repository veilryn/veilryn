// Tests for wallpapers (privacy/modules/VeilrynStudioBackgrounds.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBackgrounds, cleanSettings, buildWallpaperSheet, sniffImage, BUILTINS, SURFACES, DEFAULT_OVERLAY, buildWallpaperParts, imageSize, MAX_PIXELS } from "../modules/VeilrynStudioBackgrounds.sys.mjs";

const URI = "data:image/webp;base64,UklGRg==";
const config = (settings, same = false) => parseBackgrounds(JSON.stringify(same ? { same, all: settings } : settings));

test("a source is none, a known built-in or an upload id, never a path or an address", () => {
  for (const ok of ["builtin:grid", "upload:wp-abc-1"]) {
    assert.equal(cleanSettings({ source: ok }).source, ok);
  }
  for (const bad of ["builtin:nope", "builtin:__proto__", "builtin:constructor", "upload:../x", "upload:A", "upload:a/b", "https://x.test/a.png", "file:///c:/a", "upload:a:b", "upload:", 7, null]) {
    assert.equal(cleanSettings({ source: bad }).source, "none", String(bad));
  }
});

test("numbers outside their range, unknown choices and hostile colours fall back to defaults", () => {
  const clean = cleanSettings({ blur: 400, opacity: -1, brightness: "100", contrast: NaN, saturate: 50.6, fit: "stretch", position: "center; } body{", motion: "spin", overlay: "#000; } * { color: red" });
  assert.deepEqual(
    [clean.blur, clean.opacity, clean.brightness, clean.contrast, clean.saturate, clean.fit, clean.position, clean.motion, clean.overlay],
    [0, 100, 100, 100, 51, "cover", "center", "none", DEFAULT_OVERLAY]
  );
  assert.deepEqual(parseBackgrounds("nope"), parseBackgrounds("{}"));
  assert.deepEqual(parseBackgrounds("x".repeat(20000)), parseBackgrounds("{}"));
});

test("no image, no sheet", () => {
  assert.equal(buildWallpaperSheet(parseBackgrounds("{}")), "");
  assert.equal(buildWallpaperSheet(config({ pages: { source: "upload:wp-missing" } })), "");
});

test("only checked data reaches the sheet", () => {
  const c = config({ pages: { source: "upload:wp-1" } });
  for (const bad of ["https://x.test/a.webp", "data:image/svg+xml;base64,AAAA", 'data:image/webp;base64,AA") ; } * { x: url("https://x.test', "data:text/css,a"]) {
    assert.equal(buildWallpaperSheet(c, new Map([["wp-1", bad]])), "", bad);
  }
  assert.match(buildWallpaperSheet(c, new Map([["wp-1", URI]])), /--veil-wallpaper-1: url\("data:image\/webp;base64,UklGRg=="\)/);
});

test("the same image everywhere appears once, scoped to Veilryn's own documents", () => {
  const css = buildWallpaperSheet(config({ source: "upload:wp-1" }, true), new Map([["wp-1", URI]]));
  assert.equal(css.split(URI).length, 2, "one copy");
  for (const line of css.trim().split("\n")) {
    assert.match(line, /^@-moz-document (url(-prefix)?\("(about:[a-z]+|chrome:\/\/browser\/content\/browser\.xhtml)"\)(, )?)+ \{ /);
    assert.equal((line.match(/\{/g) || []).length, (line.match(/\}/g) || []).length);
  }
});

test("filters and motion are for pages only, and motion stops under reduced motion", () => {
  const css = buildWallpaperSheet(config({ source: "builtin:grid", blur: 8, brightness: 80, motion: "drift" }, true));
  const sidebar = css.split("\n").find(line => line.startsWith('@-moz-document url("chrome:') && line.includes("sidebar-main"));
  assert.ok(sidebar);
  assert.doesNotMatch(sidebar, /filter|animation/);
  assert.match(css, /filter: blur\(8px\) brightness\(80%\)/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ :root::before \{ animation: none !important/);
});

test("each surface can differ", () => {
  const css = buildWallpaperSheet(config({ newtab: { source: "builtin:aurora" }, sidebar: { source: "builtin:ember" } }));
  assert.match(css, /--veil-wallpaper-1: radial-gradient\(60% 50%/);
  assert.match(css, /--veil-wallpaper-2:/);
  assert.doesNotMatch(css, /about:preferences/);
});

test("built-ins are plain gradients", () => {
  assert.ok(Object.keys(BUILTINS).length >= 8);
  for (const [id, value] of Object.entries(BUILTINS)) {
    assert.doesNotMatch(value, /url\(|;|\{|\}/, id);
    assert.match(value, /gradient\(/, id);
  }
  assert.deepEqual(SURFACES, ["newtab", "pages", "sidebar"]);
});

test("image data sits in its own part, so a filter change leaves it untouched", () => {
  const images = new Map([["wp-1", URI]]);
  const [data, rules] = buildWallpaperParts(config({ source: "upload:wp-1", blur: 1 }, true), images);
  const [data2, rules2] = buildWallpaperParts(config({ source: "upload:wp-1", blur: 20 }, true), images);
  assert.equal(data, data2);
  assert.notEqual(rules, rules2);
  assert.ok(data.includes(URI) && !rules.includes(URI));
  assert.deepEqual(buildWallpaperParts(parseBackgrounds("{}")), ["", ""]);
});

test("the declared size is read from the header, before any decoding", () => {
  const make = (...parts) => {
    const out = new Uint8Array(64);
    for (const [at, value] of parts) {
      out.set(typeof value == "string" ? Uint8Array.from(value, c => c.charCodeAt(0)) : value, at);
    }
    return out;
  };
  const png = (w, h) => make([0, [0x89]], [1, "PNG"], [12, "IHDR"], [16, [0, w >> 16, (w >> 8) & 255, w & 255]], [20, [0, h >> 16, (h >> 8) & 255, h & 255]]);
  assert.deepEqual(imageSize(png(800, 600)), { width: 800, height: 600 });
  const huge = imageSize(png(60000, 60000));
  assert.ok(huge.width * huge.height > MAX_PIXELS, "a tiny file declaring a huge picture is caught");
  assert.deepEqual(imageSize(make([0, "GIF89a"], [6, [0x20, 0x03, 0x58, 0x02]])), { width: 800, height: 600 });
  // JPEG: an APP0 segment, then the start-of-frame.
  assert.deepEqual(imageSize(make([0, [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0]], [8, [0xff, 0xc0, 0x00, 0x11, 8, 0x02, 0x58, 0x03, 0x20]])), { width: 800, height: 600 });
  assert.deepEqual(imageSize(make([0, "RIFF"], [8, "WEBP"], [12, "VP8X"], [24, [0x1f, 0x03, 0, 0x57, 0x02, 0]])), { width: 800, height: 600 });
  assert.deepEqual(imageSize(make([0, "RIFF"], [8, "WEBP"], [12, "VP8 "], [26, [0x20, 0x03, 0x58, 0x02]])), { width: 800, height: 600 });
  for (const bad of [make([0, [0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff]]), make([0, "RIFF"], [8, "WEBP"], [12, "XXXX"]), png(0, 5), make([0, "<svg"])]) {
    assert.equal(imageSize(bad), null);
  }
});

test("images are recognised by their bytes, and SVG is not one", () => {
  const bytes = text => Uint8Array.from(text, c => c.charCodeAt(0));
  assert.equal(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0])), "png");
  assert.equal(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), "jpeg");
  assert.equal(sniffImage(bytes("GIF89a000000")), "gif");
  assert.equal(sniffImage(bytes("RIFF0000WEBPVP8 ")), "webp");
  for (const bad of ["<svg xmlns='x'><script/></svg>", "<?xml version='1.0'?>", "RIFF0000WAVEfmt ", "MZ0000000000", "short"]) {
    assert.equal(sniffImage(bytes(bad)), null, bad);
  }
});
