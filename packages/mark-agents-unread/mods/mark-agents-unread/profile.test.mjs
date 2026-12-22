import test from "node:test";
import assert from "node:assert/strict";
import { profile } from "./profile.js";

test("the foreground Codex profile identifies a session started inside a shell", () => {
  for (const role of ["dev", "research", "writer"]) {
    assert.equal(profile({ argv: ["zsh"], foreground: { argv: ["/bin/codex", "--no-daemon", "-p", role] } }), role);
    assert.equal(profile({ argv: ["codex", "resume", "--profile=" + role] }), role);
    assert.equal(profile({ argv: ["codex-" + role] }), role);
  }
});

test("an explicit plain foreground command wins over stale launch metadata and prompt examples", () => {
  for (const argv of [["codex"], ["codex", "explain", "-p", "dev"], ["codex", "--", "--profile=writer"],
    ["codex", "--profile=unlisted"], ["sh", "-c", "codex -p research"], ["other", "-p", "dev"]]) {
    assert.equal(profile({ argv: ["codex-dev"], foreground: { argv } }), null);
  }
});
