// Modified from Herdr's `workspace-status` mod (version 0.1.19, Apache-2.0): see NOTICE at the
// repository root. Changes, each marked "names:": aliases for machine alerts and clickable agent groups
// while shared `names.hidden` is on (alias.js), the command `hide-names.toggle` that turns it on
// and off, turning it off when the app has started again since it was turned on, and no top
// border: the row sits under the Power Tools layout's rounded sheet, on the window's `chrome`.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, notify, layoutOptions, terminals, agents, focused, theme, run, window, keys, shared, setShared, nextCommand, exec, checking } from "herdr";
import { importFeatures, followBlocks } from "./feature-blocks.js";
import { byAttention, nextAttention, agentAction } from "./attention.js";
import { formatShortcut } from "./shortcut.js";
import { roleFor, roleStyle, activityKind, statusColor } from "./profile.js";
import * as alias from "./alias.js";

// names: the Herdr app's own process (its id and when it started), read through the parent of a
// program it runs. Its executable is called Herdr on macOS.
const BOOT = 'ps -o comm= -p "$PPID"; echo "$PPID $(ps -o lstart= -p "$PPID")"';

export default class WorkspaceStatus extends View {
  // names: the toggle, and the start check.
  init(_props, cx) {
    if (checking()) return;
    // names: only the Power Tools layout delegates its optional blocks to this row.
    this.doneCycle = {};
    cx.timer.every(30000, cx => { if (this.activeGroups && window()?.visible) cx.notify(); });
    this.manageFeatures = props()?.manageFeatures === true;
    if (this.manageFeatures && shared("powertools.features") == null) cx.spawn(async cx => {
      try { await importFeatures(); }
      catch { notify({ title: "Could not import Power Tools preferences", body: "Check settings.json and reopen the layout.", level: "warning" }); }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") setShared("names.hidden", shared("names.hidden") !== true);
        cx.notify();
      }
    });
    // Names hidden in an earlier run of the app are shown again: the mode is for a screenshot.
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", BOOT], { timeout: 5000 });
        const [comm, id] = r.stdout.trim().split("\n").map((l) => l.trim());
        if (r.code !== 0 || !/(^|\/)Herdr$/i.test(comm ?? "") || !id) return;
        const boot = id.replace(/\s+/g, " ");
        if (shared("names.boot") === boot) return;
        if (shared("names.hidden") === true) setShared("names.hidden", false);
        setShared("names.boot", boot);
      } catch { /* no ps: the flag stays as it is */ }
    });
  }

  hint() {
    const b = keys().find(k => k.section === "global" && k.action === "app.palette");
    const key = formatShortcut(b?.keys, window()?.platform === "macos");
    return key ? `Command Palette · ${key}` : "Command Palette";
  }

  attention() {
    const all = terminals();
    const live = new Map(all.filter(t => t.state === "live").map(t => [t.address, t]));
    const core = agents();
    const projects = new Map(core.filter(a => a.space_name).map(a => [a.space, a.space_name]));
    return byAttention(core, all, shared("agents.unread") ?? {}).map(a => {
      const term = live.get(a.address);
      const group = activityKind(a.status, term);
      return { ...a, term, group, space_name: a.space_name || projects.get(a.space) };
    });
  }

  jump(status) {
    // Re-read at click time: a waiting task may have finished since the last frame.
    const group = this.attention().filter(a => a.group === status);
    if (!group.length) return;
    const here = focused()?.terminal;
    const target = status === "done"
      ? nextAttention(group, here, this.doneCycle)
      : group[(group.findIndex(a => a.address === here) + 1) % group.length];
    if (target) run(...agentAction(target));
  }

  preview(t, text, group, hidden) {
    const now = Date.now();
    const clean = s => String(s || "").replace(/\s+/g, " ").trim().slice(0, 36);
    const lines = group.slice(0, 8).map(a => {
      const role = roleStyle(roleFor(a.helper ? a.term : a, a.term), t, "hide-names")?.name;
      const name = role || (hidden ? "Agent" : clean(a.program?.name || a.app || a.term?.app) || "Agent");
      const project = a.space_name && (hidden ? alias.project(a.space_name) : clean(a.space_name));
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      const device = machine && (hidden ? alias.machine(machine) : clean(machine));
      const min = a.since > 0 ? Math.max(0, Math.floor((now - a.since) / 60000)) : null;
      const age = min == null ? "—" : min < 1 ? "<1m" : min < 60 ? `${min}m` :
        min < 1440 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${Math.floor(min / 1440)}d`;
      return [name, project, device, age].filter(Boolean).join("  ·  ");
    });
    if (group.length > lines.length) lines.push(`+${group.length - lines.length} more`);
    return [text, ...lines, "Click to jump to the next agent"].join("\n");
  }

  badge(t, status, text, group, hidden) {
    const color = statusColor(t, status);
    return h_flex().id(`status-${status}`).h(22).px(6).gap(6).items_center().rounded(5)
      .min_w(0).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(this.preview(t, text, group, hidden)).on_click(() => this.jump(status))
      .child(div().size(7).rounded_full().flex_none().bg(color))
      .child(div().min_w(0).truncate().child(`${group.length} ${text}`));
  }

  render(cx) {
    if (this.manageFeatures) followBlocks(this, cx);
    const t = theme();
    const list = this.attention();
    const groups = [["error", "Error"], ["blocked", "Waiting"], ["working", "Working"], ["done", "Done"]];
    this.activeGroups = list.some(a => a.group !== "idle");
    const hidden = shared("names.hidden") === true;
    const alerts = (shared("spaces.connectionAlerts") ?? []).map(({ name, login, reason }) => {
      const label = `${hidden ? alias.machine(name) : name} ${login ? "Needs login" : "Offline"}`;
      return { label, tip: `${label} · ${reason || (login ? "Sign-in required" : "Core unreachable")}` };
    });
    const row = h_flex().size_full().min_w(0).overflow_hidden().px(8).gap(4).items_center()
      .bg(t.chrome).text_size(11.8).text_color(t.muted);
    if (alerts.length) {
      row.child(h_flex().id("status-offline").min_w(0).max_w(205).px(6).gap(6).items_center()
        .text_color(t.ansi1).h(22).rounded(5).cursor_pointer().hover(s => s.bg(t.hover))
        .tooltip([...alerts.map(a => a.tip), "Open Settings → Machines"].join("\n"))
        .on_click(() => run("app.settings", { section: "machines" }))
        .child(div().flex_none().child("⚠"))
        .child(div().min_w(0).truncate().child(alerts[0].label))
        .when(alerts.length > 1, el => el.child(div().flex_none().child(`+${alerts.length - 1}`))));
    }
    for (const [status, text] of groups) {
      const group = list.filter(a => a.group === status);
      if (group.length) row.child(this.badge(t, status, text, group, hidden));
    }
    return row.child(div().flex_1())
      .child(h_flex().id("palette").size(24).flex_none().items_center().justify_center()
        .rounded(5).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip(this.hint()).on_click(() => run("app.palette"))
        .child(svg("mods/terminals-bar/command.svg").size(15)));
  }
}
