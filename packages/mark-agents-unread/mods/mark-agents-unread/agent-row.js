// An agent's row and its helpers' rows, as the agents list draws them (Herdr 0.1.19's sheet-side):
// the program icon, the name, the machine, the task chip, the helpers' fold, how long since it
// changed, and the status mark, which marks an idle agent unread (unread.js). A hovered row shows
// the pin (agent-pins.js) and, for an unpinned idle agent with a pane, Close.
//
// The same file is in mark-agents-unread and spaces-sidebar (`docs/check-shared.py`): the agents
// list draws its rows with it, and the sidebar the rows it puts under each space while the layout's
// Agents option is "spaces". Change both copies together.
//
// Helper folds are kept in shared `agents.helpersFolded` ({ address: folded }), so both draw the same.

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared, setShared, layoutOptions } from "herdr";
import { activityKind, statusColor, reportedTask } from "./profile.js";
import { toggle as toggleUnread } from "./unread.js";
import * as pins from "./agent-pins.js";
import * as alias from "./alias.js";

export const HELPERS = "agents.helpersFolded";
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

// Both lists use the same host snapshot. Sorting keeps colors independent of focus and row order.
export function machineColors(t, slots) {
  const remotes = slots.map(m => m.name).filter(Boolean).sort();
  const palette = [t.ansi5, t.ansi6, t.ansi3, t.ansi13, t.ansi14];
  return name => name ? palette[Math.max(0, remotes.indexOf(name)) % palette.length] : t.ansi4 ?? t.accent;
}

// Match the agent's own pane even when a tab contains several agents.
// Decide collisions before folding groups so labels stay stable when rows move.
export function labelsOf(list, ps, sp, terms, saved) {
  const tabs = new Map(sp.flatMap(s => s.tabs).map(tab => [tab.id, tab]));
  const numbers = new Map(), panes = new Map();
  for (const p of ps) {
    const n = (numbers.get(p.tab) ?? 0) + 1;
    numbers.set(p.tab, n);
    if (p.terminal) panes.set(p.terminal, { pane: p, position: n });
  }
  const labels = new Map(), seen = new Map();
  for (const a of list) {
    const tab = tabs.get(a.tab);
    const { pane, position } = panes.get(a.address) ?? {};
    const manual = a.pane_name || pane?.name || (tab?.named && tab.name);
    const item = { ...a, title: a.title || pane?.title };
    const task = manual || reportedTask(item, terms?.get(a.address), a.space_name, pane?.cwd, saved);
    const label = task || tab?.name || a.program?.name || "";
    const more = task || (/^\d+$/.test(label) ? null : label);
    const key = JSON.stringify([a.space ?? a.space_name, more]);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    labels.set(a.address, { label, more, key, position });
  }
  return a => {
    const { label, more, key, position } = labels.get(a.address);
    if (seen.get(key) < 2) return { label, more };
    const index = tabs.get(a.tab)?.index ?? a.tab_index;
    const pane = numbers.get(a.tab) > 1 && position;
    const suffix = [index != null && "Tab " + index, pane && "Pane " + pane].filter(Boolean).join(" · ");
    return suffix ? { label, more, suffix } : { label, more: more ?? label };
  };
}

// The name a row under its space says: its detail, else the program for an automatic tab number.
export const nameUnder = ({ label, more }, a) => more ?? (/^\d+$/.test(label) ? a.program?.name || label : label);

// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
export const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

// Live sub-agents of `addr`, depth first, each with the tree lines in front of it. `all`: terminals().
export function tree(all, addr, lead = []) {
  const kids = all.filter((k) => k.parent === addr && k.state === "live");
  return kids.flatMap((k, i) => {
    const last = i === kids.length - 1;
    return [
      { t: k, lines: [...lead, last ? "└" : "├"] },
      ...tree(all, k.address, [...lead, last ? "" : "│"]),
    ];
  });
}

