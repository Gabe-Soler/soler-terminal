// Runs the real adapter against a fake `claude` that records how it was started.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "agent-chat-orchestrator-"));
const home = join(root, "home");
const bin = join(root, "bin");
const log = join(root, "launches.jsonl");
const SESSION = "11111111-2222-4333-8444-555555555555";
mkdirSync(home); mkdirSync(bin);
writeFileSync(join(bin, "claude"), `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("9.9.9 (Claude Code)"); process.exit(0); }
if (args.includes("--strict-mcp-config") && !args.includes("--no-session-persistence")) require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd(), key: "ANTHROPIC_API_KEY" in process.env || "ANTHROPIC_AUTH_TOKEN" in process.env }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  const out = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
  if (m.type === "control_request") return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { models: [] } } });
  out({ type: "system", subtype: "init", session_id: ${JSON.stringify(SESSION)}, model: "x", slash_commands: [] });
  out({ type: "result", subtype: "success", session_id: ${JSON.stringify(SESSION)}, num_turns: 1 });
});
`);
chmodSync(join(bin, "claude"), 0o755);
Object.assign(process.env, {
  PATH: `${bin}${delimiter}${process.env.PATH}`, SOLER_ORCHESTRATOR_HOME: home, CLAUDE_CONFIG_DIR: join(root, "claude"),
  ANTHROPIC_API_KEY: "test", ANTHROPIC_AUTH_TOKEN: "test",
});

const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 200; i++) { if (check()) return; await Bun.sleep(25); }
  throw new Error(`timed out: ${what}`);
};
const launches = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
const valueAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

try {
  const { openOrchestratorSession, sendPromptForTest } = await import("../server");
  const { orchestratorLaunch } = await import("../orchestrator");

  assert.throws(() => openOrchestratorSession(), /isn't set up/);
  writeFileSync(join(home, ".mcp.json"), "{}");
  writeFileSync(join(home, "CLAUDE.md"), "Be brief.\n");

  const sess = openOrchestratorSession();
  assert.equal(openOrchestratorSession(), sess, "there is only one orchestrator");
  assert.equal(sess.autoApprove, false);
  sendPromptForTest(sess, "hello");
  await until(() => launches().length === 1 && existsSync(join(home, "state", "session.json")), "first launch");
  const first = launches()[0];
  assert.equal(first.cwd.endsWith("/home"), true);
  assert.equal(first.key, false, "an inherited API key must not be used");
  assert.equal(valueAfter(first.args, "--system-prompt"), "Be brief.");
  assert.equal(valueAfter(first.args, "--tools"), "", "no built-in tools");
  assert.equal(valueAfter(first.args, "--allowedTools"), "mcp__soler-orchestrator");
  assert.equal(valueAfter(first.args, "--mcp-config"), join(home, ".mcp.json"));
  assert.equal(valueAfter(first.args, "--setting-sources"), "project");
  assert.equal(valueAfter(first.args, "--permission-mode"), "default");
  assert.equal(first.args.includes("--resume"), false);
  assert.equal(first.args.includes("--model"), false, "Claude Code's own default model");

  // The client can't loosen it or copy it.
  await assert.rejects(sess.adapter.setOption(sess, "permissionMode", "bypassPermissions"), /fixed/);
  await assert.rejects(Promise.resolve(sess.adapter.forkSession!(sess, { ...sess, internal: {} } as any)), /can't be copied/);

  // Without its log, resuming would fail on every message, so it starts fresh.
  assert.equal(orchestratorLaunch().args().includes("--resume"), false);
  const project = join(root, "claude", "projects", home.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${SESSION}.jsonl`), [
    { type: "user", uuid: "a", message: { role: "user", content: [{ type: "text", text: "hello" }] } },
    { type: "assistant", uuid: "b", message: { role: "assistant", content: [{ type: "text", text: "hi there" }] } },
  ].map((row) => JSON.stringify(row)).join("\n"));
  assert.equal(valueAfter(orchestratorLaunch().args(), "--resume"), SESSION);
  const shown = JSON.stringify(orchestratorLaunch().history());
  assert.match(shown, /hello/);
  assert.match(shown, /hi there/);

  // The next message after the process goes away resumes the same chat.
  sess.adapter.dispose(sess);
  sendPromptForTest(sess, "again");
  await until(() => launches().length === 2, "second launch");
  assert.equal(valueAfter(launches()[1].args, "--resume"), SESSION);
  sess.adapter.dispose(sess);
  console.log("orchestrator launch, resume and history assertions passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(0);
