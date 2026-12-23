import test from "node:test";
import { failures, statusColor, reportedTask } from "./profile.js";
import assert from "node:assert/strict";
import { functionsFrom, view } from "../../../../docs/tests/mod-view.mjs";

const source = (name) => new URL(name, import.meta.url);
const rows = functionsFrom(source("./agent-row.js"), {}, ["tree", "kidStatus", "RANK", "machineColors"]);
// Task lists (tasks.js) are tested in mark-agents-unread; here a stand-in says what each agent has.
const taskLists = new Map();
const started = [];
class TaskReader { get(address) { return taskLists.get(address) ?? null; } start(_cx, wanted) { started.push(wanted); } observe() { return true; } }
class TaskView {
  rows(_t, a, tasks, { indent }) { return tasks ? [`tasks of ${a.address} at ${indent}`] : []; }
  chip(_t, a, tasks) { return tasks ? `chip of ${a.address}` : null; }
}
const { bySpace, agentOrder, agentSnapshot, UnderSpaces, under } = functionsFrom(source("./agents.js"), { ...rows, TaskReader, TaskView, failures }, ["bySpace", "agentOrder", "agentSnapshot", "UnderSpaces", "under"]);

const agent = (address, space, more = {}) => ({ address, space, status: "idle", pinned: false, ...more });
const live = (address, parent, status) => ({ address, parent, state: "live", status });

test("agents are grouped by space, pinned ones first, in the list's order", () => {
  const list = [agent("t1", "a"), agent("t2", "b"), agent("t3", "a", { pinned: true }), agent("t4", "a")];
  const groups = bySpace(list, []);
  assert.deepEqual([...groups.get("a").map((a) => a.address)], ["t3", "t1", "t4"]);
  assert.deepEqual([...groups.get("b").map((a) => a.address)], ["t2"]);
});

test("a kept helper is drawn in its parent's tree, not as an agent of its own", () => {
  const list = [agent("t1", "a"), agent("t2", "a")];
  const groups = bySpace(list, [live("t2", "t1"), live("t3", "t2")]);
  assert.deepEqual([...groups.get("a").map((a) => a.address)], ["t1"]);
});

test("a pinned kept helper keeps a row of its own, as in the agents list", () => {
  const list = [agent("t1", "a"), agent("t2", "a", { pinned: true })];
  const groups = bySpace(list, [live("t2", "t1")]);
  assert.deepEqual([...groups.get("a").map((a) => a.address)], ["t2", "t1"]);
});

test("the order follows the sidebar's spaces, then spaces it doesn't list, folded ones included", () => {
  const groups = bySpace([agent("t1", "b"), agent("t2", "a"), agent("t3", "c"), agent("t4", "a", { pinned: true })], []);
  assert.deepEqual([...agentOrder(groups, ["a", "b"])], ["t4", "t2", "t1", "t3"]);
});

test("a space speaks for its most urgent agent, an unread one counting as done", () => {
  const agents = [agent("t1", "a"), agent("t2", "a", { status: "working" }), agent("t3", "b")];
  const unread = { t1: { left: false }, t2: {}, t3: { left: true } };
  const { activity, listed } = agentSnapshot(agents, [], unread);
  assert.equal(activity.get("a").status, "done");
  assert.equal(activity.get("b").status, "done");
  assert.equal(activity.has("c"), false);
  assert.equal(listed.get("t2"), "working");
  assert.equal(agentSnapshot(agents, [], {}).activity.get("a").status, "working");
  agents.push(agent("t4", "a", { status: "blocked" }));
  assert.equal(agentSnapshot(agents, [], unread).activity.get("a").status, "blocked");
});

test("a blocked helper raises the space warning without adding an agent or changing its parent", () => {
  const agents = [agent("t1", "a", { status: "working" }), agent("host/t1", "host/b")];
  const all = [live("t2", "t1", "blocked")];
  const { activity, listed } = agentSnapshot(agents, all, {});
  assert.deepEqual({ ...activity.get("a") }, { count: 1, status: "blocked" });
  assert.equal(activity.get("host/b").status, "idle");
  assert.equal(listed.get("t1"), "working");
  all[0].status = "done";
  assert.equal(agentSnapshot(agents, all, {}).activity.get("a").status, "working");
});

