// The `soler-orchestrator` MCP server. Tools only translate; the rules are in orchestrator.ts.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { join } from "node:path";
import { z } from "zod";
import { Consent } from "./consent.ts";
import { Orchestrator } from "./orchestrator.ts";
import { collapseHome, locations } from "./paths.ts";
import { Refusal } from "./refusal.ts";
import { findProjects, loadRegistry, type Project } from "./registry.ts";
import { liveSoler } from "./soler.ts";
import { readTranscript } from "./transcript.ts";

const at = locations();

/** This chat's own log. Claude Code gives its MCP servers the session ID. */
async function chat() {
  const session = process.env.CLAUDE_CODE_SESSION_ID ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(session)) throw new Refusal("This chat's log can't be found, so the user's approval can't be checked.");
  return readTranscript(join(at.claudeProjects, process.cwd().replace(/[^A-Za-z0-9]/g, "-"), `${session}.jsonl`));
}

const orchestrator = new Orchestrator({
  soler: liveSoler, consent: new Consent(chat), registryFile: at.registry, workersFile: at.workers,
  transcript: readTranscript, sleep: (ms) => Bun.sleep(ms), now: Date.now,
});

const server = new McpServer({ name: "soler-orchestrator", version: "1.0.0" });

function tool(name: string, description: string, inputSchema: z.ZodRawShape, run: (input: any) => Promise<unknown>) {
  server.registerTool(name, { description, inputSchema }, async (input: any) => {
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(await run(input ?? {})) }] };
    } catch (error) {
      const text = error instanceof Refusal ? error.message : "Something went wrong talking to Soler. Nothing is confirmed, so check with list_workers.";
      if (!(error instanceof Refusal)) console.error(error);
      return { isError: true, content: [{ type: "text" as const, text }] };
    }
  });
}

const worker = z.string().describe("A worker name from list_workers");
const userWords = z.string().optional().describe("Only after a refusal told you to ask the user: the exact words of their reply that agree");
const show = ({ id, path, nicknames, description, missing }: Project) => ({ project: id, folder: collapseHome(path), nicknames, description, ...(missing ? { missing } : {}) });

tool("list_projects", "List every project you may open.", {}, async () => ({ projects: (await loadRegistry(at.registry)).map(show) }));
tool("find_project", "Match what the user called a project. If more than one comes back, ask which they mean. Never pick for them.", { name: z.string() }, async ({ name }) => {
  const { named, projects } = findProjects(await loadRegistry(at.registry), name);
  const next = !projects.length ? "Nothing matches. Ask the user." : projects.length > 1 ? "Ask the user which one they mean."
    : named ? "Use this one, and say its name as you start." : "Only the description matches, so check with the user before starting.";
  return { matches: projects.map(show), next };
});
tool("start_worker", "Give a task to Claude in a project's own workspace. Reuses an idle worker you already have there. Write the task as clear, complete instructions, because the worker can't see this chat.", { project: z.string().describe("The project's ID from list_projects or find_project"), task: z.string(), job: z.string().describe("What it will be doing, in two to five plain words, such as \"fix the mobile menu\". The user sees this beside the worker's name") }, ({ project, task, job }) => orchestrator.startWorker(project, task, job));
tool("list_workers", "Show your workers and what state each is in.", {}, () => orchestrator.listWorkers());
tool("send_to_worker", "Send a follow-up to an idle worker.", { worker, text: z.string(), user_words: userWords }, (i) => orchestrator.sendToWorker(i.worker, i.text, i.user_words));
tool("read_worker", "Read what a worker said since its last instruction. Set wait_seconds to wait for it to finish.", { worker, wait_seconds: z.number().min(0).max(50).optional() }, (i) => orchestrator.readWorker(i.worker, i.wait_seconds));
tool("interrupt_worker", "Stop a worker's current turn.", { worker, user_words: userWords }, (i) => orchestrator.interruptWorker(i.worker, i.user_words));
tool("list_decisions", "Show permission requests, questions and plans your workers are waiting on. Tell the user what each one asks before answering any.", {}, () => orchestrator.listDecisions());
tool("answer_decision", "Pass on the user's answer to one request, after you described it and they replied.", {
  decision: z.string(),
  mode: z.string().optional().describe('"once" or "deny" for a permission, "manual" or "deny" for a plan'),
  selections: z.array(z.string()).optional().describe("For a question: the chosen option labels"),
  feedback: z.string().optional().describe("For a denied plan: what the user wants changed"),
  user_words: z.string().describe("The exact words of the user's latest message that give this answer"),
}, (i) => orchestrator.answerDecision(i.decision, i, i.user_words));
tool("close_worker", "Close the workspace of an idle worker you opened.", { worker, user_words: userWords }, (i) => orchestrator.closeWorker(i.worker, i.user_words));

await server.connect(new StdioServerTransport());
