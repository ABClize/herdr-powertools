import test from "node:test";
import { reportedTask } from "./profile.js";
import assert from "node:assert/strict";
import { functionsFrom } from "../../../../docs/tests/mod-view.mjs";

const source = new URL("./agent-row.js", import.meta.url);

test("labels name a tab someone named, and tell apart rows of one space that would read the same", () => {
  const { labelsOf, nameUnder } = functionsFrom(source, { reportedTask }, ["labelsOf", "nameUnder"]);
  const sp = [{ id: "s", tabs: [{ id: "x", name: "fix login", named: true }, { id: "y", name: "2", named: false }, { id: "z", name: "3", named: false }] }];
  const list = [
    { address: "t1", tab: "x", space_name: "api", program: { name: "Claude" } },
    { address: "t2", tab: "y", space_name: "api", program: { name: "Codex" } },
    { address: "t3", tab: "z", space_name: "api", program: { name: "OMP" } },
  ];
  const labelOf = labelsOf(list, [], sp);
  assert.deepEqual({ ...labelOf(list[0]) }, { label: "fix login", more: "fix login" });
  // Two automatic numbers in one space: each keeps its own, and under its space reads as its program.
  assert.deepEqual({ ...labelOf(list[1]) }, { label: "2", more: "2" });
  assert.equal(nameUnder({ label: "2", more: null }, list[1]), "Codex");
  assert.equal(nameUnder(labelOf(list[0]), list[0]), "fix login");
});

test("helper folds: the person's choice, else the layout's Helpers option, and a blocked helper always shows", () => {
  let option = "show";
  const { helpersOf } = functionsFrom(source, { layoutOptions: () => ({ helpers: option }) }, ["helpersOf", "kidStatus"]);
  const a = { address: "t1" };
  const subs = [{ t: { address: "t2", status: "working" } }];
  const listed = new Map();
  assert.deepEqual({ ...helpersOf(a, subs, listed, {}) }, { forced: false, folded: false });
  option = "folded";
  assert.deepEqual({ ...helpersOf(a, subs, listed, {}) }, { forced: false, folded: true });
  assert.deepEqual({ ...helpersOf(a, subs, listed, { t1: false }) }, { forced: false, folded: false });
  assert.deepEqual({ ...helpersOf(a, [], listed, { t1: true }) }, { forced: false, folded: false });
  const blocked = [{ t: { address: "t2", status: "error" } }];
  assert.deepEqual({ ...helpersOf(a, blocked, listed, { t1: true }) }, { forced: true, folded: false });
});

test("a split keeps the manual tab label and distinguishes its two panes", () => {
  const { labelsOf } = functionsFrom(source, { reportedTask }, ["labelsOf"]);
  const spaces = [{ tabs: [{ id: "t", name: "Review", named: true, index: 2 }] }];
  const agents = ["t1", "t2"].map(address => ({ address, tab: "t", title: "Read files", space: "s" }));
  const label = labelsOf(agents, agents.map(a => ({ terminal: a.address, tab: a.tab })), spaces);
  assert.equal(label(agents[0]).label, "Review");
  assert.equal(label(agents[0]).suffix, "Tab 2 · Pane 1");
  assert.equal(label(agents[1]).suffix, "Tab 2 · Pane 2");
});

test("a task keeps its machine badge when it has no other subtitle", () => {
  const element = () => {
    const data = { kids: [] };
    const el = new Proxy(data, { get: (obj, key) => key in obj ? obj[key] : (a, b) => {
      if (key === "when" && a) b(el);
      if (key === "child") obj.kids.push(a);
      if (key === "text_color") obj.ink = a;
      return el;
    } });
    return el;
  };
  const { agentRow } = functionsFrom(source, {
    div: element, h_flex: element, v_flex: element, svg: element, statusColor: () => "gray",
  }, ["agentRow"]);
  const row = agentRow({}, { address: "box/t1", status: "idle" },
    { name: "Review", subtitle: "", machine: "Alias", machineInk: "violet" });
  const labels = el => el.kids.flatMap(x => typeof x === "string" ? [[x, el.ink]] : labels(x));
  assert.deepEqual(labels(row).filter(([s]) => s === "Alias"), [["Alias", "violet"]]);
});