test("a nested helper error outranks unread marks through a folded subfolder, even on the rail", () => {
  const agents = [agent("t1", "a")];
  const all = [live("t3", "t2", "error"), live("t2", "t1", "working")];
  const { activity, listed } = agentSnapshot(agents, all, { t1: {} });
  assert.equal(listed.get("t1"), "done");
  // Capture the warning color on the real folder, rail and badge elements.
  assert.equal(activity.get("a").status, "error");
  const warnings = [], theme = { ansi1: "red" };
  function element() {
    let red = false;
    const el = new Proxy({}, { get: (_, method) => (a, b) => {
      if (method === "when" && a) b(el);
      if ((method === "text_color" || method === "bg") && a === theme.ansi1) red = true;
      if (method === "child" && red) warnings.push(a);
      return el;
    } });
    return el;
  }
  const panel = view(source("./main.js"), {
    ...functionsFrom(source("./marks.js"), { svg: element }, ["EMOJI", "folderMark"]),
    model: {}, statusColor, RANK: rows.RANK, h_flex: element, v_flex: element, div: element, svg: element,
    names: { space: s => s }, shared: () => ({}), lettersOn: () => false, markFill: () => "blue",
  });
  panel.activity = activity;
  panel.shown = new Set(["a"]);
  panel.stackMap = {};
  panel.showAgents = true;
  panel.agentsUnder = new UnderSpaces();
  panel.agentsUnder.groups = bySpace(agents, all);
  panel.agentsUnder.folded.add("a");
  const space = { r: { w: { id: "a", name: "App", status: "idle" } }, kids: [] };
  const child = { f: { id: "sub", folded: true }, subs: [], members: [space] };
  const parent = { f: { id: "root", on: null, folded: true }, subs: [child], members: [] };
  for (const folder of [parent, child, null]) {
    for (const rail of [false, true]) {
      warnings.length = 0;
      panel.section([parent], theme, rail);
      assert.deepEqual(warnings, [folder ? "!" : rail ? "●" : "1"]);
      panel.showAgents = false;
      warnings.length = 0;
      panel.section([parent], theme, rail);
      assert.deepEqual(warnings, [folder || rail ? "●" : "1"]);
      panel.showAgents = true;
    }
    if (folder) folder.f.folded = false;
  }
});

test("a helper must still be live and reachable to warn its parent's space", () => {
  const agents = [agent("t1", "a"), agent("t2", "a")];
  const all = [
    { ...live("t3", "t1", "blocked"), state: "exited" },
    live("t4", "t3", "error"),
    live("t5", "t1", "working"),
    live("t2", "t1", "error"), // A kept helper uses its listed status.
  ];
  assert.deepEqual({ ...agentSnapshot(agents, all, {}).activity.get("a") }, { count: 2, status: "idle" });
});

function sidebarForRows(letters = false, host = {}) {
  function element() {
    const el = new Proxy({ children: [], props: {} }, { get: (target, key) => {
      if (key in target) return target[key];
      return (a, b) => {
        if (key === "when" && a) b(el);
        else if (key === "child") target.children.push(a);
        else if (key === "on_mouse_down" || key === "on_mouse_up") target.props[key + "_" + a] = b;
        else target.props[key] = a;
        return el;
      };
    } });
    return el;
  }
  const elements = { h_flex: element, v_flex: element, div: element, svg: element };
  return view(source("./main.js"), {
    ...elements, ...functionsFrom(source("./marks.js"), elements, ["EMOJI", "folderMark", "spaceTile", "letterMark"]),
    machines: () => [], machineColors: rows.machineColors, model: {}, statusColor, RANK: rows.RANK, names: { space: s => s }, shared: () => ({}),
    lettersOn: () => letters, markFill: () => "#336699", ...host,
  });
}

