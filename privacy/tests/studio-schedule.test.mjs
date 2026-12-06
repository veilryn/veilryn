// Tests for the theme schedule and the wallpaper accent (stage 15). Run: node --test privacy/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSchedule, isNight, wanted, DEFAULT_SCHEDULE } from "../modules/VeilrynStudioSchedule.sys.mjs";
import { accentFromPixels, contrastRatio } from "../modules/VeilrynStudio.sys.mjs";

const at = (h, m = 0) => new Date(2026, 0, 1, h, m);

test("a bad or hostile saved schedule falls back field by field", () => {
  assert.deepEqual(parseSchedule("not json"), DEFAULT_SCHEDULE);
  assert.deepEqual(parseSchedule(JSON.stringify([1])), DEFAULT_SCHEDULE);
  assert.deepEqual(parseSchedule("x".repeat(5000)), DEFAULT_SCHEDULE);
  const s = parseSchedule(JSON.stringify({ mode: "evil", light: "../x", dark: "preset-oled", from: "25:99", to: "06:30" }));
  assert.equal(s.mode, "off");
  assert.equal(s.light, "");
  assert.equal(s.dark, "preset-oled");
  assert.equal(s.from, "19:00");
  assert.equal(s.to, "06:30");
});

test("night runs across midnight, and equal times never count as night", () => {
  assert.equal(isNight(at(23), "19:00", "07:00"), true);
  assert.equal(isNight(at(3), "19:00", "07:00"), true);
  assert.equal(isNight(at(7), "19:00", "07:00"), false);
  assert.equal(isNight(at(12), "19:00", "07:00"), false);
  assert.equal(isNight(at(13), "12:00", "14:00"), true);
  assert.equal(isNight(at(14), "12:00", "14:00"), false);
  assert.equal(isNight(at(5), "08:00", "08:00"), false);
});

test("the wanted profile follows the mode", () => {
  const s = { mode: "time", light: "preset-daily", dark: "preset-oled", from: "19:00", to: "07:00" };
  assert.equal(wanted(s, { systemDark: false, now: at(22) }), "preset-oled");
  assert.equal(wanted(s, { systemDark: true, now: at(12) }), "preset-daily");
  assert.equal(wanted({ ...s, mode: "system" }, { systemDark: true, now: at(12) }), "preset-oled");
  assert.equal(wanted({ ...s, mode: "system" }, { systemDark: false, now: at(22) }), "preset-daily");
  assert.equal(wanted({ ...s, mode: "off" }, { systemDark: true, now: at(22) }), "");
});

const fill = (rgb, count, alpha = 255) => Array.from({ length: count }, () => [...rgb, alpha]).flat();

test("the accent is the most colourful hue and reads on the background", () => {
  const pixels = Uint8ClampedArray.from([...fill([20, 20, 20], 200), ...fill([200, 30, 40], 60), ...fill([30, 60, 200], 20)]);
  const result = accentFromPixels(pixels, "#0A0A0B");
  assert.match(result.accent, /^#[0-9A-F]{6}$/);
  const [r, , b] = [1, 3, 5].map(i => parseInt(result.accent.slice(i, i + 2), 16));
  assert.ok(r > b, "red family wins");
  assert.ok(contrastRatio(result.accent, "#0A0A0B") >= 4.5);
  assert.ok(contrastRatio(accentFromPixels(pixels, "#FFFFFF").accent, "#FFFFFF") >= 4.5);
});

test("the system setting being unreadable changes nothing", () => {
  const s = { mode: "system", light: "preset-daily", dark: "preset-oled", from: "19:00", to: "07:00" };
  assert.equal(wanted(s, { systemDark: null, now: at(22) }), "");
});

test("an accent that cannot reach 4.5:1 is not suggested", () => {
  const pixels = Uint8ClampedArray.from(fill([200, 30, 40], 60));
  assert.equal(accentFromPixels(pixels, "#777777"), null);
});

test("a grey or see-through picture suggests nothing", () => {
  assert.equal(accentFromPixels(Uint8ClampedArray.from(fill([90, 90, 90], 100)), "#0A0A0B"), null);
  assert.equal(accentFromPixels(Uint8ClampedArray.from(fill([255, 0, 0], 100, 0)), "#0A0A0B"), null);
  assert.equal(accentFromPixels(new Uint8ClampedArray(0), "#0A0A0B"), null);
});
