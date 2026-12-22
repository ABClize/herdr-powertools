import { notify, run, shared } from "herdr";

// Resolve at activation, including when the project changes while a menu is open.
export function newTerminal(space, argv) {
  const args = {};
  if (space) {
    const folder = shared("spaces.projectFolders")?.[space.id];
    if (!folder) {
      notify({ title: "Project folder unavailable", body: "Wait for the sidebar to identify the project, then try again.", level: "warning" });
      return;
    }
    args.space = space.id;
    args.folder = folder;
  }
  if (argv) args.argv = argv;
  run("tab.new", args);
}