test("machine cards keep their colors as focus moves between folded groups and the rail", () => {
  const theme = { accent: "blue", ansi4: "blue", ansi5: "violet", muted: "grey", dim: "dim" };
  const panel = sidebarForRows(false, {
    names: { hidden: () => false, machine: m => m && "Alias" },
    window: () => null, STATS_KEY: "stats", currentStats: () => null, statsSide: () => null,
  });
  Object.assign(panel, {
    arrange: () => [], section: () => [], shown: new Set(), activity: new Map(),
    machines: [{ name: "remote", state: "connected" }], reconnecting: {}, folded: new Set([null, "remote"]),
  });
  const spaces = [{ machine: null, active: true }, { machine: "remote", active: false }];
  const draw = (rail = false) => panel.grouped(theme, rail, spaces);
  const { list: [localCard, remoteCard], headers } = draw();
  assert.notEqual(localCard.props.bg, remoteCard.props.bg);
  const local = localCard.children[0], remote = remoteCard.children[0];
  assert.equal(headers, 2);
  assert.equal(local.children[0].props.text_color, theme.accent);
  assert.equal(remote.children[0].props.text_color, theme.ansi5);
  assert.equal(remote.children[1].children[0], "Alias");
  assert.equal(remote.children[1].props.tooltip, "Alias");
  assert.equal(remote.props.h, 34);
  assert.equal(remoteCard.props.mt, 8);
  panel.machines[0].keeps_running_after_logout = false;
  const warned = draw().list[1].children[0];
  assert.equal(warned.children[1].children[0], "Alias");
  assert.equal(warned.children[2].props.id, "machine-logout-remote");
  panel.machines[0].keeps_running_after_logout = true;
  spaces[0].active = false;
  spaces[1].active = true;
  const { list } = draw();
  assert.equal(list[0].props.bg, localCard.props.bg);
  assert.equal(list[1].props.bg, remoteCard.props.bg);
  assert.notEqual(list[0].props.border_color, localCard.props.border_color);
  assert.notEqual(list[1].props.border_color, remoteCard.props.border_color);
  const rail = draw(true).list[1].children[0];
  assert.equal(rail.props.h, 26);
  assert.equal(rail.children[0].children[0].props.text_color, theme.accent);
});

test("the local-only title uses the same style and only counts when stats are visible", () => {
  let reading = { device: "Laptop" };
  const panel = sidebarForRows(false, {
    names: { hidden: () => false }, machines: () => [], window: () => null,
    STATS_KEY: "stats", currentStats: () => reading, statsRow: () => "stats", statsSide: () => null,
  });
  Object.assign(panel, {
    arrange: () => [], section: () => [{ el: "project", reveal: true }],
    shown: new Set(["a"]), machines: [], reconnecting: {},
  });
  const draw = () => panel.grouped({ accent: "blue" }, false, [{ id: "a", active: true, machine: null }]);
  const { list, headers } = draw();
  assert.equal(headers, 1);
  const [icon, title] = list[0].children[0].children;
  assert.equal(icon.props.size, 18);
  assert.equal(icon.props.text_color, "blue");
  assert.equal(title.props.text_size, 14);
  assert.ok("font_semibold" in title.props);
  assert.equal(panel.activeAt, 2);
  reading = null;
  assert.equal(draw().headers, 0);
  assert.equal(panel.activeAt, 0);
});

test("machine and folder clicks reveal the right depth and keep each fold independent", () => {
  const state = { "space.folders": { root: [{ id: "f", name: "Group", on: null, folded: true, spaces: ["s"] }] } };
  const store = { shared: key => state[key], setShared: (key, value) => { state[key] = value; } };
  const model = functionsFrom(source("./model.js"), store, ["load", "save", "setFolded", "machineOf"]);
  const panel = sidebarForRows(false, {
    model, names: { hidden: () => false, machine: m => m, space: name => name },
    localStorage: { setItem: store.setShared }, window: () => null, STATS_KEY: "stats",
    currentStats: () => null, statsSide: () => null,
  });
  const space = { id: "s", name: "App", machine: null, active: true };
  const loose = { id: "a", name: "Other", machine: null };
  const node = w => ({ r: { w }, kids: [] });
  Object.assign(panel, {
    arrange: () => [{ f: model.load().root[0], members: [node(space)], subs: [] }, node(loose)],
    shown: new Set(["s", "a"]), activity: new Map(), stackMap: {},
    machines: [{ name: "remote", state: "connected" }], reconnecting: {}, folded: new Set(["remote"]),
  });
  const draw = () => panel.grouped({}, false, [space, loose]).list.map(row => row.children[0]);
  const cx = { notify() {} };
  const toggleFolder = () => {
    const row = draw()[1];
    row.props.on_mouse_down_left({}, cx);
    row.props.on_mouse_up_left({}, cx);
  };
  assert.equal(draw()[2].props.id, "space-a");
  toggleFolder();
  const [machine, folder, child, sibling] = draw();
  assert.equal(child.props.id, "space-s");
  assert.equal(folder.props.pl, machine.props.px);
  const icon = machine.children[0].props;
  assert.equal(icon.size, folder.children[0].props.size);
  assert.equal(machine.props.gap + (icon.mr ?? 0), folder.props.gap);
  assert.equal(sibling.props.pl, folder.props.pl);
  assert.equal(child.props.pl, folder.props.pl + 14);
  assert.equal(panel.activeAt, 2);
  machine.props.on_click({}, cx);
  assert.equal(draw().length, 2);
  draw()[0].props.on_click({}, cx);
  assert.equal(draw()[2].props.id, "space-s");
  toggleFolder();
  assert.equal(draw()[2].props.id, "space-a");
  assert.equal(panel.activeAt, 1);
});

