import test from "node:test";
import assert from "node:assert/strict";
import { events, functionsFrom, view } from "../../../../docs/tests/mod-view.mjs";
import * as alias from "./alias.js";

test("a different space appearing first cannot claim the requested folder", async () => {
  const source = name => new URL(name, import.meta.url);
  const { cx, settle } = events();
  const raw = { root: [{ id: "folder", on: "host", name: "Group", spaces: [], folded: true }],
    next: { folder: "folder", at: Date.now() } };
  const model = functionsFrom(source("./model.js"), { shared: () => raw },
    ["load", "admit", "moveSpace", "setFolded", "machineOf"]);
  const m = model.load();
  let complete, launched;
  const started = new Promise(resolve => { launched = resolve; });
  const exec = async (cmd, args) => {
    if (cmd === "sh") return { stdout: "/home/test" };
    assert.equal(cmd, "herdr-app");
    assert.deepEqual([...args], ["do", "space.new", "--folder", "/home/test", "--machine", "host"]);
    launched(); return new Promise(resolve => { complete = resolve; });
  };
  const panel = view(source("./main.js"), { model, exec });
  panel.change = fn => fn(m);
  panel.newSpaceIn(m.root[0], cx);
  await started;
  model.admit(m, "host/unrelated", null);
  complete({ stdout: JSON.stringify({ space: "requested" }) });
  await settle();
  assert.equal(m.root[0].folded, false);
  assert.deepEqual([...m.root[0].spaces], ["host/requested"]);
  assert.ok(m.root.includes("host/unrelated"));
});

// Capture only text the picker adds to the rendered view.
function element() {
  const text = [];
  const el = new Proxy({ text }, { get: (target, key) => key === "text" ? target.text : (a, b) => {
    if (key === "when" && a) b(el);
    if (key === "child") text.push(...(typeof a === "string" ? [a] : a.text));
    if (key === "children") a.forEach(child => el.child(child));
    return el;
  } });
  return el;
}

function remotePicker({ sh, hidden = false, spaces = [], panes = [] }) {
  const source = name => new URL(name, import.meta.url);
  const { cx, settle } = events();
  const shared = key => key === "names.hidden" ? hidden : undefined;
  const names = functionsFrom(source("names.js"), { shared, alias }, ["machine", "hidden", "folderNames"]);
  const { spaceLocations } = functionsFrom(source("main.js"), { View: class {}, model: {} }, ["spaceLocations"]);
  const actions = [], handlers = {};
  let value = "~", masked = false;
  const input = {
    value: () => value, focus() {}, on: (event, action) => handlers[event] = action,
    set_value(text) { value = text; handlers.change({}, cx); },
    set_masked(flag) { masked = flag; },
  };
  cx.focus_handle = () => input;
  const picker = view(source("new-space.js"), {
    div: element, svg: element, h_flex: element, v_flex: element, Input: { new: element },
    props: () => ({ pickSpace: { on: "remote" } }), shared, names, theme: () => ({}),
    InputState: { new: () => input }, ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
    spaces: () => spaces, panes: () => panes, sh, closeOverlay() {},
    run: (action, args) => actions.push([action, { ...args }]),
  });
  picker.init(cx, spaceLocations);
  return { picker, cx, settle, actions, input, submit: () => handlers.submit({}, cx), masked: () => masked };
}

test("typing while a slow remote listing loads keeps the new path", async () => {
  let finish;
  const dialog = remotePicker({ sh: () => new Promise(resolve => finish = resolve) });
  dialog.input.set_value("/next");
  finish({ code: 0, stdout: "/previous\0src\0" });
  await dialog.settle();
  assert.equal(dialog.input.value(), "/next");
});

test("a failed remote lookup leaves no stale subfolders to click", async () => {
  const { picker, cx, settle, input, submit } = remotePicker({
    sh: async ([,,, path]) => path === "~" ? { code: 0, stdout: "/home\0old-child\0" } : { code: 3 },
  });
  await settle();
  assert.ok(picker.render(cx).text.includes("old-child"));
  input.set_value("/missing");
  submit();
  await settle();
  const text = picker.render(cx).text;
  assert.ok(text.includes("Folder missing or access denied."));
  assert.ok(!text.includes("old-child"));
});

test("Open Folder reuses the live project on the target machine during discovery", async () => {
  const { picker, cx, settle, actions } = remotePicker({
    spaces: [{ id: "local", folder: "/repo" }, { id: "right", machine: "remote", folder: "/old", tabs: [{ id: "tab" }] }],
    panes: [{ tab: "tab", cwd: "/repo" }],
    sh: async ([,,,, mode]) => ({ code: 0, stdout: mode === "list" ? "/repo/src\0" : "/repo/src\0/repo\n" }),
  });
  await settle();
  picker.select(cx);
  await settle();
  assert.deepEqual(actions, [["space.select", { id: "right" }]]);
});

test("Hide Names masks remote input, directories and errors without replacing the actual path", async () => {
  const { picker, cx, settle, input, masked } = remotePicker({
    hidden: true,
    sh: async ([,,, path]) => {
      if (path !== "~") throw new Error("Denied: " + path);
      return { code: 0, stdout: "/private-root\0private-folder\0" };
    },
  });
  await settle();
  assert.equal(input.value(), "/private-root");
  assert.ok(masked());
  const text = () => picker.render(cx).text.join(" ");
  assert.doesNotMatch(text(), /private|remote/);
  picker.select(cx);
  await settle();
  assert.match(text(), /Could not open/);
  assert.doesNotMatch(text(), /private|remote/);
});

test("a pending Open Folder cannot navigate after the path changes", async () => {
  let finish;
  const { picker, cx, settle, input, actions } = remotePicker({
    sh: async ([,,,, mode]) => mode === "list" ? { code: 0, stdout: "/old\0" }
      : new Promise(resolve => finish = resolve),
  });
  await settle();
  picker.select(cx);
  input.set_value("/next");
  finish({ code: 0, stdout: "/old\0" });
  await settle();
  assert.deepEqual(actions, []);
});
