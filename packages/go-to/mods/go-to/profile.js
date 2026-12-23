// Only use structured launch metadata. A prompt can contain arbitrary command examples.
export const roleNames = { dev: "Dev", research: "Research", writer: "Writer" };

// Only clean program-supplied titles. A manual name can contain a literal pipe.
export function taskTitle(title, project, cwd) {
  const text = title.replace(/^(?:\[ [!.] \] |[✋⏳✳✻✶✢✦⠁-⣿]️?\s*(?:- )?)+/u, "").trim();
  const pipe = text.lastIndexOf(" | ");
  if (pipe <= 0) return text;
  const tail = text.slice(pipe + 3);
  const folder = cwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  return tail && (tail === project || tail === folder) ? text.slice(0, pipe).trimEnd() : text;
}

// Task labels come only from agent metadata. Never inspect terminal output.
export function reportedTask(item, term, project, cwd, saved) {
  const base = cwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  const skip = [item.address, item.terminal, item.app, item.program?.key, item.program?.name,
    roleNames[roleFor(item, term)], project, base].filter(Boolean).map(x => x.toLowerCase());
  for (const raw of [term?.report?.title, item.title]) {
    if (!raw || typeof raw !== "string") continue;
    const text = taskTitle(raw, project, cwd);
    if (!text || /^(?:[~\\/]|[a-z]:[\\/]|[^\s]+@[^\s]+:|\d+$)/i.test(text) || skip.includes(text.toLowerCase())) continue;
    return text;
  }
  const last = saved?.[item.address ?? item.terminal];
  return last && last.pane === item.pane && last.created === term?.created_ms &&
    last.program === item.program?.key && (item.status === "idle" || item.status === "done") ? last.title : "";
}

// One title per live agent. Require both pane and terminal creation time for reuse.
export function rememberTasks(agents, terminals, panes, previous) {
  const next = {};
  const byAddress = new Map(terminals.map(t => [t.address, t]));
  const folders = new Map(panes.map(p => [p.pane, p.cwd]));
  for (const a of agents) {
    const t = byAddress.get(a.address);
    if (!a.pane || !t?.created_ms || t.state && t.state !== "live") continue;
    const cwd = folders.get(a.pane);
    const live = reportedTask(a, t, a.space_name, cwd);
    const title = live || reportedTask(a, t, a.space_name, cwd, previous);
    if (title) next[a.address] = { pane: a.pane, created: t.created_ms, program: a.program?.key, title, retained: !live };
  }
  return next;
}

export function roleKey(argv) {
  if (!Array.isArray(argv)) return null;
  const binary = i => String(argv[i] ?? "").split("/").pop();
  let i = 0;
  // The app launches through a login shell on some platforms.
  if (/^(zsh|bash|sh|dash|fish|ksh)$/.test(binary(0)) && /^-[il]*c$/.test(argv[1]) &&
      String(argv[2]).includes('"$@"')) i = 4;
  // Mac Herdr programs can launch the per-role wrappers directly.
  const wrapper = /^codex-(dev|research|writer)$/.exec(binary(i));
  if (wrapper) return wrapper[1];
  if (binary(i) !== "codex") return null;
  for (i += 1; i < argv.length; i++) {
    const word = argv[i];
    if (word === "--no-daemon" || word === "resume" || word === "--no-alt-screen") continue;
    const key = word === "-p" || word === "--profile" ? argv[i+1] :
      word.startsWith("--profile=") ? word.slice(10) : null;
    return Object.keys(roleNames).includes(key) ? key : null;
  }
  return null;
}

export function profile(term) {
  const args = term?.foreground?.argv;
  return roleKey(args?.length ? args : term?.argv);
}

// A foreground process can change while the terminal and its launch argv stay.
export function roleFor(pane, term) {
  if (pane?.app !== "codex" && !/^codex(?:-dev|-research|-writer)?$/.test(pane?.program?.key)) return null;
  return profile(term);
}

export function roleStyle(role, theme, mod) {
  if (!role || !Object.hasOwn(roleNames, role)) return null;
  const color = { dev: theme.ansi4, research: theme.ansi5, writer: theme.ansi2 }[role];
  return { name: roleNames[role], color, icon: `mods/${mod}/${role}.svg` };
}

// Keep the Core status for navigation. Only split a reported failure from a normal wait in the UI.
export function activityKind(status, term) {
  // Listed agents can already be idle again while a terminal still has the last error.
  if (status === "error" || (status == null && term?.status === "error") ||
      (status === "blocked" && (term?.status === "error" || term?.report?.kind === "error"))) return "error";
  return status;
}

export function statusColor(t, status) {
  switch (status) {
    case "error": return t.ansi1;
    case "blocked": return "#f0883e";
    case "working": return t.ansi4;
    case "done": return t.ansi2;
    case "idle": return t.idle ?? t.dim;
    default: return t.dim;
  }
}

export function activity(status, term, t) {
  const kind = term?.report?.kind;
  const group = activityKind(status, term);
  const color = statusColor(t, group);
  if (group === "error") return { label: "Error", mark: "!", color };
  if (group === "blocked") {
    if (kind === "question") return { label: "Needs reply", mark: "dot", color };
    if (kind === "permission") return { label: "Needs approval", mark: "!", color };
    return { label: kind === "auth" ? "Sign in" : "Needs you", mark: "!", color };
  }
  if (group === "working") return { label: "Working", mark: "spin", color };
  if (group === "done") return { label: "Done", mark: "dot", color };
  return { label: group === "idle" ? "Idle" : "", mark: null, color };
}

// A helper without a pane raises its owning row's priority without replacing that row's state.
export function failures(list, all) {
  const byId = new Map(all.filter(t => t.state === "live").map(t => [t.address, t]));
  const owners = new Map(list.map(a => [a.address, a]));
  const failed = new Set(), affected = new Set(), spaces = new Set();
  for (const [address, term] of byId) {
    const status = owners.get(address)?.status ?? term.status;
    if (activityKind(status, term) !== "error") continue;
    failed.add(address);
    const seen = new Set();
    for (let id = address; id && !seen.has(id); id = byId.get(id)?.parent) {
      seen.add(id);
      const agent = owners.get(id);
      if (agent) { affected.add(id); spaces.add(agent.space); }
    }
  }
  return { failed, affected, spaces };
}
