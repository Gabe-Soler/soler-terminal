// A pretend Soler with one Claude per workspace, plus a clock and the user's side of the chat.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Consent } from "../src/consent.ts";
import { Orchestrator } from "../src/orchestrator.ts";
import type { FeedItem, SessionState, Soler, SolerSession } from "../src/soler.ts";
import type { Entry } from "../src/transcript.ts";

const RULE = "─".repeat(80);
export const box = (text = "") => `Claude\n${RULE}\n❯ ${text}\n${RULE}\n  manual mode on`;
export const TRUST = `${RULE}\n Trust this folder?\n ❯ No, exit\n   Yes, I trust this folder\n enter to confirm · esc to cancel`;

interface Pane { workspaceId: string; surfaceId: string; sessionId: string; state: SessionState; alive: boolean; screen: string; log: Entry[]; extraSurfaces: string[] }

export function setup() {
  const dir = mkdtempSync(join(tmpdir(), "soler-orchestrator-"));
  for (const name of ["alpha", "beta"]) mkdirSync(join(dir, name));
  const registryFile = join(dir, "projects.yaml");
  writeFileSync(registryFile, `version: 1\nprojects:\n  - id: alpha\n    path: ${dir}/alpha\n    nicknames: [my site]\n    description: First\n  - id: beta\n    path: ${dir}/beta\n    nicknames: [my site, second]\n    description: Second\n  - id: gone\n    path: ${dir}/gone\n    nicknames: []\n    description: Missing\n`);

  const world = {
    dir, registryFile, clock: 1_000_000, panes: [] as Pane[], items: [] as FeedItem[], helpers: [] as SolerSession[], chat: [] as Entry[],
    calls: [] as string[], created: [] as { cwd: string; command: string; title: string }[],
    onStart: (_pane: Pane) => {},
    onSleep: () => {},
    /** What the worker does when a message arrives. */
    onSend: (pane: Pane, text: string) => { world.log(pane, "human", text); pane.state = "working"; },
    onReply: (item: FeedItem, decision: FeedItem["decision"]) => { item.status = "resolved"; item.decision = decision; },
    log(pane: Pane, kind: Entry["kind"], text = "") { pane.log.push({ id: `e${++n}`, at: ++world.clock, kind, text }); },
    says(text: string) { world.chat.push({ id: `c${++n}`, at: ++world.clock, kind: "human", text }); },
    pane: (index = 0) => world.panes[index]!,
    finish(pane: Pane, text = "Done.") { world.log(pane, "assistant", text); pane.state = "idle"; },
    asks(pane: Pane, item: Partial<FeedItem> = {}) {
      const full: FeedItem = { requestId: `r${++n}`, sessionId: pane.sessionId, kind: "permissionRequest", status: "pending", tool: "Edit", input: "{}", ...item };
      world.items.push(full); pane.state = "needsInput"; return full;
    },
  };
  let n = 0;
  const bySession = (id: string) => { const pane = world.panes.find((p) => p.sessionId === id); if (!pane) throw new Error("no session"); return pane; };
  const reply = (requestId: string, decision: FeedItem["decision"]) => {
    world.calls.push(`reply ${requestId} ${JSON.stringify(decision)}`);
    const item = world.items.find((i) => i.requestId === requestId);
    if (item?.status === "pending") world.onReply(item, decision);
  };
  const soler: Soler = {
    async createWorkspace({ title, cwd, command }) {
      world.created.push({ title, cwd, command });
      const pane: Pane = { workspaceId: `W${++n}`, surfaceId: `S${n}`, sessionId: `claude-${n}`, state: "idle", alive: true, screen: box(), log: [], extraSurfaces: [] };
      world.panes.push(pane); world.onStart(pane);
      return { workspaceId: pane.workspaceId, surfaceId: pane.surfaceId };
    },
    async closeWorkspace(id) { world.calls.push(`close ${id}`); world.panes = world.panes.filter((p) => p.workspaceId !== id); },
    async sessions() { return world.panes.filter((p) => p.sessionId).map((p) => ({ sessionId: p.sessionId, workspaceId: p.workspaceId, surfaceId: p.surfaceId, state: p.state, alive: p.alive, lastActivity: world.clock, transcriptPath: p.sessionId })).concat(world.helpers); },
    async workspaceOf(surfaceId) { const p = world.panes.find((q) => q.surfaceId === surfaceId); return p ? { workspaceId: p.workspaceId, surfaceIds: [p.surfaceId, ...p.extraSurfaces] } : null; },
    async screen(_w, surfaceId) { return world.panes.find((p) => p.surfaceId === surfaceId)!.screen; },
    async send(id, text) { world.calls.push(`send ${id} ${text}`); world.onSend(bySession(id), text); },
    async interrupt(id) { world.calls.push(`interrupt ${id}`); world.log(bySession(id), "interrupt", "[Request interrupted by user]"); },
    async feed() { return world.items; },
    async replyPermission(id, mode) { reply(id, { mode }); },
    async replyPlan(id, mode) { reply(id, { mode }); },
    async replyQuestion(id, selections) { reply(id, { selections }); },
  };
  const make = () => new Orchestrator({
    soler, registryFile, workersFile: join(dir, "state", "workers.json"),
    consent: new Consent(async () => world.chat),
    transcript: async (path) => [...(world.panes.find((p) => p.sessionId === path)?.log ?? [])],
    sleep: async (ms) => { world.clock += ms; world.onSleep(); }, now: () => ++world.clock,
  });
  return { world, make, orchestrator: make(), sends: () => world.calls.filter((c) => c.startsWith("send")), replies: () => world.calls.filter((c) => c.startsWith("reply")) };
}
