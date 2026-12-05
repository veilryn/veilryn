/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// about:studio: style profiles. The rules are enforced by VeilrynStudioProfiles.sys.mjs; this page only shows
// them. Privileged page: createElement and textContent only.

const { VeilrynStudioProfiles, PROFILE_ACTIVE_PREF, PROFILE_DEFAULT_PREF, MAX_PROFILES } = ChromeUtils.importESModule(
  "resource:///modules/VeilrynStudioProfiles.sys.mjs"
);

const $ = selector => document.querySelector(selector);

function say(id, args) {
  document.l10n.setAttributes($("#profile-status"), id, args);
}

function confirmBox(titleId, bodyId, args) {
  return document.l10n.formatValues([{ id: titleId }, { id: bodyId, args }]).then(([title, body]) =>
    Services.prompt.confirm(window, title, body)
  );
}

function button(action, id, l10nId) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "bar mini";
  node.dataset.action = action;
  node.dataset.id = id;
  document.l10n.setAttributes(node, l10nId);
  return node;
}

function row(entry, builtin) {
  const item = document.createElement("li");
  const name = document.createElement("span");
  if (builtin) {
    document.l10n.setAttributes(name, `veilryn-studio-profile-${entry.id}`);
  } else {
    name.textContent = entry.name;
  }
  const active = Services.prefs.getStringPref(PROFILE_ACTIVE_PREF, "") == entry.id;
  const tag = document.createElement("span");
  tag.className = "tag";
  document.l10n.setAttributes(tag, builtin ? "veilryn-studio-profile-builtin" : "veilryn-studio-profile-in-use");
  tag.hidden = builtin ? false : !active;
  if (active) {
    item.setAttribute("aria-current", "true");
  }
  // Use at startup: a checkbox, so the state is readable and can't be set by a click elsewhere in the row.
  const startup = document.createElement("label");
  startup.className = "inline";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.dataset.action = "default";
  box.dataset.id = entry.id;
  box.checked = Services.prefs.getStringPref(PROFILE_DEFAULT_PREF, "") == entry.id;
  const text = document.createElement("span");
  document.l10n.setAttributes(text, "veilryn-studio-profile-default");
  startup.append(box, text);

  const actions = [button("use", entry.id, "veilryn-studio-profile-use"), button("duplicate", entry.id, "veilryn-studio-profile-duplicate")];
  if (!builtin) {
    actions.push(button("rename", entry.id, "veilryn-studio-profile-rename"), button("delete", entry.id, "veilryn-studio-profile-delete"));
  }
  item.append(name, tag, startup, ...actions);
  return item;
}

export async function renderProfiles() {
  const { presets, user } = VeilrynStudioProfiles.list();
  $("#profiles").replaceChildren(
    ...presets.map(p => row(p, true)),
    ...user.map(p => row(p, false))
  );
  $("#profile-save").disabled = user.length >= MAX_PROFILES;
}

async function save() {
  const name = $("#profile-name").value;
  const id = await VeilrynStudioProfiles.create(name);
  if (!id) {
    say(name.trim() ? "veilryn-studio-profile-status-full" : "veilryn-studio-status-name", { max: MAX_PROFILES });
    return;
  }
  $("#profile-name").value = "";
  say("veilryn-studio-profile-status-saved", { name: VeilrynStudioProfiles.list().user.find(p => p.id == id).name });
}

async function act(target) {
  const { action, id } = target.dataset;
  const entry = VeilrynStudioProfiles.list().user.find(p => p.id == id);
  const name = entry?.name ?? id;
  if (action == "default") {
    VeilrynStudioProfiles.setDefault(target.checked ? id : "");
    say(target.checked ? "veilryn-studio-profile-status-default-on" : "veilryn-studio-profile-status-default-off");
  } else if (action == "use") {
    try {
      await VeilrynStudioProfiles.switch(id);
      say("veilryn-studio-profile-status-used");
    } catch (e) {
      console.error(e);
      say("veilryn-studio-profile-status-refused");
    }
  } else if (action == "duplicate") {
    const copy = await VeilrynStudioProfiles.duplicate(id);
    say(copy ? "veilryn-studio-profile-status-duplicated" : "veilryn-studio-profile-status-full", { max: MAX_PROFILES });
  } else if (action == "rename") {
    const value = { value: name };
    const [title, text] = await document.l10n.formatValues([{ id: "veilryn-studio-profile-rename-title" }, { id: "veilryn-studio-profile-rename-body" }]);
    if (Services.prompt.prompt(window, title, text, value, null, {}) && (await VeilrynStudioProfiles.rename(id, value.value))) {
      say("veilryn-studio-profile-status-renamed");
    }
  } else if (action == "delete") {
    if (await confirmBox("veilryn-studio-profile-delete-title", "veilryn-studio-profile-delete-body", { name })) {
      await VeilrynStudioProfiles.remove(id);
      say("veilryn-studio-profile-status-deleted");
    }
  }
}

export function initProfiles() {
  $("#profile-save").addEventListener("click", save);
  $("#profiles").addEventListener("click", event => {
    const target = event.target.closest("button[data-action]");
    if (target) {
      act(target).then(renderProfiles).catch(console.error);
    }
  });
  $("#profiles").addEventListener("change", event => {
    if (event.target.dataset.action == "default") {
      act(event.target).then(renderProfiles).catch(console.error);
    }
  });
}
