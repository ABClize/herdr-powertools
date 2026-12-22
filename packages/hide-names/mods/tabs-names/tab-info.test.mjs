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