test("folders, dots, letters and custom icons share a center and label column at each depth", () => {
  for (const letters of [false, true]) {
    const panel = sidebarForRows(letters);
    panel.activity = new Map();
    panel.stackMap = {};
    for (const depth of [0, 1, 2]) {
      const folder = panel.folderRow({ id: "f", name: "Group" }, [], {}, false, depth);
      const slot = folder.children[0];
      assert.equal(slot.props.size, 18);
      assert.ok("justify_center" in slot.props);
      for (const icon of [null, "layers"]) {
        panel.spaceIcons = { s: icon };
        const space = panel.row({ w: { id: "s", name: "App", status: "idle" } }, {}, { depth });
        const content = space.children.at(-1), mark = content.children[0];
        assert.equal(space.props.pl, folder.props.pl);
        assert.equal(mark.props.size, slot.props.size);
        assert.ok("justify_center" in mark.props);
        assert.equal(mark.props.ml ?? 0, 0);
        assert.equal(mark.props.mr ?? 0, 0);
        assert.equal(content.props.gap, folder.props.gap);
      }
    }
  }
});

test("container buttons reserve the fold arrow's width even without agents, only in unified mode", () => {
  const panel = sidebarForRows();
  const w = { id: "s", name: "App", status: "idle" };
  panel.activity = new Map();
  panel.stackMap = { s: [{ dev: false }] };
  panel.stackButton = () => "container";
  panel.agentsUnder = new UnderSpaces();
  panel.agentsUnder.groups = new Map();
  const row = () => panel.row({ w }, {}, {}).children.at(-1).children;
  panel.showAgents = true;
  const empty = row();
  assert.equal(empty.at(-2), "container");
  assert.deepEqual(empty.at(-1).children, []);
  assert.equal(empty.at(-1).props.on_click, undefined);
  panel.agentsUnder.groups.set("s", [agent("t1", "s")]);
  const active = row();
  assert.equal(active.at(-2), "container");
  assert.equal(active.at(-1).props.id, "agents-fold-s");
  for (const key of ["size", "mr"]) assert.equal(empty.at(-1).props[key], active.at(-1).props[key]);
  panel.showAgents = false;
  assert.equal(row().at(-1), "container");
});

test("a worktree badge stays inside the mark and does not move the label", () => {
  const panel = sidebarForRows();
  panel.stackMap = {};
  const w = { id: "s", name: "App", status: "idle" };
  for (const icon of [null, "star"]) {
    panel.spaceIcons = { s: icon };
    for (const count of [0, 1, 12]) {
      panel.activity = new Map([["s", { count, status: "idle" }]]);
      const content = panel.row({ w, tree: "└─" }, {}, {}).children.at(-1);
      const [slot, label] = content.children;
      assert.equal(content.props.pl + slot.props.size + content.props.gap, 44);
      assert.equal(label.children[0], w.name);
      assert.equal(slot.children.length, count ? 2 : 1);
      if (count) assert.ok("absolute" in slot.children[1].props);
    }
  }
});

