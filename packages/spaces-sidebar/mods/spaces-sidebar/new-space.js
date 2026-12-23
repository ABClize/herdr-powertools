// The machine is fixed when the user opens the menu. Only a local target
// can use the system picker. Remote browsing runs through that machine's Core.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { closeOverlay, panes, pickFolder, props, run, shared, spaces, theme } from "herdr";
import { sh } from "./sh.js";
import * as names from "./names.js";

// Paths are positional arguments. NUL framing keeps spaces, quotes and newlines intact.
const DIRECTORY = `
case "$1" in
  '~') path=$HOME ;;
  '~/'*) path="$HOME/\${1#??}" ;;
  /*) path=$1 ;;
  *) exit 2 ;;
esac
CDPATH= cd -P "$path" 2>/dev/null || exit 3
[ -x . ] || exit 3
printf '%s\\0' "$PWD"
if [ "$2" = list ]; then
  [ -r . ] || exit 3
  for entry in ./* ./.[!.]* ./..?*; do
    if [ -d "$entry" ]; then printf '%s\\0' "\${entry#./}"; fi
  done
elif [ "$2" = project ]; then
  git rev-parse --show-toplevel 2>/dev/null || :
fi
`;

async function directory(on, path, mode) {
  const r = await sh(["-c", DIRECTORY, "sh", path, mode], { on, timeout: 15000 });
  if (r.code === 2) throw new Error("Enter an absolute path or start with ~/.");
  if (r.code !== 0) throw new Error("Folder missing or access denied.");
  const [root, ...items] = r.stdout.split("\0");
  return { root, items };
}