export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
export function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// Sheet-side's mark. compact: a ! for blocked where a header already says "Needs you".
// Every other state sits in a 14 px slot: a spinner, an idle ring, a done dot.
export function status(t, a, compact = false) {
  const kind = a.failed ? "error" : a.status;
  const color = statusColor(t, kind);
  if (kind === "error" || kind === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(color + "26").text_color(color).text_size(10.5).font_semibold().child(compact ? "!" : kind === "error" ? "Error" : "Waiting");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (a.status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(color).spin(900));
  const dot = div().size(7).rounded_full();
  if (a.status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return a.status === "done" ? slot.child(dot.bg(color)) : slot;
}

// Agent address -> helpers folded (true) or shown (false), as the person last chose (as sheet-side).
// Read fresh each time: another copy, or the other mod, may have changed it.
export function helperChoices() {
  const value = shared(HELPERS);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
export const saveHelperChoices = (choices) => setShared(HELPERS, choices);

// Whether an agent's helpers are folded: as the person chose, else as the layout's Helpers option
// says. A helper that needs you always shows (`forced`).
export function helpersOf(a, subs, listed, choices = helperChoices()) {
  const forced = subs.some((s) => kidStatus(s.t, listed) === "blocked");
  return { forced, folded: subs.length > 0 && (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced };
}

const toggleHelpers = (a, folded) => (_e, cx) => {
  cx.stop_propagation();
  saveHelperChoices({ ...helperChoices(), [a.address]: !folded });
  cx.notify();
};

// The fold chevron; folded, the count too, colored by the most urgent one. Forced open by a
// blocked helper, it is only a sign.
function fold(t, a, subs, { folded, forced }, listed) {
  const sts = subs.map((s) => kidStatus(s.t, listed));
  const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
  return h_flex()
    .id(`fold-${a.address}`)
    .gap(2)
    .flex_none()
    .items_center()
    .text_size(11.5)
    .text_color(folded ? (statusColor(t, top)) : t.dim)
    .when(!forced, (el) => el
      .h(18)
      .px(3)
      .rounded(4)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(folded ? "Show helpers" : "Hide helpers")
      .on_click(toggleHelpers(a, folded)))
    .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none())
    .when(folded, (el) => el.child(String(subs.length)));
}

const NO_HELPERS = { folded: false, forced: false };

function helperName(k, hidden) {
  const name = k.name || k.template;
  return name ? (hidden ? alias.label(name, k.program?.name) : name) : k.program?.name || (hidden ? "Helper" : k.address);
}

// An agent's row. `a`: the agent as drawn (pins.drawn(), an unread one's status "done" with
// `unread`). `o`:
//   name, more?, full?   what it says; `full` adds "· more" after the name (a row with no space above)
//   machine?, tip?       the machine it is on and the tooltip, as drawn (made up while names are hidden)
//   when?, now           when it last changed (ms; 0: unknown)
//   hovered, setHovered  whether the pointer is on it, and how the caller keeps that
//   onMenu               opens its right-click menu
//   subs?, helpers?, listed   its helpers (tree()), their fold (helpersOf()), address -> status
//   chip?                the task count (the agents list's tasks.js)
//   unified?             emphasize waiting and finished agents in the spaces tree
//   compactMark?         the mark's "!" in place of "Needs you"
//   pl?, h?              its left padding and height: 8 and 30 in the list
export function agentRow(t, a, o) {
  const { name, more = null, full = false, machine = null, tip = "", when = 0, now = Date.now(), hovered = false,
    setHovered = () => {}, onMenu = () => {}, subs = [], helpers = NO_HELPERS, listed = new Map(), chip = null,
    compactMark = false, unified = false, pl = 8, h = 30 } = o;
  const twoLines = o.subtitle != null;
  const ink = o.machineInk ?? t.muted;
  const badge = machine && div().min_w(0).max_w(twoLines ? 88 : 64).px(5).rounded(4).truncate()
    .text_size(10).font_medium().bg(ink + "20").text_color(ink).child(machine);
  const pic = icon(a.program, 15, o.accent ?? t.foreground);
  const idle = a.status === "idle" && !a.focused;
  const isPinned = a.pinned;
  const pin = div()
    .id(`pin-${a.address}`)
    .flex_none()
    .p(2)
    .rounded(4)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(isPinned ? "Unpin" : "Pin to the top")
    .on_click((_e, cx) => {
      cx.stop_propagation();
      pins.toggle(a);
      // The row moves away from under the pointer, and no hover-out comes.
      setHovered(null);
      cx.notify();
    })
    .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
  // Closing the pane ends the terminal. Offer it only for unpinned agents shown as idle.
  const closable = !isPinned && a.status === "idle" && Boolean(a.pane);
  const close = div()
    .id(`close-${a.address}`)
    .flex_none()
    .p(2)
    .rounded(4)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip("Close")
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("pane.close", { pane: a.pane });
      setHovered(null);
      cx.notify();
    })
    .child(svg("mods/pane/close.svg").size(13));
  // The ring of an idle agent marks it unread; the dot of a marked one, read again.
  // A wider target than the dot, in the same room: the mark's 14 px slot.
  const dot = status(t, a, compactMark);
  const mark = a.unread || a.status === "idle"
    ? h_flex()
      .id(`mark-${a.address}`)
      .size(20)
      .mx(-3)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(10)
      .cursor_pointer()
      .hover((s) => s.bg(t.done + "40"))
      .tooltip(a.unread ? "Mark as read" : "Mark as unread")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        toggleUnread(a.address);
      })
      .child(dot)
    : dot;
  return h_flex()
    .id(`ag-${a.address}`)
    .h(h)
    .pl(pl)
    .pr(8)
    .gap(7)
    .rounded(7)
    .flex_none()
    .items_center()
    .when(a.focused, el => el.bg(t.accent + "20"))
    .when(!a.focused, el => el.hover(s => s.bg(t.hover)))
    .cursor_pointer()
    .tooltip(tip)
    .on_hover((on, cx) => {
      if (on) setHovered(a.address);
      else if (hovered) setHovered(null);
      cx.notify();
    })
    .on_click(() => run("pane.focus", { pane: a.pane }))
    .on_mouse_down("right", () => onMenu(a))
    // The icon folds the helpers too, unless one needs you.
    .when(Boolean(pic), (el) => el.child(div().id(`agent-fold-${a.address}`).flex_none()
      .when(subs.length > 0 && !helpers.forced, (el) => el.on_click(toggleHelpers(a, helpers.folded))).child(pic)))
    .child(twoLines ? v_flex().flex_1().min_w(0).gap(2)
      .child(div().truncate().text_size(13).font_medium().text_color(idle && !a.focused ? t.muted : t.foreground).child(name))
      .child(h_flex().min_w(0).items_center().gap(5)
        .when(Boolean(badge), el => el.child(badge))
        .when(Boolean(o.subtitle), el => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(o.subtitle))))
      : h_flex().flex_1().min_w(0).items_center().gap(5)
      .child(div().min_w(0).max_w(full && more ? 112 : 200).truncate().text_color(idle ? t.muted : t.foreground)
        .when(unified && a.status === "done", (el) => el.font_semibold()).child(name))
      .when(full && Boolean(more), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${more}`))))
    .when(!twoLines && Boolean(badge), el => el.child(badge))
    .when(Boolean(chip), (el) => el.child(chip))
    .when(subs.length > 0, (el) => el.child(fold(t, a, subs, helpers, listed)))
    .when(hovered, (el) => el.child(pin))
    .when(hovered && closable, (el) => el.child(close))
    .when(!hovered && Boolean(when), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration(now - when))))
    .child(mark);
}

// A helper's row, under its agent. `s`: one of tree()'s. `o`: { listed, shown (the address an agent
// block shows), hidden (names), chip?, compact? (the mark's "!"), pl? (28 in the list) }.
// A click focuses a kept helper and peeks at any other.
export function subRow(t, s, o) {
  const { listed, shown = null, hidden = false, chip = null, compact = false, unified = false, pl = 28 } = o;
  const k = s.t;
  const st = kidStatus(k, listed);
  const pic = icon(k.program, 14, t.foreground);
  const on = k.address === shown;
  return h_flex()
    .id(`sub-${k.address}`)
    .pl(pl)
    .pr(8)
    .rounded(7)
    .h(26)
    .flex_none()
    .items_center()
    .when(on, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .cursor_pointer()
    .on_click(() => (listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : run("terminal.peek", { terminal: k.address })))
    .children(s.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
      .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
      .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
    .when(Boolean(pic), (el) => el.child(div().mr(8).child(pic)))
    .child(div().flex_1().truncate().text_color(on || (unified && (st === "blocked" || st === "done")) ? t.foreground : t.muted)
      .when(unified && st === "done", (el) => el.font_semibold()).child(helperName(k, hidden)))
    .when(Boolean(chip), (el) => el.child(chip))
    .child(status(t, { status: activityKind(st, k) }, compact));
}
