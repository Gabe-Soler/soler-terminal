import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup } from "../src/cli.ts";

test("setup writes the folder once and never replaces the user's edits", async () => {
  const home = mkdtempSync(join(tmpdir(), "soler-setup-"));
  expect(await setup(home, "Sam")).toEqual(["CLAUDE.md", ".claude/settings.json", ".mcp.json", "open-chat"]);
  const role = readFileSync(join(home, "CLAUDE.md"), "utf8");
  expect(role).toContain("Sam");
  expect(role).not.toContain("{{");
  const { permissions } = JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8"));
  expect(permissions.deny).toEqual(["Edit", "Write", "Bash"]);
  expect(permissions.allow).not.toContain("mcp__soler-orchestrator__answer_decision");
  expect(statSync(join(home, "open-chat")).mode & 0o777).toBe(0o700);
  writeFileSync(join(home, "CLAUDE.md"), "mine");
  writeFileSync(join(home, ".mcp.json"), "old path");
  expect(await setup(home, "Sam")).toEqual([".mcp.json"]);
  expect(readFileSync(join(home, "CLAUDE.md"), "utf8")).toBe("mine");
});

test("the launcher survives odd folder names and says what's wrong when it can't start", async () => {
  const home = join(mkdtempSync(join(tmpdir(), "soler-setup-")), "Sam's $(touch oops) folder");
  await setup(home, "Sam");
  // Outside Soler there's no socket, so this gets as far as the check for one.
  const proc = Bun.spawn([join(home, "open-chat")], { cwd: tmpdir(), env: { PATH: "/usr/bin:/bin", HOME: tmpdir() }, stdout: "pipe", stderr: "pipe" });
  expect(await new Response(proc.stderr).text()).toBe("Run this in a terminal inside Soler.\n");
  expect(await new Response(proc.stdout).text()).toBe("");
  expect(await proc.exited).toBe(1);
});
