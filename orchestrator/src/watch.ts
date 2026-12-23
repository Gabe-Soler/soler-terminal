// Runs beside the chat server, which starts it. Reads {"quiet": bool} lines and
// writes {"text": string} lines. Exits when the chat server does.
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
const EVENTS = ["Stop", "PermissionRequest", "AskUserQuestion", "ExitPlanMode", "SessionStart", "SessionEnd"].map((name) => `agent.hook.${name}`);

const at = locations();
const orchestrator = new Orchestrator({
  soler: liveSoler, consent: new Consent(async () => []), registryFile: at.registry, workersFile: at.workers,
  transcript: readTranscript, sleep: (ms) => Bun.sleep(ms), now: Date.now,
});
const watcher = new Watcher(() => orchestrator.news(), (text) => process.stdout.write(`${JSON.stringify({ text })}\n`));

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

createInterface({ input: process.stdin })
  .on("line", (line) => {
    watcher.quiet = JSON.parse(line).quiet === true;
    if (watcher.quiet && waiting) soon();
  })
  .on("close", () => { events.kill(); process.exit(0); });
check();
