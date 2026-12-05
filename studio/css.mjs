/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: the custom CSS editor. The rules are enforced by VeilrynStudioCSS.sys.mjs; this page only
// shows them. Privileged page: createElement and textContent only.

import { SLOTS } from "resource:///modules/VeilrynStudio.sys.mjs";
import { effective } from "chrome://browser/content/veilryn-studio/colors.mjs";

// importESModule, not a static import: that gives the browser's one instance, which holds what is applied to
// each window. A static import here would make a second copy for this page.
const { VeilrynStudioCSS, CSS_ENABLED_PREF, MAX_CSS, MAX_PROFILES, validateCss } = ChromeUtils.importESModule(
  "resource:///modules/VeilrynStudioCSS.sys.mjs"
);
const CODEMIRROR = "resource://devtools/client/shared/sourceeditor/codemirror6/codemirror6.bundle.mjs";

const PREVIEW_DELAY_MS = 300;
const $ = selector => document.querySelector(selector);

let current = null; // id of the stylesheet in the editor
let savedText = ""; // its text on disk
let previewing = false;
let timer = 0;
let view = null; // CodeMirror, when it loaded; otherwise the textarea is the editor

const getText = () => (view ? view.state.doc.toString() : $("#css-text").value);
function setText(text) {
  if (view) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  } else {
    $("#css-text").value = text;
  }
}
const dirty = () => getText() != savedText;

function say(id, args) {
  document.l10n.setAttributes($("#css-status"), id, args);
}

function goToLine(line) {
  if (view) {
    const target = view.state.doc.line(Math.min(line, view.state.doc.lines));
    view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
    view.focus();
    return;
  }
  const text = $("#css-text");
  const at = text.value.split("\n").slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
  text.focus();
  text.setSelectionRange(at, at);
}

function showErrors(errors) {
  $("#css-errors").replaceChildren(
    ...errors.map(({ line, id, args }) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "link";
      document.l10n.setAttributes(button, `veilryn-studio-css-error-${id}`, { line, ...args });
      button.addEventListener("click", () => goToLine(line));
      item.append(button);
      return item;
    })
  );
  $("#css-editor").setAttribute("aria-invalid", String(!!errors.length));
}

function stopPreview() {
  if (previewing) {
    previewing = false;
    VeilrynStudioCSS.preview(null, null);
    $("#css-preview").setAttribute("aria-pressed", "false");
  }
}

function runPreview() {
  const errors = VeilrynStudioCSS.preview(current, getText());
  showErrors(errors);
  say(errors.length ? "veilryn-studio-css-status-errors" : "veilryn-studio-css-status-preview");
}

function onEdit() {
  clearTimeout(timer);
  timer = setTimeout(() => (previewing ? runPreview() : showErrors(validateCss(getText()))), PREVIEW_DELAY_MS);
}

async function confirmBox(titleId, bodyId, args) {
  const [title, body] = await document.l10n.formatValues([{ id: titleId }, { id: bodyId, args }]);
  return Services.prompt.confirm(window, title, body);
}

// Unsaved edits are the user's work: never dropped without asking.
async function mayLeave() {
  return !dirty() || confirmBox("veilryn-studio-css-discard-title", "veilryn-studio-css-discard-body");
}

// Asked every time custom CSS is switched on: the risk is in pasting CSS someone else wrote.
async function enable(on) {
  if (on && !Services.prefs.getBoolPref(CSS_ENABLED_PREF, false)) {
    on = await confirmBox("veilryn-studio-css-confirm-title", "veilryn-studio-css-confirm-body");
  }
  Services.prefs.setBoolPref(CSS_ENABLED_PREF, on);
  renderCss();
}

async function open(id) {
  stopPreview();
  current = id;
  savedText = id ? await VeilrynStudioCSS.read(id) : "";
  setText(savedText);
  showErrors(validateCss(savedText));
  renderCss();
}

async function save() {
  if (!current) {
    return;
  }
  stopPreview();
  const text = getText();
  const errors = await VeilrynStudioCSS.save(current, text);
  showErrors(errors);
  if (errors.length) {
    say("veilryn-studio-css-status-errors");
    return;
  }
  savedText = text;
  await enable(true);
  say(Services.prefs.getBoolPref(CSS_ENABLED_PREF, false) ? "veilryn-studio-css-status-applied" : "veilryn-studio-css-status-saved");
}

