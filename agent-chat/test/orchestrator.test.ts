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
  if (m.type === "control_request") return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { models: JSON.parse(require("node:fs").readFileSync(${JSON.stringify(join(root, "models.json"))}, "utf8")) } } });
  out({ type: "system", subtype: "init", session_id: ${JSON.stringify(SESSION)}, model: process.env.FAKE_MODEL || "claude-opus-5-6", slash_commands: [] });
  out({ type: "result", subtype: "success", session_id: ${JSON.stringify(SESSION)}, num_turns: 1 });
});
`);
chmodSync(join(bin, "claude"), 0o755);
// As Claude Code 2.1.357 reports them: short names, plus the model each one means today.
const efforts = ["low", "medium", "high", "xhigh", "max"];
writeFileSync(join(root, "models.json"), JSON.stringify([
  { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)", supportedEffortLevels: efforts, supportsAdaptiveThinking: true },
  { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus 5.6", supportedEffortLevels: efforts, supportsAdaptiveThinking: true },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-6", displayName: "Sonnet 5.6", supportedEffortLevels: efforts, supportsAdaptiveThinking: true },
  { value: "claude-sonnet-5", resolvedModel: "claude-sonnet-5", displayName: "Sonnet 5", supportedEffortLevels: efforts, supportsAdaptiveThinking: true },
]));
mkdirSync(join(root, "claude"));
writeFileSync(join(root, "idle.ts"), "for await (const _ of console) {}");
writeFileSync(join(root, "claude", "settings.json"), JSON.stringify({ model: "opus", effortLevel: "high" }));
Object.assign(process.env, {
  SOLER_VOICE: join(root, "voice"),
  SOLER_ORCHESTRATOR_WATCH: join(root, "idle.ts"),
  PATH: `${bin}${delimiter}${process.env.PATH}`, SOLER_ORCHESTRATOR_HOME: home, CLAUDE_CONFIG_DIR: join(root, "claude"),
  ANTHROPIC_API_KEY: "test", ANTHROPIC_AUTH_TOKEN: "test",
});

const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 300; i++) { if (check()) return; await Bun.sleep(25); }
  throw new Error(`timed out: ${what}`);
};
const launches = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
const option = (sess: any, id: string) => sess.events.findLast((e: any) => e.kind === "options")?.options.find((o: any) => o.id === id);
const valueAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

try {
  const { openOrchestratorSession, orchestratorVoiceForTest, sendPromptForTest } = await import("../server");
  const { OrchestratorNews, orchestratorLaunch } = await import("../orchestrator");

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
  // What it runs is what the user's own Claude Code uses, and the picker says so.
  assert.equal(valueAfter(first.args, "--model"), "opus");
  assert.equal(valueAfter(first.args, "--effort"), "high");
  await until(() => option(sess, "model")?.value === "claude-opus-5-6", "model label");
  assert.deepEqual(option(sess, "model").choices.map((c: any) => [c.value, c.label]), [
    ["claude-opus-5-6", "Claude Opus 5.6"], ["claude-sonnet-5-6", "Claude Sonnet 5.6"], ["claude-sonnet-5", "Claude Sonnet 5"],
  ]);
  assert.equal(option(sess, "effort").value, "high");
  for (const id of ["permissionMode", "thinking", "context"]) assert.equal(option(sess, id), undefined, `${id} would have no effect`);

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

  // News waits until nobody is typing and no reply is being written, and is said once.
  const sent: string[] = [];
  const heard = join(root, "heard");
  writeFileSync(join(root, "watch.ts"), `
    let told = false;
    for await (const line of console) {
      require("node:fs").appendFileSync(${JSON.stringify(heard)}, line + "\\n");
      if (!told) { told = true; console.log(JSON.stringify({ workers: [{ id: "alpha", state: "idle", surfaceId: "S1" }] })); console.log(JSON.stringify({ text: "[Soler event]\\nalpha finished." })); }
    }
    require("node:fs").appendFileSync(${JSON.stringify(heard)}, "closed\\n");`);
  let busy = true;
  const lists: unknown[] = [];
  const news = new OrchestratorNews(() => busy, (text) => sent.push(text), (workers) => lists.push(workers), join(root, "watch.ts"));
  await until(() => existsSync(heard), "watcher hears the chat is busy");
  assert.equal(readFileSync(heard, "utf8").trim(), '{"quiet":false}');
  await Bun.sleep(700);
  assert.deepEqual(sent, [], "not while a reply is being written");
  assert.deepEqual(lists, [[{ id: "alpha", state: "idle", surfaceId: "S1" }]], "the worker list doesn't wait");
  news.typed();
  busy = false;
  await Bun.sleep(1_200);
  assert.deepEqual(sent, [], "not while the user is typing");
  await until(() => sent.length === 1, "news arrives once it's quiet");
  assert.equal(sent[0], "[Soler event]\nalpha finished.");
  await until(() => readFileSync(heard, "utf8").includes('{"quiet":true}'), "watcher hears the chat is free");
  assert.equal(sent.length, 1);
  news.stop();

  // The next message after the process goes away resumes the same chat.
  await sess.adapter.setOption(sess, "model", "claude-sonnet-5-6");
  await sess.adapter.setOption(sess, "effort", "low");
  assert.deepEqual(orchestratorLaunch().options(), { model: "claude-sonnet-5-6", effort: "low" }, "a choice outlasts a restart");
  sess.adapter.dispose(sess);
  sendPromptForTest(sess, "again");
  await until(() => launches().length === 2, "second launch");
  assert.equal(valueAfter(launches()[1].args, "--resume"), SESSION);
  assert.equal(valueAfter(launches()[1].args, "--model"), "claude-sonnet-5-6");
  // If Claude Code runs something else anyway, the picker follows it.
  await until(() => option(sess, "model")?.value === "claude-opus-5-6", "label follows the running model");
  // Voice hears where each reply starts and ends.
  const spoken = join(root, "spoken");
  writeFileSync(join(root, "voice"), `#!/bin/sh\nexec cat > '${spoken}'\n`);
  chmodSync(join(root, "voice"), 0o755);
  orchestratorVoiceForTest().on();
  sendPromptForTest(sess, "out loud");
  await until(() => existsSync(spoken) && /"reply"[^]*"end"/.test(readFileSync(spoken, "utf8")), "voice hears the whole reply");
  orchestratorVoiceForTest().off();
  sess.adapter.dispose(sess);
  console.log("orchestrator launch, resume and history assertions passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(0);
