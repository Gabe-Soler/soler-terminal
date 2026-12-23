import { expect, test } from "bun:test";
import { Watcher } from "../src/watcher.ts";
import { setup } from "./fake.ts";

async function watching(...projects: string[]) {
  const s = setup();
  for (const project of projects) await s.orchestrator.startWorker(project, `Work on ${project}`);
  const said: string[] = [];
  // Its own Orchestrator, because the real one runs in another process and only shares the file.
  const other = s.make();
  const watcher = new Watcher(() => other.news(), (text) => said.push(text));
  const check = async () => { watcher.quiet = true; await watcher.check(); return said.splice(0).join("|"); };
  expect(await check()).toBe("");
  return { ...s, watcher, said, check };
}

test("a finished worker is reported once", async () => {
  const { world, check } = await watching("alpha");
  world.finish(world.pane());
  expect(await check()).toBe("[Soler event]\nalpha finished.");
  expect(await check()).toBe("");
});

test("not when the chat has already read the result, but again after the next task", async () => {
  const { world, orchestrator, check } = await watching("alpha");
  world.finish(world.pane());
  await orchestrator.readWorker("alpha");
  expect(await check()).toBe("");
  await orchestrator.sendToWorker("alpha", "More");
  expect(await check()).toBe("");
  world.finish(world.pane());
  expect(await check()).toContain("alpha finished");
});

test("two workers are told apart and merged, with what needs the user first", async () => {
  const { world, orchestrator, check } = await watching("alpha", "beta");
  world.finish(world.pane(0));
  const item = world.asks(world.pane(1));
  expect(await check()).toBe("[Soler event]\nbeta needs a decision.\nalpha finished.");
  const { decisions } = await orchestrator.listDecisions();
  expect(decisions).toMatchObject([{ worker: "beta", project: "beta", decision: item.requestId }]);
  world.says("yes");
  await orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes");
  expect(world.calls.filter((c) => c.startsWith("reply"))).toHaveLength(1);
});

test("holds everything while the user is busy with the chat, then says it", async () => {
  const { world, watcher, said, check } = await watching("alpha");
  world.finish(world.pane());
  watcher.quiet = false;
  expect(await watcher.check()).toBe(true);
  expect(said).toEqual([]);
  expect(await check()).toContain("alpha finished");
});

test("a request the chat already described isn't repeated, but its expiry is", async () => {
  const { world, orchestrator, check } = await watching("alpha");
  const item = world.asks(world.pane());
  await orchestrator.listDecisions();
  expect(await check()).toBe("");
  item.status = "expired";
  expect(await check()).toContain("alpha is waiting for an answer in its own pane");
  expect(await check()).toBe("");
});

test("says nothing about panes the user is using, or their own sessions", async () => {
  const { world, check } = await watching("alpha");
  world.log(world.pane(), "human", "mine");
  world.finish(world.pane());
  world.asks(world.pane(), { sessionId: "the-users-own" });
  world.pane().state = "idle";
  expect(await check()).toBe("");
});

test("says nothing when the orchestrator stopped the worker itself", async () => {
  const { orchestrator, check } = await watching("alpha");
  await orchestrator.interruptWorker("alpha");
  expect(await check()).toBe("");
});

test("reports a Claude that exits mid-task, but not one that exits when idle", async () => {
  const { world, check } = await watching("alpha", "beta");
  world.finish(world.pane(1));
  await check();
  world.pane(0).alive = false;
  world.pane(1).alive = false;
  world.pane(0).state = world.pane(1).state = "ended";
  expect(await check()).toBe("[Soler event]\nalpha stopped unexpectedly: Claude exited before finishing.");
  expect(await check()).toBe("");
});

test("reports an exit even if it never saw the worker busy", async () => {
  const { world, orchestrator, check } = await watching("alpha");
  world.finish(world.pane());
  await check();
  await orchestrator.sendToWorker("alpha", "More");
  world.log(world.pane(), "assistant", "Let me look");
  world.log(world.pane(), "tool");
  Object.assign(world.pane(), { alive: false, state: "ended" });
  expect(await check()).toContain("alpha stopped unexpectedly");
  expect(await orchestrator.readWorker("alpha")).toMatchObject({ state: "exited", messages: ["Let me look"] });
});

test("a result still counts if Claude exited right after giving it", async () => {
  const { world, check } = await watching("alpha");
  world.finish(world.pane());
  Object.assign(world.pane(), { alive: false, state: "ended" });
  expect(await check()).toBe("[Soler event]\nalpha finished.");
});

test("says when a newly trusted folder is ready for its task", async () => {
  const { TRUST, box } = await import("./fake.ts");
  const s = setup();
  s.world.onStart = (pane) => { pane.sessionId = ""; pane.screen = TRUST; };
  await s.orchestrator.startWorker("alpha", "One");
  const said: string[] = [];
  const watcher = new Watcher(() => s.orchestrator.news(), (text) => said.push(text));
  watcher.quiet = true;
  await watcher.check();
  Object.assign(s.world.pane(), { sessionId: "claude-new", screen: box() });
  await watcher.check();
  expect(said).toEqual([expect.stringContaining("alpha is ready")]);
});

test("lists the workers whenever one changes, even while the chat is busy", async () => {
  const { orchestrator, world } = setup();
  const lists: string[] = [];
  const watcher = new Watcher(() => orchestrator.news(), () => {}, (workers) => lists.push(workers.map((w) => `${w.id} ${w.state} ${w.surfaceId}`).join(", ")));
  const check = async () => { await watcher.check(); return lists.splice(0); };
  // Sent even when empty, in case the page still has a list from before a restart.
  expect(await check()).toEqual([""]);
  await orchestrator.startWorker("alpha", "One");
  await orchestrator.startWorker("beta", "Two");
  const [a, b] = [world.pane(0).surfaceId, world.pane(1).surfaceId];
  expect(await check()).toEqual([`alpha working ${a}, beta working ${b}`]);
  expect(await check()).toEqual([]);
  world.asks(world.pane(1));
  expect(watcher.waitingForUser).toBe(false);
  expect(await check()).toEqual([`alpha working ${a}, beta waiting_for_user ${b}`]);
  expect(watcher.waitingForUser).toBe(true);
  world.panes.pop();
  expect(await check()).toEqual([`alpha working ${a}`]);
});

test("the list says what each worker is on, until it's given something else", async () => {
  const { orchestrator, world } = setup();
  const jobs = async () => (await orchestrator.news()).workers.map(({ job }) => job);
  await orchestrator.startWorker("alpha", "One", "  Fix the\nmobile menu ");
  expect(await jobs()).toEqual(["Fix the mobile menu"]);
  world.finish(world.pane());
  await orchestrator.sendToWorker("alpha", "Also check the footer");
  expect(await jobs()).toEqual(["Fix the mobile menu"]);
  world.finish(world.pane());
  await orchestrator.readWorker("alpha");
  await orchestrator.startWorker("alpha", "Two", "x".repeat(200));
  expect(await jobs()).toEqual(["x".repeat(60)]);
});