async function newSheet() {
  if (!(await mayLeave())) {
    return;
  }
  const typed = $("#css-name").value;
  const name = typed.trim() ? typed : await document.l10n.formatValue("veilryn-studio-css-new-name", { n: VeilrynStudioCSS.list().length + 1 });
  const id = VeilrynStudioCSS.create(name);
  if (!id) {
    say("veilryn-studio-css-status-full", { max: MAX_PROFILES });
    return;
  }
  $("#css-name").value = "";
  await open(id);
  say("veilryn-studio-css-status-created");
}

function renameSheet() {
  if (current && VeilrynStudioCSS.rename(current, $("#css-name").value)) {
    $("#css-name").value = "";
    renderCss();
    say("veilryn-studio-css-status-renamed");
  } else {
    say("veilryn-studio-status-name");
    $("#css-name").focus();
  }
}

async function deleteSheet() {
  const sheet = VeilrynStudioCSS.list().find(p => p.id == current);
  if (!sheet || !(await confirmBox("veilryn-studio-css-delete-title", "veilryn-studio-css-delete-body", { name: sheet.name }))) {
    return;
  }
  stopPreview();
  await VeilrynStudioCSS.remove(current);
  savedText = "";
  await open(VeilrynStudioCSS.list()[0]?.id ?? null);
  say("veilryn-studio-css-status-deleted");
}

async function pickFile(mode, titleId) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, await document.l10n.formatValue(titleId), mode);
  picker.appendFilter("CSS", "*.css");
  picker.defaultExtension = "css";
  if (mode == Ci.nsIFilePicker.modeSave) {
    picker.defaultString = "veilryn-custom.css";
  }
  const result = await new Promise(resolve => picker.open(resolve));
  return result == Ci.nsIFilePicker.returnCancel ? null : picker.file.path;
}

// An imported file only fills the editor: nothing runs until the user reads it and chooses Preview or Apply.
async function importCss() {
  if (!current || !(await mayLeave())) {
    return;
  }
  const path = await pickFile(Ci.nsIFilePicker.modeOpen, "veilryn-studio-css-import");
  if (!path) {
    return;
  }
  try {
    if ((await IOUtils.stat(path)).size > MAX_CSS) {
      throw new Error("too large");
    }
    const text = await IOUtils.readUTF8(path);
    stopPreview();
    setText(text);
    showErrors(validateCss(text));
    say("veilryn-studio-css-status-imported");
  } catch (e) {
    console.error(e);
    say("veilryn-studio-css-status-read-failed");
  }
}

async function exportCss() {
  const path = await pickFile(Ci.nsIFilePicker.modeSave, "veilryn-studio-css-export");
  if (!path) {
    return;
  }
  try {
    await IOUtils.writeUTF8(path, getText());
    say("veilryn-studio-css-status-exported");
  } catch (e) {
    console.error(e);
    say("veilryn-studio-status-write-failed");
  }
}

// The colour variables custom CSS can use, with their meaning and value now.
function renderTokens() {
  const rows = SLOTS.map(slot => {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    const code = document.createElement("code");
    code.textContent = `--veil-${slot.id}`;
    name.append(code);
    const meaning = document.createElement("td");
    meaning.setAttribute("data-l10n-id", `veilryn-studio-slot-${slot.id}`);
    const value = document.createElement("td");
    const now = effective(slot.id, {});
    if (now) {
      value.textContent = now;
    } else {
      value.setAttribute("data-l10n-id", "veilryn-studio-css-token-unset");
    }
    row.append(name, meaning, value);
    return row;
  });
  $("#css-tokens tbody").replaceChildren(...rows);
}

