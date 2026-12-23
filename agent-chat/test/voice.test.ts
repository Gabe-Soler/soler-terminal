// Runs the voice bridge against a stand-in helper that records what it's told and says what the test asks.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OrchestratorVoice, type VoiceStatus } from "../voice";

const root = mkdtempSync(join(tmpdir(), "agent-chat-voice-"));
const told = join(root, "told"), script = join(root, "helper.ts"), say = join(root, "say");
writeFileSync(told, ""); writeFileSync(say, "");
writeFileSync(script, `
  const fs = require("node:fs");
  fs.appendFileSync(${JSON.stringify(told)}, JSON.stringify({ env: Object.keys(process.env) }) + "\\n");
  let at = 0;
  setInterval(() => { const text = fs.readFileSync(${JSON.stringify(say)}, "utf8"); if (text.length > at) { process.stdout.write(text.slice(at)); at = text.length; } }, 10);
  for await (const line of console) fs.appendFileSync(${JSON.stringify(told)}, line + "\\n");
  fs.appendFileSync(${JSON.stringify(told)}, '"closed"\\n');
  process.exit(0);`);
const lines = () => readFileSync(told, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
const helperSays = (message: object) => appendFileSync(say, `${JSON.stringify(message)}\n`);
async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 300; i++) { if (check()) return; await Bun.sleep(10); }
  assert.fail(`timed out: ${what}`);
}

let running = false, stops = 0;
const sent: string[] = [], shown: VoiceStatus[] = [];
process.env.CMUX_SOCKET_CAPABILITY = "secret";
const voice = new OrchestratorVoice({ running: () => running, send: (text) => { sent.push(text); }, stop: () => { stops++; }, show: (s) => shown.push(s) }, [process.execPath, script]);
try {
  assert.equal(voice.status.state, "off");
  voice.event({ kind: "delta", text: "not spoken" });
  voice.on(); voice.on();
  assert.equal(voice.status.state, "loading");
  await until(() => lines().length >= 2, "helper starts");
  assert.ok(!lines()[0].env.some((name: string) => /CMUX|ANTHROPIC|CLAUDE/.test(name)), "the helper isn't given access to Soler");
  assert.deepEqual(lines()[1], { op: "mute", on: false });
  assert.equal(lines().filter((line) => line.env).length, 1, "only one helper runs");

  helperSays({ state: "hearing" });
  await until(() => voice.busy, "news waits while the user is talking");
  helperSays({ state: "listening" }); helperSays({ said: "yes, go ahead" });
  await until(() => sent.length === 1, "what was said is sent");
  assert.equal(sent[0], "yes, go ahead");
  assert.equal(stops, 0);

  for (const event of [{ kind: "user", text: "x" }, { kind: "delta", text: "On it." }, { kind: "thinking", text: "hidden" }, { kind: "tool-start", toolId: "1", name: "t" }, { kind: "done" }] as const) voice.event(event);
  await until(() => lines().length >= 6, "the reply is passed on");
  assert.deepEqual(lines().slice(2), [{ op: "reply" }, { op: "text", text: "On it." }, { op: "flush" }, { op: "end" }]);

  // Talking over a reply ends it, and the words go once it has.
  running = true;
  helperSays({ said: "wait," }); helperSays({ said: "the other one" });
  await until(() => stops === 2, "the reply is stopped");
  assert.equal(sent.length, 1);
  assert.ok(voice.busy);
  running = false;
  voice.event({ kind: "done" });
  await until(() => sent.length === 2, "sent when the reply ends");
  assert.equal(sent[1], "wait, the other one");

  // The microphone closes while muted, and while the chat is hidden.
  const mutes = () => lines().filter((line) => line.op === "mute").map((line) => line.on);
  voice.mute(true); voice.seen(false); voice.mute(false); voice.seen(true);
  await until(() => mutes().length === 5, "mute reaches the helper");
  assert.deepEqual(mutes(), [false, true, true, true, false]);

  helperSays({ problem: "No microphone was found." });
  await until(() => voice.status.problem === "No microphone was found.", "problems are shown");
  voice.off();
  assert.deepEqual({ state: voice.status.state, problem: voice.status.problem }, { state: "off", problem: undefined });
  await Bun.sleep(50);
  assert.equal(voice.status.problem, undefined, "turning it off isn't a failure");

  const missing = new OrchestratorVoice({ running: () => false, send() {}, stop() {}, show() {} }, [join(root, "missing")]);
  missing.on();
  assert.equal(missing.status.state, "off");
  assert.match(missing.status.problem!, /isn't built/);
} finally {
  voice.off();
  rmSync(root, { recursive: true, force: true });
}
