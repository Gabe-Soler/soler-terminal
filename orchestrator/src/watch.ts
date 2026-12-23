// Runs beside the chat server, which starts it. Reads {"quiet": bool} lines and
// writes {"text": string} for news and {"workers": [...]} for the list.
// Exits when the chat server does.
import { mkdirSync, watch } from "node:fs";
import { basename, dirname } from "node:path";
import { createInterface } from "node:readline";
import { Consent } from "./consent.ts";
import { Orchestrator } from "./orchestrator.ts";
import { locations } from "./paths.ts";
import { liveSoler } from "./soler.ts";
import { readTranscript } from "./transcript.ts";
import { Watcher } from "./watcher.ts";

/** Long enough for two workers that finish together to be reported together. */
const SETTLE_MS = 1_500;
/** Catches anything the events miss. */
const RECHECK_MS = 20_000;
const WAITING_RECHECK_MS = 4_000;
const EVENTS = [...["UserPromptSubmit", "Stop", "PermissionRequest", "AskUserQuestion", "ExitPlanMode", "SessionStart", "SessionEnd"].map((name) => `agent.hook.${name}`), "surface.closed", "workspace.closed"];

const at = locations();
const orchestrator = new Orchestrator({
  soler: liveSoler, consent: new Consent(async () => []), registryFile: at.registry, workersFile: at.workers,
  transcript: readTranscript, sleep: (ms) => Bun.sleep(ms), now: Date.now,
});
const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const watcher = new Watcher(() => orchestrator.news(), (text) => write({ text }), (workers) => write({ workers }));

let waiting = false;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function check() {
  if (running) { again = true; return; }
  running = watcher.check().then((left) => { waiting = left; }, (error) => console.error("[watch]", error instanceof Error ? error.message : error))
    .finally(() => { running = null; if (again) { again = false; check(); } });
}
function soon() {
  clearTimeout(timer);
  timer = setTimeout(check, SETTLE_MS);
}

const events = Bun.spawn([process.env.CMUX_BUNDLED_CLI_PATH || "cmux", "events", "--reconnect", "--no-heartbeat", "--no-ack", ...EVENTS.flatMap((name) => ["--name", name])], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
void (async () => { for await (const _ of events.stdout) soon(); })();
setInterval(check, RECHECK_MS);
setInterval(() => { if (watcher.waitingForUser) check(); }, WAITING_RECHECK_MS);
// The chat's own tools write this file when they start or close a worker.
mkdirSync(dirname(at.workers), { recursive: true, mode: 0o700 });
watch(dirname(at.workers), (_event, name) => { if (name === basename(at.workers)) soon(); });

createInterface({ input: process.stdin })
  .on("line", (line) => {
    watcher.quiet = JSON.parse(line).quiet === true;
    if (watcher.quiet && waiting) soon();
  })
  .on("close", () => { events.kill(); process.exit(0); });
check();
