// The Command Mode orchestrator: one ongoing Claude chat that can only use the
// `soler-orchestrator` tools. Its launch is fixed here, so a client can ask for
// the orchestrator but can't choose its folder, tools or permissions.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseTranscriptText } from "./adapters/transcript";
import { claudeProjectSlug } from "./transcript-sources";
import type { AgentEvent, OptionValue } from "./types";

export const ORCHESTRATOR_SESSION_ID = "orchestrator";
const SESSION_ID = /^[0-9a-f-]{36}$/i;

export interface OrchestratorLaunch {
  cwd: string;
  args(): string[];
  /** Remembers Claude's session ID, so the chat continues after a restart. */
  started(sessionId: unknown): void;
  history(): AgentEvent[];
  /** The model and effort to run: the last ones picked here, else the user's Claude Code settings. */
  options(): { model: string; effort: string };
  picked(id: string, value: OptionValue): void;
}

function readJson(file: string): any {
  try {
    return JSON.parse(readFileSync(file, "utf8")) ?? {};
  } catch {
    return {};
  }
}

function writeState(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

export function orchestratorLaunch(env: Record<string, string | undefined> = process.env): OrchestratorLaunch {
  const cwd = env.SOLER_ORCHESTRATOR_HOME || join(homedir(), ".config", "soler", "orchestrator");
  const mcpConfig = join(cwd, ".mcp.json");
  if (!existsSync(mcpConfig)) throw new Error("the orchestrator isn't set up; run `bun run setup` in orchestrator/");
  const file = join(cwd, "state", "session.json");
  const optionsFile = join(cwd, "state", "options.json");
  const claudeHome = env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const transcript = (id: string) => join(claudeHome, "projects", claudeProjectSlug(cwd), `${id}.jsonl`);
  const saved = (): string | undefined => {
    const id = readJson(file).sessionId;
    // Claude exits at once if asked to resume a chat whose log is gone.
    return typeof id === "string" && SESSION_ID.test(id) && existsSync(transcript(id)) ? id : undefined;
  };
  return {
    cwd,
    args() {
      const resume = saved();
      // Claude Code doesn't load CLAUDE.md for this kind of launch, and its usual
      // prompt is about coding in a terminal, so the role replaces it.
      const role = readFileSync(join(cwd, "CLAUDE.md"), "utf8").trim();
      if (!role) throw new Error("the orchestrator's CLAUDE.md is empty");
      return [
        "--system-prompt", role,
        "--strict-mcp-config", "--mcp-config", mcpConfig,
        "--setting-sources", "project",
        "--tools", "",
        "--allowedTools", "mcp__soler-orchestrator",
        "--permission-mode", "default",
        ...(resume ? ["--resume", resume] : []),
      ];
    },
    started(sessionId) {
      if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) return;
      writeState(file, { sessionId });
    },
    options() {
      const mine = readJson(join(claudeHome, "settings.json"));
      const chosen = readJson(optionsFile);
      const text = (...values: unknown[]) => values.find((value): value is string => typeof value === "string" && value !== "");
      return {
        model: text(chosen.model, mine.model)?.replace(/\[1m\]$/i, "") ?? "default",
        effort: text(chosen.effort, mine.effortLevel) ?? "high",
      };
    },
    picked(id, value) {
      if (id === "model" || id === "effort") writeState(optionsFile, { ...readJson(optionsFile), [id]: value });
    },
    history() {
      const id = saved();
      if (!id) return [];
      try {
        return parseTranscriptText("claude", readFileSync(transcript(id), "utf8")).events;
      } catch (err) {
        console.error("[agent-chat] orchestrator history unavailable", err);
        return [];
      }
    },
  };
}

/** One worker as the watcher reports it, in orchestrator/src/orchestrator.ts. */
export interface WorkerStatus { id: string; state: string; surfaceId: string; job?: string }

const TYPING_MS = 4_000;
const RESTART_MS = 5_000;

/**
 * Runs the watcher that reports on workers and passes its messages to the chat.
 * It hears when the chat is free, so it can hold news back while the user is
 * typing or being answered.
 */
export class OrchestratorNews {
  private proc?: Bun.Subprocess<"pipe", "pipe", "inherit">;
  private lastTyped = 0;
  private quiet?: boolean;
  private held: string[] = [];
  workers: WorkerStatus[] = [];
  private stopped = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly busy: () => boolean, private readonly send: (text: string) => void, private readonly show: (workers: WorkerStatus[]) => void = () => {}, private readonly script = process.env.SOLER_ORCHESTRATOR_WATCH || join(import.meta.dir, "..", "orchestrator", "src", "watch.ts")) {
    this.start();
    this.timer = setInterval(() => this.update(), 500);
  }

  typed() {
    this.lastTyped = Date.now();
    this.update();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    this.proc?.kill();
  }

  private start() {
    if (this.stopped) return;
    this.quiet = undefined;
    const proc = Bun.spawn([process.execPath, this.script], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
    this.proc = proc;
    void (async () => {
      let buffer = "";
      const decoder = new TextDecoder();
      for await (const chunk of proc.stdout) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line) this.hold(line);
      }
    })().catch((err) => console.error("[agent-chat] orchestrator news failed", err));
    proc.exited.then(() => {
      if (!this.stopped) setTimeout(() => this.start(), RESTART_MS);
    });
  }

  private hold(line: string) {
    try {
      const { text, workers } = JSON.parse(line);
      if (Array.isArray(workers)) this.show(this.workers = workers);
      if (typeof text === "string" && text) this.held.push(text);
    } catch {
      console.error("[agent-chat] unreadable orchestrator news");
    }
    this.update();
  }

  private update() {
    let quiet = !this.busy() && Date.now() - this.lastTyped > TYPING_MS;
    const next = quiet ? this.held.shift() : undefined;
    if (next) {
      this.send(next);
      quiet = false;
    }
    if (quiet === this.quiet || !this.proc || this.proc.exitCode !== null) return;
    this.quiet = quiet;
    this.proc.stdin.write(`${JSON.stringify({ quiet })}\n`);
    this.proc.stdin.flush();
  }
}
