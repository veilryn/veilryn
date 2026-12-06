// Tests for sidebar websites and button order (privacy/modules/VeilrynStudioSidebar.sys.mjs). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkUrl, cleanTitle, parsePanels, parseLayout, arrange, moved, letterIcon, MAX_PANELS, refuseCapture, PANEL_CONTEXT, WIDGETS, parseWidgets } from "../modules/VeilrynStudioSidebar.sys.mjs";

test("only https addresses without credentials", () => {
  assert.equal(checkUrl("example.com"), "https://example.com/");
  assert.equal(checkUrl(" https://example.com/a?b=1 "), "https://example.com/a?b=1");
  for (const bad of ["http://example.com", "javascript:alert(1)", "JavaScript://example.com/%0aalert(1)", "file:///c:/x", "chrome://browser/content/browser.xhtml", "about:config", "data:text/html,x", "https://user@example.com", "https://a:b@example.com", "https://", "", "moz-extension://x/y", "x".repeat(2001), 5, null]) {
    assert.equal(checkUrl(bad), null, String(bad).slice(0, 40));
  }
});

test("the stored websites are untrusted", () => {
  const good = { id: "wp-abc", url: "https://example.com/", title: "Ex" };
  const list = [good, { ...good }, { id: "wp-b", url: "javascript:alert(1)" }, { id: "../x", url: "https://example.org" }, { id: "wp-c", url: "example.org" }, null, { id: "wp-d", url: "https://www.example.net/" }];
  assert.deepEqual(parsePanels(JSON.stringify(list)), [good, { id: "wp-d", url: "https://www.example.net/", title: "example.net" }]);
  assert.equal(parsePanels(JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ ...good, id: `wp-${i}` })))).length, MAX_PANELS);
  for (const bad of ["nope", "{}", "null", " ".repeat(70000)]) assert.deepEqual(parsePanels(bad), []);
  assert.equal(cleanTitle("a\u202e\u0007b", "https://x.test/"), "ab");
  assert.equal([...cleanTitle("\u{1F600}".repeat(60), "https://x.test/")].length, 40);
  assert.doesNotMatch(decodeURIComponent(letterIcon("<script>")), /<script/);
});

test("camera and microphone requests from the panels' container are refused, others pass", () => {
  const calls = [];
  const proto = { receiveMessage: m => calls.push(["passed", m.name]), denyRequest: data => calls.push(["denied", data]) };
  refuseCapture(proto);
  const actor = userContextId => Object.assign(Object.create(proto), { browsingContext: { originAttributes: { userContextId } } });
  actor(PANEL_CONTEXT).receiveMessage({ name: "webrtc:Request", data: 1 });
  actor(0).receiveMessage({ name: "webrtc:Request", data: 2 });
  actor(PANEL_CONTEXT).receiveMessage({ name: "webrtc:UpdateIndicators" });
  assert.deepEqual(calls, [["denied", 1], ["passed", "webrtc:Request"], ["passed", "webrtc:UpdateIndicators"]]);
  assert.throws(() => refuseCapture({}));
});

test("button order: saved order first, new buttons last, a bottom group", () => {
  const layout = parseLayout('{"order":["c","a","gone"],"bottom":["a",5,"<x>"]}');
  assert.deepEqual(layout, { order: ["c", "a", "gone"], bottom: ["a"] });
  assert.deepEqual(arrange(["a", "b", "c", "d"], layout), { top: ["c", "b", "d"], bottom: ["a"] });
  assert.deepEqual(parseLayout("x"), { order: [], bottom: [] });
});

test("moving a button within and between groups", () => {
  const present = ["a", "b", "c"];
  const start = parseLayout("{}");
  const up = moved(present, start, "c", "a", false);
  assert.deepEqual(arrange(present, up), { top: ["c", "a", "b"], bottom: [] });
  const down = moved(present, up, "c", null, false);
  assert.deepEqual(arrange(present, down).top, ["a", "b", "c"]);
  const pinned = moved(present, start, "a", null, true);
  assert.deepEqual(arrange(present, pinned), { top: ["b", "c"], bottom: ["a"] });
  assert.deepEqual(arrange(present, moved(present, pinned, "c", "a", true)).bottom, ["c", "a"]);
  assert.deepEqual(arrange(present, moved(present, start, "zz", "a", true)), arrange(present, start));
  // A button that is not there for now keeps its pin.
  assert.deepEqual(moved(["a", "b"], { order: ["x", "a"], bottom: ["x"] }, "b", "a", false), { order: ["b", "a", "x"], bottom: ["x"] });
});

test("widgets: only known ones, each once, and every name and string is there", async () => {
  assert.deepEqual(parseWidgets('["sounds","evil","sounds","__proto__",5,"shield"]'), ["sounds", "shield"]);
  assert.deepEqual(parseWidgets("{}"), []);
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const source = read("studio/widget.mjs");
  for (const id of Object.keys(WIDGETS)) assert.match(source, new RegExp(`\\n  (async )?${id}\\(body\\)`), id);
  const ftl = read("branding/firefox/locales/en-US/veilryn-studio.ftl");
  // Whole ids; those built from a template are listed after.
  for (const [name] of source.matchAll(/veilryn-widget-[a-z-]+[a-z](?![a-z$-])/g)) assert.ok(ftl.includes(`\n${name} = `), name);
  for (const { l10nId } of Object.values(WIDGETS)) assert.ok(ftl.includes(`\n${l10nId} = `), l10nId);
  for (const name of ["add-button", "security-balanced", "security-strict", "security-maximum", "sounds-interface", "sounds-typing"]) assert.ok(ftl.includes(`\nveilryn-widget-${name} = `), name);
});

test("the Studio button starts at the bottom, and stays where the user puts it", () => {
  const present = ["viewBookmarksSidebar", "veil-add", "veil-w-studio"];
  assert.deepEqual(arrange(present, parseLayout("{}")), { top: ["viewBookmarksSidebar", "veil-add"], bottom: ["veil-w-studio"] });
  const up = moved(present, parseLayout("{}"), "veil-w-studio", "veil-add", false);
  assert.deepEqual(arrange(present, up), { top: ["viewBookmarksSidebar", "veil-w-studio", "veil-add"], bottom: [] });
});

test("a button without a saved place joins its group: tools, websites, widgets", () => {
  const present = ["viewBookmarksSidebar", "veil-w-sounds", "veil-wp-a", "veil-add"];
  assert.deepEqual(arrange(present, parseLayout("{}")).top, ["viewBookmarksSidebar", "veil-wp-a", "veil-add", "veil-w-sounds"]);
  assert.deepEqual(arrange(["veil-add", "veil-wp-a"], parseLayout("{}")).top, ["veil-wp-a", "veil-add"]);
  const saved = parseLayout('{"order":["veil-w-sounds","viewBookmarksSidebar","veil-wp-a","veil-add"]}');
  assert.deepEqual(arrange([...present, "veil-wp-b", "veil-w-shield"], saved).top, ["veil-w-sounds", "veil-w-shield", "viewBookmarksSidebar", "veil-wp-a", "veil-wp-b", "veil-add"]);
});
