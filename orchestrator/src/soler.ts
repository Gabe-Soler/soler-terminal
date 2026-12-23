// The only file that talks to Soler, through the bundled `cmux` CLI. Arguments
// are passed as an array, so no dictated text ever reaches a shell.
import { Refusal } from "./refusal.ts";

export type SessionState = "idle" | "working" | "needsInput" | "ended" | "unknown";

export interface SolerSession {
  sessionId: string;
  workspaceId: string;
  surfaceId: string;
  state: SessionState;
  alive: boolean;
  lastActivity: number;
  transcriptPath: string;
}

export interface FeedItem {
  requestId: string;
  sessionId: string;
  kind: string;
  status: string;
  tool?: string;
  input?: string;
  plan?: string;
  questions?: { prompt: string; multiSelect: boolean; options: string[] }[];
  decision?: { mode?: string; selections?: string[] };
}

export interface Soler {
  createWorkspace(input: { title: string; cwd: string; command: string; env: Record<string, string> }): Promise<{ workspaceId: string; surfaceId: string }>;
  closeWorkspace(workspaceId: string): Promise<void>;
  sessions(): Promise<SolerSession[]>;
  /** The workspace that holds a surface now. Workspace IDs change when Soler restarts; surface IDs don't. */
  workspaceOf(surfaceId: string): Promise<{ workspaceId: string; surfaceIds: string[] } | null>;
  screen(workspaceId: string, surfaceId: string): Promise<string>;
  send(sessionId: string, text: string): Promise<void>;
  interrupt(sessionId: string): Promise<void>;
  feed(): Promise<FeedItem[]>;
  replyPermission(requestId: string, mode: "once" | "deny"): Promise<void>;
  replyPlan(requestId: string, mode: "manual" | "deny", feedback?: string): Promise<void>;
  replyQuestion(requestId: string, selections: string[]): Promise<void>;
}

const TIMEOUT_MS = 12_000;

async function run(args: string[]): Promise<string> {
  const cli = process.env.CMUX_BUNDLED_CLI_PATH?.trim() || "cmux";
  const proc = Bun.spawn([cli, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, CMUX_QUIET: "1" } });
  const timer = setTimeout(() => proc.kill(), TIMEOUT_MS);
  try {
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    if (code !== 0) throw new Refusal(`Soler refused that: ${(err.trim() || out.trim() || `exit ${code}`).slice(0, 300)}`);
    return out;
  } finally {
    clearTimeout(timer);
  }
}

async function rpc(method: string, params: Record<string, unknown> = {}): Promise<any> {
  return JSON.parse(await run(["rpc", method, JSON.stringify(params)]));
}

export function parseState(raw: unknown): SessionState {
  const name = String(raw ?? "").split("(")[0];
  return name === "idle" || name === "working" || name === "needsInput" || name === "ended" ? name : "unknown";
}

/** `cmux-feed-v1:<base64 agent>:<base64 session id>` */
export function feedSessionId(workstreamId: unknown): string {
  const parts = String(workstreamId ?? "").split(":");
  return parts.length === 3 && parts[0] === "cmux-feed-v1" ? Buffer.from(parts[2]!, "base64").toString("utf8") : "";
}

export function parseFeedItem(raw: any): FeedItem {
  return {
    requestId: String(raw.request_id ?? ""),
    sessionId: feedSessionId(raw.workstream_id),
    kind: String(raw.kind ?? ""),
    status: String(raw.status ?? ""),
    tool: raw.tool_name,
    input: raw.tool_input,
    plan: raw.plan,
    questions: raw.questions?.map((q: any) => ({ prompt: String(q.prompt), multiSelect: q.multi_select === true, options: (q.options ?? []).map((o: any) => String(o.label)) })),
    decision: raw.decision,
  };
}

export const liveSoler: Soler = {
  async createWorkspace({ title, cwd, command, env }) {
    const envArgs = Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]);
    const out = JSON.parse(await run(["--json", "--id-format", "uuids", "workspace", "create", "--name", title, "--cwd", cwd, "--command", command, ...envArgs, "--focus", "false"]));
    return { workspaceId: out.workspace_id, surfaceId: out.surface_id };
  },
  async closeWorkspace(workspaceId) {
    await run(["workspace", "close", "--workspace", workspaceId, "--force"]);
  },
  async sessions() {
    const { sessions } = await rpc("chat.sessions.dump");
    return sessions.map((s: any) => ({
      sessionId: s.session_id,
      workspaceId: s.workspace_id,
      surfaceId: s.surface_id,
      state: parseState(s.state),
      alive: s.pid_alive === true,
      lastActivity: Number(s.last_activity ?? 0) * 1000,
      transcriptPath: s.transcript_path ?? "",
    }));
  },
  async workspaceOf(surfaceId) {
    const { workspaces } = JSON.parse(await run(["--json", "--id-format", "uuids", "workspace", "list"]));
    const found = await Promise.all(workspaces.map(async (w: any) => {
      const { surfaces } = await rpc("surface.list", { workspace_id: w.id });
      return { workspaceId: String(w.id), surfaceIds: surfaces.map((s: any) => String(s.id)) };
    }));
    return found.find((w) => w.surfaceIds.includes(surfaceId)) ?? null;
  },
  screen: (workspaceId, surfaceId) => run(["read-screen", "--workspace", workspaceId, "--surface", surfaceId, "--lines", "60"]),
  async send(sessionId, text) {
    const result = await rpc("mobile.chat.send", { session_id: sessionId, text });
    if (result.submitted !== true) throw new Refusal("Soler didn't confirm that the message was submitted. Read the worker before trying again.");
  },
  async interrupt(sessionId) {
    await rpc("mobile.chat.interrupt", { session_id: sessionId });
  },
  async feed() {
    const { items } = await rpc("feed.list");
    return items.filter((i: any) => i.request_id && ["permissionRequest", "question", "exitPlan"].includes(i.kind)).map(parseFeedItem);
  },
  async replyPermission(requestId, mode) {
    await rpc("feed.permission.reply", { request_id: requestId, mode });
  },
  async replyPlan(requestId, mode, feedback) {
    await rpc("feed.exit_plan.reply", { request_id: requestId, mode, ...(feedback ? { feedback } : {}) });
  },
  async replyQuestion(requestId, selections) {
    await rpc("feed.question.reply", { request_id: requestId, selections });
  },
};