export default class FolderPicker {
  init(cx, spaceLocations) {
    this.spaceLocations = spaceLocations;
    const { overlay, pickSpace } = props();
    this.overlay = overlay;
    this.on = pickSpace.on ?? null;
    this.entries = [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (!this.on) {
      this.select(cx);
      return;
    }
    this.path = InputState.new({ value: "~", placeholder: "Absolute path or ~/folder" });
    this.masked = names.hidden();
    this.path.set_masked(this.masked);
    this.path.on("submit", (_e, cx) => this.browse(this.path.value(), cx));
    this.path.on("change", (_e, cx) => {
      if (this.busy && this.path.value() !== this.busy.input) this.busy = null;
      this.error = "";
      cx.notify();
    });
    this.scroll = ScrollHandle.new();
    this.browse("~", cx);
  }

  perform(cx, action) {
    if (this.busy) return;
    const request = this.busy = { input: this.path?.value() };
    const current = () => this.busy === request && this.path?.value() === request.input;
    this.error = "";
    cx.spawn(async cx => {
      try { await action(current); }
      catch (e) { if (current()) this.error = String(e?.message ?? e); }
      finally {
        if (this.busy === request) {
          this.busy = null;
          cx.notify();
        }
      }
    });
  }

  browse(path, cx) {
    this.perform(cx, async current => {
      const { root, items } = await directory(this.on, path, "list");
      if (!current()) return;
      this.current = root;
      this.entries = items.filter(Boolean).sort((a, b) => a.localeCompare(b));
      this.aliases = null;
      this.path.set_value(root);
      this.path.focus();
      this.scroll.scroll_to_item(0);
    });
  }

  select(cx) {
    this.perform(cx, async current => {
      const path = this.on ? this.path.value() : await pickFolder({ prompt: "Open Folder" });
      if (!current()) return;
      if (path == null) return closeOverlay(this.overlay);
      const git = shared("powertools.features")?.space_git !== false;
      const { root, items } = await directory(this.on, path, git ? "project" : "folder");
      if (!current()) return;
      const checkout = items[0].replace(/\n$/, "");
      const project = checkout || root;
      const folders = shared("spaces.projectFolders") ?? {};
      const candidates = spaces().filter(s => (s.machine ?? null) === this.on);
      let existing = candidates.find(s => folders[s.id] === project);
      if (!existing) {
        // During discovery an absent key doesn't mean the project is new.
        // Use the same first live terminal as the sidebar, never a stale launch folder.
        const { locations } = this.spaceLocations(candidates, panes());
        const pending = candidates.filter(s => !folders[s.id]);
        existing = pending.find(s => {
          const cwd = locations.get(s.id).cwd;
          return cwd === root || cwd === project;
        });
        // A nested checkout has its own root. Don't guess from a prefix alone.
        if (!existing && checkout && pending.some(s => locations.get(s.id).cwd?.startsWith(checkout + "/"))) {
          throw new Error("Checking project folders. Try again shortly.");
        }
      }
      closeOverlay(this.overlay);
      if (existing) run("space.select", { id: existing.id });
      else run("space.new", { machine: this.on ?? "", folder: root });
    });
  }

  close() { this.busy = null; }

  render(cx) {
    const t = theme();
    const privateMode = names.hidden();
    const error = this.error && (privateMode ? "Could not open the folder." : this.error);
    const close = () => { this.close(); closeOverlay(this.overlay); };
    const button = (id, label, action, primary = false, disabled = false) =>
      h_flex().id(id).h(30).px(11).rounded(7).flex_none().items_center().text_size(12)
        .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(disabled, el => el.opacity(0.5))
        .when(!disabled, el => el.cursor_pointer().hover(s => s.opacity(0.84)).on_click((_e, cx) => action(cx)))
        .child(label);
    const shell = v_flex().id("space-picker").track_focus(this.handle).w_full().p(16).gap(10)
      .bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); close(); } });
    if (!this.on) return shell.child(div().truncate().child(error || "Choose a folder on this computer…"))
      .when(!this.busy, el => el.child(button("again", "Choose Folder…", cx => this.select(cx))));
    // Never draw the unmasked field while a privacy change is pending.
    if (this.masked !== privateMode) {
      cx.spawn(async cx => {
        await cx.sleep(0);
        this.masked = names.hidden();
        this.path.set_masked(this.masked);
        cx.notify();
      });
      return shell.child("Updating folder view…");
    }
    const here = this.current;
    const parent = here?.slice(0, here.lastIndexOf("/")) || "/";
    const dirty = this.path.value() !== here;
    const rows = dirty ? [] : this.entries.filter(name => this.hidden || !name.startsWith("."));
    // Keep aliases stable when dot folders are toggled. Reuse them while typing.
    if (privateMode && !this.aliases) this.aliases = names.folderNames(this.entries.map(name => ({ id: name, name })));
    return shell
      .child(h_flex().gap(10).items_center()
        .child(div().font_semibold().text_size(15).child("Open Folder"))
        .child(div().flex_1().truncate().text_color(t.dim).child(names.machine(this.on)))
        .child(button("hidden", this.hidden ? "Hide dot folders" : "Show dot folders", cx => { this.hidden = !this.hidden; cx.notify(); })))
      .child(h_flex().gap(6).items_center()
        .child(button("home", "Home", cx => this.browse("~", cx), false, this.busy))
        .child(button("up", "Up", cx => this.browse(parent, cx), false, this.busy || dirty || !here || here === "/"))
        .child(Input.new(this.path).flex_1().min_w(0).h(32).px(9).bg(t.background).rounded(7).border_1().border_color(t.input))
        .child(button("go", "Go", cx => this.browse(this.path.value(), cx), false, this.busy || !dirty)))
      .child(v_flex().id("directories").h(268).rounded(8).p(4).bg(t.background)
        .track_scroll(this.scroll).overflow_y_scrollbar()
        .when(this.busy || !rows.length, el => el.child(div().p(10).text_color(t.dim).child(
          this.busy ? "Loading…" : dirty ? "Press Enter to browse this path." : "No visible subfolders")))
        .when(!this.busy, el => el.children(rows.map((name, i) =>
          h_flex().id("dir-" + i).h(29).flex_none().px(9).gap(9).items_center().rounded(6)
            .cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => this.browse((here === "/" ? "" : here) + "/" + name, cx))
            .child(svg("mods/workspace-chrome/folder.svg").size(14).text_color(t.accent))
            .child(div().flex_1().truncate().child(privateMode ? this.aliases.get(name) : name))
            .child(svg("mods/workspace-chrome/chevron-right.svg").size(12).text_color(t.dim))))))
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().truncate().text_size(11).text_color(this.error ? t.ansi1 : t.dim)
          .child(error || (privateMode ? "Names hidden · Opens the real folder" : "Enter to browse · Open Folder to select")))
        .child(button("cancel", "Cancel", close))
        .child(button("open", "Open Folder", cx => this.select(cx), true, this.busy || !this.path.value())));
  }
}
