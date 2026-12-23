// The Command Mode orchestrator: one ongoing Claude chat that can only use the
// `soler-orchestrator` tools. Its launch is fixed here, so a client can ask for
// the orchestrator but can't choose its folder, tools or permissions.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseTranscriptText } from "./adapters/transcript";
import { claudeProjectSlug } from "./transcript-sources";
import type { AgentEvent } from "./types";

export const ORCHESTRATOR_SESSION_ID = "orchestrator";
const SESSION_ID = /^[0-9a-f-]{36}$/i;

export interface OrchestratorLaunch {
  cwd: string;
  args(): string[];
  /** Remembers Claude's session ID, so the chat continues after a restart. */
  started(sessionId: unknown): void;
  history(): AgentEvent[];
}

export function orchestratorLaunch(env: Record<string, string | undefined> = process.env): OrchestratorLaunch {
  const cwd = env.SOLER_ORCHESTRATOR_HOME || join(homedir(), ".config", "soler", "orchestrator");
  const mcpConfig = join(cwd, ".mcp.json");
  if (!existsSync(mcpConfig)) throw new Error("the orchestrator isn't set up; run `bun run setup` in orchestrator/");
  const file = join(cwd, "state", "session.json");
  const transcript = (id: string) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects", claudeProjectSlug(cwd), `${id}.jsonl`);
  const saved = (): string | undefined => {
    try {
      const id = JSON.parse(readFileSync(file, "utf8")).sessionId;
      // Claude exits at once if asked to resume a chat whose log is gone.
      return typeof id === "string" && SESSION_ID.test(id) && existsSync(transcript(id)) ? id : undefined;
    } catch {
      return undefined;
    }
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
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, `${JSON.stringify({ sessionId })}\n`, { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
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
