import { roleFor, roleStyle, activity, activityKind } from "./profile.js";
import * as alias from "./alias.js";

const base = path => (path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// Reported titles only. Never look in the terminal buffer or use prompt text.
function taskName(p, term, space, role) {
  if (!p?.program?.agent && !p?.app) return "";
  const skip = [p.terminal, p.program?.key, p.program?.name, p.app, role?.name,
    space?.name, base(space?.folder), base(p.cwd)].filter(Boolean).map(x => x.toLowerCase());
  for (const title of [term?.report?.title, p.title]) {
    if (!title || typeof title !== "string") continue;
    const s = title.replace(/^(?:\[ [!.] \] |[✋⏳✳]️?\s*)+/, "").trim();
    if (!s || /^(?:[~\\/]|[A-Za-z]:[\\/]|[^\s]+@[^\s]+:)/.test(s) || skip.includes(s.toLowerCase())) continue;
    return s;
  }
  return "";
}

// One terminal snapshot per render, also for the scroll overflow menu.
export function tabInfo(panes, terminals, space, hidden, home, theme) {
  const byAddress = new Map(terminals.map(t => [t.address, t]));
  const byTab = new Map();
  for (const p of panes) {
    if (!byTab.has(p.tab)) byTab.set(p.tab, []);
    byTab.get(p.tab).push(p);
  }
  return tab => {
    const group = byTab.get(tab.id) ?? [];
    const agents = group.filter(p => p.program?.agent || p.app);
    const lead = agents.find(p => p.focused) ?? agents[0] ?? group.find(p => p.focused) ?? group[0];
    const term = byAddress.get(lead?.terminal);
    const role = roleStyle(roleFor(lead, term), theme, "tabs-names");
    const program = lead?.program;
    const identity = role?.name || program?.name || "Terminal";
    const task = taskName(lead, term, space, role);
    const custom = (tab.named && tab.name) || lead?.name;
    const shown = value => hidden ? alias.label(value, program?.name) : value;
    const name = custom || task ? shown(custom || task) : identity;
    const cwd = lead?.cwd || space?.folder;
    const folder = hidden ? alias.path(cwd, home, space?.name) : cwd;
    // In a split keep the focused agent's identity and the most urgent pane's state.
    const error = agents.find(p => activityKind(p.status, byAddress.get(p.terminal)) === "error");
    const owner = error ?? agents.find(p => p.status === tab.status) ?? lead;
    const state = activity(error ? "error" : tab.status ?? owner?.status, byAddress.get(owner?.terminal), theme);
    const detail = task && task !== custom ? shown(task) : "";
    const summary = [identity, state.label].filter(Boolean).join(" · ");
    const tip = [...new Set([name !== identity && name, detail, summary, folder].filter(Boolean))].join("\n");
    return { name, tip, role, program, state };
  };
}
