import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup } from "../src/cli.ts";

test("setup writes the folder once and never replaces the user's edits", async () => {
  const home = mkdtempSync(join(tmpdir(), "soler-setup-"));
  expect(await setup(home, "Sam")).toEqual(["CLAUDE.md", ".claude/settings.json", ".mcp.json"]);
  const role = readFileSync(join(home, "CLAUDE.md"), "utf8");
  expect(role).toContain("Sam");
  expect(role).not.toContain("{{");
  const { permissions } = JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8"));
  expect(permissions.deny).toEqual(["Edit", "Write", "Bash"]);
  expect(permissions.allow).not.toContain("mcp__soler-orchestrator__answer_decision");
  writeFileSync(join(home, "CLAUDE.md"), "mine");
  writeFileSync(join(home, ".mcp.json"), "old path");
  expect(await setup(home, "Sam")).toEqual([".mcp.json"]);
  expect(readFileSync(join(home, "CLAUDE.md"), "utf8")).toBe("mine");
});
