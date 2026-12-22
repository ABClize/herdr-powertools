// Adapted from Herdr 0.1.21 new-menu (Apache-2.0). Start terminals and
// agents in the configured space folder, independent of the focused shell.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared } from "herdr";
import { formatShortcut } from "./shortcut.js";
import { roleKey, roleStyle } from "./profile.js";

const ORDER = ["codex-dev", "codex-research", "codex-writer", "codex", "pi"];
const rank = agent => {
  const index = ORDER.indexOf(agent.key);
  return index < 0 ? ORDER.length : index;
};

// The shortcuts use exactly the same array as the visible rows.
export function installedAgents(agents) {
  return agents.filter(a => a.installed).sort((a, b) => rank(a) - rank(b));
}

const KNOWN = "new-menu.agents";

export function newTerminal(space, argv) {
  const args = space ? { space: space.id, folder: space.folder } : {};
  if (argv) args.argv = argv;
  run("tab.new", args);
}

function shortcut(name) {
  const k = keys().find(b => b.section === "global" && b.action === name);
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

export default class WorkspaceMenu {
  init(_props, cx) {
    const space = spaces().find(s => s.active);
    this.spaceId = space?.id;
    const machine = space?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  row(id, icon, name, action, hint = "", enabled = true) {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(enabled ? t.foreground : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected)))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }
  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    // Never mix a cached machine's agent list with another space's launch target.
    if (space?.id !== this.spaceId) return div();
    const startAgent = agent => newTerminal(space, agent.run);
    const installed = installedAgents(this.agents);
    const choices = installed.map((agent, i) => {
      const role = roleStyle(roleKey(agent.run), t, "tabs-names");
      const icon = role ? svg(role.icon).size(15).text_color(role.color)
        : agent.tint ? svg(agent.icon).size(14).text_color(t.foreground) : image(agent.icon).size(14);
      const row = this.row(agent.key, icon, role?.name ?? agent.name, () => startAgent(agent), i < 9 ? String(i + 1) : "");
      return { row, role };
    });
    const split = choices.findIndex(item => !item.role);
    const divider = split > 0 ? 11 : 0;
    return v_flex().min_h(0).w_full().h(Math.min(491, 167 + divider + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 31)).bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        closeOverlay(props().overlay);
        startAgent(agent);
      })
      .child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", () => newTerminal(space), shortcut("tab.new")))
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(choices.flatMap(({ row }, i) => divider && i === split ? [div().flex_none().h(1).mx(4).my(5).bg(t.border), row] : [row]))
        .when(!installed.length && this.agents.length > 0 && !this.failed, el => el.child(div().px(9).py(6).text_color(t.muted).child("No agents installed")))
        .when(this.failed || this.agents.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim).child(this.failed ? "Could not check installed agents" : "Checking installed agents…"))))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new")))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "new" } }), "", Boolean(space)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } }), "", Boolean(space)));
  }
}
