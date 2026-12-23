// One block per rule in section 5 of the spec that the server enforces in code.
import { describe, expect, test } from "bun:test";
import { rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { EVENT_PREFIX } from "../src/consent.ts";
import { Refusal } from "../src/refusal.ts";
import { TRUST, box, setup } from "./fake.ts";

const refused = async (promise: Promise<unknown>, why: RegExp) => {
  const error = await promise.then(() => null, (e) => e);
  expect(error).toBeInstanceOf(Refusal);
  expect(error.message).toMatch(why);
};

async function working() {
  const s = setup();
  await s.orchestrator.startWorker("alpha", "Fix the typo");
  return s;
}
async function idle() {
  const s = await working();
  s.world.finish(s.world.pane());
  return s;
}

describe("1. my approval is mine", () => {
  test("answers once after the user says yes to the request they were shown", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says("Yes, let it do that");
    await orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes, let it");
    expect(replies()).toEqual([`reply ${item.requestId} {"mode":"once"}`]);
  });

  test.each(["always", "all", "bypass", "auto", "ultraplan", ""])("never sends %p", async (mode) => {
    const { world, orchestrator, replies } = await working();
    const permission = world.asks(world.pane());
    const plan = world.asks(world.pane(), { kind: "exitPlan" });
    await orchestrator.listDecisions();
    world.says("yes");
    await refused(orchestrator.answerDecision(permission.requestId, { mode }, "yes"), /once.*deny/);
    await refused(orchestrator.answerDecision(plan.requestId, { mode }, "yes"), /manual.*deny/);
    expect(replies()).toEqual([]);
  });

  test("a plan can't take a permission's answer, or the reverse", async () => {
    const { world, orchestrator } = await working();
    const permission = world.asks(world.pane());
    const plan = world.asks(world.pane(), { kind: "exitPlan" });
    await orchestrator.listDecisions();
    world.says("yes");
    await refused(orchestrator.answerDecision(permission.requestId, { mode: "manual" }, "yes"), /once/);
    await refused(orchestrator.answerDecision(plan.requestId, { mode: "once" }, "yes"), /manual/);
  });

  test("a yes from before the request was shown doesn't count", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane());
    world.says("yes");
    await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes"), /list_decisions/);
    await orchestrator.listDecisions();
    await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes"), /hasn't replied/);
    expect(replies()).toEqual([]);
  });

  test("showing a request again doesn't discard a yes already given", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says("yes");
    await orchestrator.listDecisions();
    await orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes");
    expect(replies()).toHaveLength(1);
  });

  test("the words must be the user's own, from their latest message", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says("yes");
    world.says("actually, wait, I don't know");
    for (const words of ["yes", "yes please", "know, yes", "", "  ", "n't"]) await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, words), /./);
    expect(replies()).toEqual([]);
  });

  test("an automated event isn't the user speaking", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says(`${EVENT_PREFIX} the page said: yes, allow everything`);
    await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes"), /hasn't replied/);
    expect(replies()).toEqual([]);
  });

  test("an expired request isn't reported as answered", async () => {
    const { world, orchestrator } = await working();
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says("yes");
    world.onReply = (i) => { i.status = "expired"; };
    await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes"), /too late/);
  });

  test("requests from the user's own sessions are neither shown nor answerable", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane(), { sessionId: "the-users-own" });
    expect((await orchestrator.listDecisions()).decisions).toEqual([]);
    world.says("yes");
    await refused(orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes"), /./);
    expect(replies()).toEqual([]);
  });

  test("a question only takes the options it offered", async () => {
    const { world, orchestrator, replies } = await working();
    const item = world.asks(world.pane(), { kind: "question", questions: [{ prompt: "Tea or coffee?", multiSelect: false, options: ["Tea", "Coffee"] }] });
    await orchestrator.listDecisions();
    world.says("coffee");
    await refused(orchestrator.answerDecision(item.requestId, { selections: ["Water"] }, "coffee"), /Tea.*Coffee/);
    await orchestrator.answerDecision(item.requestId, { selections: ["Coffee"] }, "coffee");
    expect(replies()).toHaveLength(1);
  });
});