test("each agent's tasks go between its row and its helpers, a kept helper's under the helper", () => {
  const host = {
    ...rows, TaskReader, TaskView,
    helpersOf: () => ({ folded: false, forced: false }),
    subRow: (_t, s, o) => `helper ${s.t.address}${o.chip ? ` with ${o.chip}` : ""}`,
  };
  const { UnderSpaces } = functionsFrom(source("./agents.js"), host, ["UnderSpaces"]);
  const u = new UnderSpaces();
  u.row = (_t, a, _pl, _subs, _helpers) => `row ${a.address}`;
  const list = [agent("t1", "a"), agent("t2", "a")];
  u.all = [live("t2", "t1", "working"), live("t3", "t1", "working")];
  u.groups = bySpace(list, u.all);
  u.byAddress = new Map(list.map((a) => [a.address, a]));
  u.listed = new Map();
  u.width = 268;
  taskLists.clear();
  taskLists.set("t1", [{ text: "Build", status: "active" }]);
  taskLists.set("t2", [{ text: "Check", status: "pending" }]);
  assert.deepEqual([...u.rows({}, "a", 30)], [
    "row t1",
    "tasks of t1 at 30",
    "helper t2 with chip of t2",
    "tasks of t2 at 47",
    "helper t3",
  ]);
  taskLists.clear();
  assert.deepEqual([...u.rows({}, "a", 30)], ["row t1", "helper t2", "helper t3"]);
});

test("the sidebar reads tasks only while the agents are under their spaces", () => {
  started.length = 0;
  new UnderSpaces().start({});
  assert.deepEqual(started, [under]);
});

test("Hide Names keeps saved reconnect errors out of the machine row and tooltip", () => {
  const panel = sidebarForRows(false, {
    names: { hidden: () => true, machine: m => m && "Alias", folderNames: () => new Map() },
    window: () => null, STATS_KEY: "stats", currentStats: () => null, statsSide: () => null,
  });
  const machine = { name: "private-host", state: "unreachable" };
  Object.assign(panel, {
    arrange: () => [], section: () => [], shown: new Set(), activity: new Map(),
    machines: [machine], folded: new Set([null, machine.name]),
    reconnecting: { [machine.name]: { machine, error: "Cannot reach private-host" } },
  });
  const row = panel.grouped({}, false, []).list[1];
  const visible = el => typeof el === "string" ? el : [el.props.tooltip, ...el.children.map(visible)].join(" ");
  assert.match(visible(row), /Alias/);
  assert.doesNotMatch(visible(row), /private-host/);
});

test("agent rows drop the project suffix even when the agent works in a subdirectory", () => {
  const { labelsOf } = functionsFrom(source("agent-row.js"), { reportedTask }, ["labelsOf"]);
  const a = agent("t1", "a", { tab: "tab", space_name: "project" });
  const panes = [{ tab: a.tab, terminal: a.address, cwd: "/project/src", title: "⠹ Update docs | project" }];
  const tab = { id: a.tab, name: "1" };
  const label = () => labelsOf([a], panes, [{ tabs: [tab] }])(a).label;
  assert.equal(label(), "Update docs");
  Object.assign(tab, { named: true, name: "My work | project" });
  assert.equal(label(), tab.name);
});

test("wrapped stats increase the sidebar height by the extra logical pixels at 2x zoom", () => {
  const panel = sidebarForRows(false, {
    settings: () => ({ zoom: 2 }), names: { hidden: () => false }, machines: () => [],
    STATS_KEY: "stats", currentStats: () => ({ device: "Laptop", os: "mac" }),
    statsRow: () => "metrics", networkRow: () => "traffic", statsSide: () => null,
  });
  Object.assign(panel, {
    arrange: () => [], section: () => [{ el: "project", reveal: true }],
    shown: new Set(["a"]), machines: [], reconnecting: {},
  });
  const draw = () => panel.grouped({}, false, [{ id: "a", machine: null }]);
  const measure = height => {
    for (const row of draw().list) row.children[0].props?.on_size_change?.({ height }, { notify() {} });
    return draw().height;
  };
  const single = measure(102);
  assert.equal(measure(158) - single, 28);
  assert.equal(measure(102), single);
});
