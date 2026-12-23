import { roleFor, roleStyle, activity, activityKind, reportedTask } from "./profile.js";
import * as alias from "./alias.js";

const base = path => (path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// One terminal snapshot per render, also for the scroll overflow menu.
export function tabInfo(panes, terminals, space, hidden, home, theme, saved) {
  const byAddress = new Map(terminals.map(t => [t.address, t]));
  const byTab = new Map();
  for (const p of panes) {
    if (!byTab.has(p.tab)) byTab.set(p.tab, []);
    byTab.get(p.tab).push(p);
  }
  const describe = tab => {
    const group = byTab.get(tab.id) ?? [];
    const agents = group.filter(p => p.program?.agent || p.app);
    const lead = agents.find(p => p.focused) ?? agents[0] ?? group.find(p => p.focused) ?? group[0];
    const term = byAddress.get(lead?.terminal);
    const role = roleStyle(roleFor(lead, term), theme, "tabs-names");
    const program = lead?.program;
    const identity = role?.name || program?.name || "Terminal";
    const task = agents.length ? reportedTask(lead, term, space?.name, lead.cwd, saved) : "";
    const custom = lead?.name || (tab.named && tab.name);
    const shown = value => hidden ? alias.label(value, program?.name) : value;
    const cwd = lead?.cwd || space?.folder;
    const folder = hidden ? alias.path(cwd, home, space?.name) : cwd;
    const leaf = hidden ? alias.project(base(cwd)) : base(cwd);
    const shell = program?.shell && cwd ? (cwd === home ? "~" : leaf || folder) : "";
    const name = custom || task ? shown(custom || task) : shell || identity;
    // In a split keep the focused agent's identity and the most urgent pane's state.
    const error = agents.find(p => activityKind(p.status, byAddress.get(p.terminal)) === "error");
    const owner = error ?? agents.find(p => p.status === tab.status) ?? lead;
    const state = activity(error ? "error" : tab.status ?? owner?.status, byAddress.get(owner?.terminal), theme);
    const detail = task && task !== custom ? shown(task) : "";
    const summary = [identity, state.label].filter(Boolean).join(" · ");
    const tip = [...new Set([name !== identity && name, detail, summary, folder].filter(Boolean))].join("\n");
    return { name, tip, role, program, state };
  };
  // Resolve ties before overflow hides any tabs. Keep numbers stable in the overflow menu.
  const labels = new Map(), counts = new Map();
  for (const tab of space?.tabs ?? []) {
    const info = describe(tab);
    labels.set(tab.id, info);
    counts.set(info.name, (counts.get(info.name) ?? 0) + 1);
  }
  return tab => {
    const info = labels.get(tab.id) ?? describe(tab);
    if (counts.get(info.name) > 1 && tab.index != null) return { ...info, name: info.name + " · " + tab.index };
    return info;
  };
}
