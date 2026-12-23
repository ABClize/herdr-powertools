import test from "node:test";
import assert from "node:assert/strict";
import { tabInfo } from "./tab-info.js";
import { functionsFrom } from "../../../../docs/tests/mod-view.mjs";
import { roleKey, roleStyle } from "./profile.js";

const colors = { ansi4: "blue", ansi5: "purple", ansi2: "green", ansi3: "yellow", ansi1: "red", blocked: "amber" };
const project = { folder: "/src/secret-project", name: "secret-project" };
const pane = { tab: "a", terminal: "t1", cwd: project.folder, title: project.name,
  program: { agent: true, key: "codex", name: "Codex" }, status: "idle" };
const term = { address: "t1", foreground: { argv: ["codex", "--no-daemon", "-p", "dev"] } };
const describe = (options = {}) => tabInfo([pane], [{ ...term, ...options.term }], project, options.hidden, "/src", colors)(
  { id: "a", status: "idle", ...options.tab });

test("project names fall back to the role without repeating it in the tooltip", () => {
  assert.equal(describe().name, "Dev");
  assert.equal(describe().tip, "Dev · Idle\n/src/secret-project");
  assert.equal(describe().role.color, "blue");
  assert.equal(describe({ term: { foreground: { argv: ["codex"] } } }).name, "Codex");
});

test("the real task replaces the fallback, while a manual name wins and hidden mode masks both", () => {
  const options = { term: { report: { title: "Private task" } } };
  assert.equal(describe(options).name, "Private task");
  options.tab = { name: "Private alias", named: true };
  assert.equal(describe(options).name, "Private alias");
  assert.match(describe(options).tip, /Private task/);
  const hidden = describe({ ...options, hidden: true });
  assert.doesNotMatch(hidden.name + hidden.tip, /Private|secret-project|\/src/);
});

test("agent markers use the reported reason, with a generic fallback", () => {
  for (const [status, kind, label, mark] of [
    ["blocked", "question", "Needs reply", "dot"], ["blocked", "permission", "Needs approval", "!"],
    ["blocked", null, "Needs you", "!"], ["blocked", "error", "Error", "!"],
    ["working", null, "Working", "spin"], ["done", null, "Done", "dot"], ["idle", null, "Idle", null],
  ]) {
    const state = describe({ tab: { status }, term: { report: { kind } } }).state;
    assert.deepEqual([state.label, state.mark], [label, mark]);
  }
});

test("a split shows the focused role and keeps another pane's request visible", () => {
  const other = { ...pane, terminal: "t2", focused: true };
  const terms = [{ ...term, report: { kind: "permission" } }, { address: "t2", argv: ["codex-research"] }];
  const info = tabInfo([{ ...pane, status: "blocked" }, other], terms, project, false, "", colors)({ id: "a", status: "blocked" });
  assert.equal(info.name, "Research");
  assert.equal(info.state.label, "Needs approval");
});

test("the new menu sorts only installed launchers without reordering the machine cache", () => {
  const { installedAgents } = functionsFrom(new URL("workspace-menu.js", import.meta.url), { roleKey, roleStyle }, ["installedAgents"]);
  const entries = ["pi", "codex", "missing", "codex-writer", "codex-research", "codex-dev", "another"]
    .map(key => ({ key, installed: key !== "missing" }));
  assert.deepEqual(installedAgents(entries).map(a => a.key), ["codex-dev", "codex-research", "codex-writer", "codex", "pi", "another"]);
  assert.equal(entries[0].key, "pi");
});

test("task tabs keep meaningful separators and drop only the repeated project and spinner", () => {
  const title = "⠋ Review | API | secret-project";
  const term = { report: { title } };
  assert.equal(describe({ term }).name, "Review | API");
  assert.equal(describe({ term, tab: { name: title, named: true } }).name, title);
  assert.equal(describe({ term: { report: { title: "Use | in filters" } } }).name, "Use | in filters");
});

test("unnamed shell tabs distinguish directories and mask their names and paths", () => {
  const panes = ["/src", "/src/secret-project/frontend", "/src/secret-project/backend"].map((cwd, tab) =>
    ({ tab, cwd, program: { shell: true, name: "zsh" } }));
  const info = hidden => tabInfo(panes, [], project, hidden, "/src", colors);
  assert.deepEqual(panes.map(p => info(false)({ id: p.tab }).name), ["~", "frontend", "backend"]);
  const hidden = info(true)({ id: 1 });
  assert.doesNotMatch(hidden.name + hidden.tip, /frontend|secret-project|\/src/);
  assert.notEqual(hidden.name, "…");
});

test("idle tabs keep the last task, never a previous terminal's task or a private label", async () => {
  const { rememberTasks } = await import("./profile.js");
  const agent = { ...pane, address: "t1", pane: "p", title: "Build index", space_name: project.name };
  const terminal = { ...term, created_ms: 20 };
  const tasks = rememberTasks([agent], [terminal], [agent]);
  const idle = { ...agent, title: "Codex" };
  const name = (created_ms, hidden = false) => tabInfo([idle], [{ ...terminal, created_ms }], project,
    hidden, "/src", colors, tasks)({ id: "a" }).name;
  assert.equal(name(20), "Build index");
  assert.notEqual(name(20, true), "Build index");
  assert.equal(name(21), "Dev");
  assert.deepEqual(rememberTasks([], [], [], tasks), {});
});

test("two Dev tabs with the same task are distinguishable without changing their saved names", () => {
  const panes = ["a", "b"].map(tab => ({ ...pane, tab, title: "Review API", terminal: tab }));
  const tabs = panes.map((p, i) => ({ id: p.tab, index: i + 1 }));
  const describe = tabInfo(panes, panes.map(p => ({ ...term, address: p.terminal })),
    { ...project, tabs }, false, "/src", colors);
  assert.deepEqual(tabs.map(t => describe(t).name), ["Review API · 1", "Review API · 2"]);
});

test("the launcher names the destination, routes Open Folder to that machine and keeps Resume local", async () => {
  const { view } = await import("../../../../docs/tests/mod-view.mjs");
  const overlays = [], text = [], click = {};
  const element = () => {
    let id;
    const el = new Proxy({}, { get: (_, key) => (a, b) => {
      if (key === "id") id = a;
      if (key === "child" && typeof a === "string") text.push(a);
      if (key === "when" && a) b(el);
      if (key === "on_click") click[id] = a;
      return el;
    } });
    return el;
  };
  const space = { id: "s", active: true, name: "Atlas", machine: "node" };
  const menu = view(new URL("workspace-menu.js", import.meta.url), {
    spaces: () => [space], roleKey, roleStyle, props: () => ({}), shared: () => null,
    div: element, svg: element, h_flex: element, v_flex: element, theme: () => colors,
    window: () => null, keys: () => [], formatShortcut: () => "", closeOverlay() {},
    openOverlay: o => overlays.push(o),
  });
  menu.spaceId = space.id;
  menu.agents = [{ key: "codex-dev", name: "Dev", installed: true, run: ["codex-dev"] }];
  menu.render();
  assert.ok(text.includes("Atlas") && text.includes("node"));
  assert.ok(!click.resume);
  click.folder();
  assert.equal(overlays.pop().props.pickSpace.on, "node");
  space.machine = null;
  menu.render();
  click.resume();
  const target = overlays.pop().props;
  assert.equal(target.menu, "codex-resume");
  assert.equal(target.target.id, space.id);
});