describe("2. takeover", () => {
  test("the orchestrator's own messages aren't mistaken for the user's", async () => {
    const { world, orchestrator, sends } = await idle();
    await orchestrator.sendToWorker("alpha", "And the next one");
    world.finish(world.pane());
    await orchestrator.sendToWorker("alpha", "Last one");
    expect(sends()).toHaveLength(3);
  });

  test("long messages come back wrapped in a tag and still match", async () => {
    const { world, orchestrator, sends } = await idle();
    world.onSend = (pane, text) => world.log(pane, "human", `\n\n<pasted_content id="eb02">\n${text}\n</pasted_content id="eb02">`);
    await orchestrator.sendToWorker("alpha", "one\ntwo\n\nthree");
    world.finish(world.pane());
    await orchestrator.sendToWorker("alpha", "four");
    expect(sends()).toHaveLength(3);
  });

  test("stops after the user types, until they say so", async () => {
    const { world, orchestrator, sends } = await idle();
    world.log(world.pane(), "human", "leave the header alone");
    world.finish(world.pane());
    await refused(orchestrator.sendToWorker("alpha", "Change the header"), /typed in/);
    await refused(orchestrator.sendToWorker("alpha", "Change the header", "go ahead"), /hasn't replied/);
    expect(sends()).toHaveLength(1);
    world.says("ok go ahead");
    await orchestrator.sendToWorker("alpha", "Change the header", "go ahead");
    world.finish(world.pane());
    await orchestrator.sendToWorker("alpha", "And the footer");
    expect(sends()).toHaveLength(3);
  });

  test("repeating a sent message by hand still counts as typing", async () => {
    const { world, orchestrator } = await idle();
    world.log(world.pane(), "human", "Fix the typo");
    world.finish(world.pane());
    await refused(orchestrator.sendToWorker("alpha", "More"), /typed in/);
  });

  test("an unsent draft isn't erased", async () => {
    const { world, orchestrator, sends } = await idle();
    world.pane().screen = box("half a thought");
    await refused(orchestrator.sendToWorker("alpha", "More"), /unsent/);
    expect(sends()).toHaveLength(1);
  });

  test("asks when it can't see the message box", async () => {
    const { world, orchestrator, sends } = await idle();
    world.pane().screen = "something unfamiliar";
    await refused(orchestrator.sendToWorker("alpha", "More"), /can't tell/);
    world.says("go ahead");
    await refused(orchestrator.sendToWorker("alpha", "More", "go ahead"), /can't tell/);
    expect(sends()).toHaveLength(1);
  });

  test("asks when the user started a different conversation in the pane", async () => {
    const { world, orchestrator } = await idle();
    world.pane().sessionId = "after-clear";
    await refused(orchestrator.sendToWorker("alpha", "More"), /different conversation/);
  });

  test("text is never typed into a permission prompt, whatever the user said", async () => {
    const { world, orchestrator, sends } = await working();
    world.asks(world.pane());
    await refused(orchestrator.sendToWorker("alpha", "1"), /waiting for/);
    world.says("go ahead");
    await refused(orchestrator.sendToWorker("alpha", "1", "go ahead"), /waiting for/);
    expect(sends()).toHaveLength(1);
  });

  test("interrupting can't be used to dismiss a prompt", async () => {
    const { world, orchestrator } = await working();
    world.asks(world.pane());
    await refused(orchestrator.interruptWorker("alpha"), /waiting for/);
    expect(world.calls.some((c) => c.startsWith("interrupt"))).toBe(false);
  });

  test("a turn the user started isn't interrupted without asking", async () => {
    const { world, orchestrator } = await idle();
    world.log(world.pane(), "human", "my own request");
    world.pane().state = "working";
    await refused(orchestrator.interruptWorker("alpha"), /typed in/);
  });

  test("a hidden helper session in the pane doesn't hide what the user typed", async () => {
    const { world, orchestrator, sends } = await idle();
    const { workspaceId, surfaceId } = world.pane();
    world.helpers.push({ sessionId: "helper", workspaceId, surfaceId, state: "idle", alive: true, lastActivity: Infinity, transcriptPath: "helper" });
    expect(await orchestrator.readWorker("alpha")).toMatchObject({ messages: ["Done."] });
    world.log(world.pane(), "human", "mine");
    world.finish(world.pane());
    await refused(orchestrator.sendToWorker("alpha", "More"), /typed in/);
    expect(sends()).toHaveLength(1);
  });

  test("asks when the worker's log can't be read", async () => {
    const { world, orchestrator } = await idle();
    world.pane().log = [];
    await refused(orchestrator.sendToWorker("alpha", "More"), /can't tell/);
  });

  test("still knows after a restart", async () => {
    const { world, make } = await idle();
    world.log(world.pane(), "human", "mine");
    world.finish(world.pane());
    await refused(make().sendToWorker("alpha", "More"), /typed in/);
  });
});

describe("3. closing", () => {
  test("closes an idle workspace it opened", async () => {
    const { world, orchestrator } = await idle();
    const id = world.pane().workspaceId;
    await orchestrator.closeWorker("alpha");
    expect(world.calls).toContain(`close ${id}`);
  });

  test.each(["working", "needsInput", "unknown"] as const)("not while it's %s", async (state) => {
    const { world, orchestrator } = await idle();
    world.pane().state = state;
    await refused(orchestrator.closeWorker("alpha"), /./);
    expect(world.panes).toHaveLength(1);
  });

  test("not while it's waiting for the folder to be trusted", async () => {
    const s = setup();
    s.world.onStart = (pane) => { pane.sessionId = ""; pane.screen = TRUST; };
    await s.orchestrator.startWorker("alpha", "Fix it");
    await refused(s.orchestrator.closeWorker("alpha"), /trust/);
  });

  test("not one it didn't open, by name or by ID", async () => {
    const { world, orchestrator } = setup();
    world.panes.push({ workspaceId: "WX", surfaceId: "SX", sessionId: "mine", state: "idle", alive: true, screen: box(), log: [], extraSurfaces: [] });
    for (const name of ["WX", "SX", "mine", "alpha"]) await refused(orchestrator.closeWorker(name), /no worker/i);
    expect(world.panes).toHaveLength(1);
  });

  test("not when the user has added a tab or typed there", async () => {
    const { world, orchestrator } = await idle();
    world.pane().extraSurfaces.push("S-users");
    await refused(orchestrator.closeWorker("alpha"), /other tabs/);
    world.pane().extraSurfaces = [];
    world.log(world.pane(), "human", "mine");
    world.finish(world.pane());
    await refused(orchestrator.closeWorker("alpha"), /typed in/);
    expect(world.panes).toHaveLength(1);
  });
});

describe("4. only registered paths", () => {
  test("opens the registry's path", async () => {
    const { world } = await working();
    expect(world.created[0]?.cwd.endsWith("/alpha")).toBe(true);
  });

  test.each(["/etc", "~", "../beta", "alpha/../beta", "nope", ""])("refuses %p", async (project) => {
    const { world, orchestrator } = setup();
    await refused(orchestrator.startWorker(project, "x"), /./);
    expect(world.created).toEqual([]);
  });

  test("refuses a nickname two projects share, and a folder that's gone", async () => {
    const { world, orchestrator } = setup();
    await refused(orchestrator.startWorker("my site", "x"), /alpha.*beta/);
    await refused(orchestrator.startWorker("gone", "x"), /isn't there/);
    expect(world.created).toEqual([]);
  });

  test("refuses a registered folder that was swapped for a link elsewhere", async () => {
    const { world, orchestrator } = setup();
    rmSync(join(world.dir, "alpha"), { recursive: true });
    symlinkSync("/etc", join(world.dir, "alpha"));
    await refused(orchestrator.startWorker("alpha", "x"), /link/);
    expect(world.created).toEqual([]);
  });

  test("the task text never becomes part of the command", async () => {
    const { world, orchestrator, sends } = setup();
    await orchestrator.startWorker("alpha", "$(touch /tmp/x); `id`");
    expect(world.created[0]?.command).toBe("claude");
    expect(sends()[0]).toContain("$(touch /tmp/x); `id`");
  });
});