// CodeMirror from Firefox's developer tools: highlighting, line numbers, completion. Tab is left alone, so
// keyboard users can leave the editor. If it can't load, the plain textarea stays.
// It lives in a shadow root: there CodeMirror styles itself with constructed stylesheets, which this page's
// policy allows. In the page itself it would add a <style> element, which the policy blocks.
async function mountEditor() {
  const cm = await import(CODEMIRROR);
  const { EditorView } = cm.codemirrorView;
  const { HighlightStyle, syntaxHighlighting } = cm.codemirrorLanguage;
  const { tags } = cm.lezerHighlight;
  const label = $("#css-text").getAttribute("aria-label") ?? "";
  const theme = EditorView.theme(
    {
      "&": { height: "360px", fontSize: "13px", backgroundColor: "var(--veil-bg-main)", color: "var(--veil-text-primary)", border: "1px solid var(--line)" },
      ".cm-scroller, .cm-content, .cm-gutters": { fontFamily: "ui-monospace, \"Cascadia Mono\", Consolas, monospace" },
      ".cm-content": { caretColor: "var(--veil-text-primary)" },
      ".cm-gutters": { backgroundColor: "var(--veil-bg-panel)", color: "var(--veil-text-secondary)", border: "none" },
      ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--veil-text-primary) 5%, transparent)" },
      "&.cm-focused": { outline: "2px solid var(--veil-text-primary)" },
      ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--veil-graphite)" },
      ".cm-tooltip": { backgroundColor: "var(--veil-bg-panel)", border: "1px solid var(--line)" },
    },
    { dark: true }
  );
  const colours = HighlightStyle.define([
    { tag: tags.comment, color: "#7d8590" },
    { tag: [tags.propertyName, tags.attributeName], color: "#9cc4ff" },
    { tag: [tags.string, tags.url], color: "#a5d6a7" },
    { tag: [tags.number, tags.unit, tags.color], color: "#ffcc80" },
    { tag: [tags.keyword, tags.definitionKeyword, tags.modifier], color: "#f48fb1" },
    { tag: [tags.className, tags.labelName, tags.tagName, tags.variableName], color: "#e6e6e8" },
  ]);
  const host = document.createElement("div");
  host.className = "cm-host";
  $("#css-editor").prepend(host);
  const shadow = host.attachShadow({ mode: "open" });
  view = new EditorView({
    doc: $("#css-text").value,
    root: shadow,
    parent: shadow,
    extensions: [
      cm.codemirror.basicSetup,
      cm.codemirrorLangCss.css(),
      syntaxHighlighting(colours),
      theme,
      EditorView.contentAttributes.of({ "aria-label": label }),
      EditorView.updateListener.of(update => update.docChanged && onEdit()),
    ],
  });
  $("#css-text").hidden = true;
}

export function renderCss() {
  $("#css-enabled").checked = Services.prefs.getBoolPref(CSS_ENABLED_PREF, false);
  const list = VeilrynStudioCSS.list();
  $("#css-sheet").replaceChildren(
    ...list.map(sheet => {
      const option = document.createElement("option");
      option.value = sheet.id;
      option.textContent = sheet.name;
      return option;
    })
  );
  $("#css-sheet").value = current ?? "";
  const sheet = list.find(p => p.id == current);
  $("#css-sheet-on").checked = !!sheet?.enabled;
  for (const id of ["#css-sheet-on", "#css-rename", "#css-delete", "#css-preview", "#css-apply", "#css-revert", "#css-import"]) {
    $(id).disabled = !sheet;
  }
}

export async function initCss() {
  $("#css-text").addEventListener("input", onEdit);
  $("#css-enabled").addEventListener("change", event => enable(event.target.checked));
  $("#css-sheet").addEventListener("change", async event => {
    if (await mayLeave()) {
      await open(event.target.value);
    } else {
      event.target.value = current;
    }
  });
  $("#css-sheet-on").addEventListener("change", event => VeilrynStudioCSS.setEnabled(current, event.target.checked));
  $("#css-new").addEventListener("click", newSheet);
  $("#css-rename").addEventListener("click", renameSheet);
  $("#css-delete").addEventListener("click", deleteSheet);
  $("#css-preview").addEventListener("click", () => {
    if (previewing) {
      stopPreview();
      say("veilryn-studio-css-status-preview-off");
      return;
    }
    previewing = true;
    $("#css-preview").setAttribute("aria-pressed", "true");
    runPreview();
  });
  $("#css-apply").addEventListener("click", save);
  $("#css-revert").addEventListener("click", async () => {
    await open(current);
    say("veilryn-studio-css-status-reverted");
  });
  $("#css-import").addEventListener("click", importCss);
  $("#css-export").addEventListener("click", exportCss);
  $("#css-reference").addEventListener("toggle", event => event.target.open && renderTokens());
  window.addEventListener("pagehide", stopPreview);
  window.addEventListener("beforeunload", event => dirty() && event.preventDefault());

  await document.l10n.translateElements([$("#css-text")]);
  try {
    await mountEditor();
  } catch (e) {
    console.error("Veilryn Studio: kept the plain editor", e);
  }
  await open(VeilrynStudioCSS.list()[0]?.id ?? null);
}
