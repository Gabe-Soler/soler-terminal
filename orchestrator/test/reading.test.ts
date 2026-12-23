// Shapes copied from a real Claude Code 2.1.357 session in Soler.
import { describe, expect, test } from "bun:test";
import { readPrompt } from "../src/screen.ts";
import { feedSessionId, parseState } from "../src/soler.ts";
import { normalize, parseTranscript, wasInterrupted } from "../src/transcript.ts";
import { setup, box, TRUST } from "./fake.ts";

const row = (type: string, content: unknown, extra = {}) => JSON.stringify({ type, uuid: "u", timestamp: "2026-12-23T16:10:18.000Z", message: { content }, ...extra });

test("the transcript keeps what people and Claude said, and skips the rest", () => {
  const entries = parseTranscript([
    row("user", "hi"), row("attachment", "x"), row("user", "hidden", { isMeta: true }), row("assistant", "from a helper", { isSidechain: true }),
    row("assistant", [{ type: "thinking", thinking: "…" }]), row("assistant", [{ type: "text", text: "Hello" }]),
    row("user", [{ type: "tool_result", content: "typed by nobody" }]), row("user", [{ type: "text", text: "from the chat" }]),
    row("user", [{ type: "text", text: "[Request interrupted by user for tool use]" }]), '{"type":"user","mess',
  ].join("\n"));
  expect(entries.map((e) => e.kind)).toEqual(["human", "tool", "assistant", "tool", "human", "interrupt"]);
  expect(entries[0]?.at).toBe(Date.parse("2026-12-23T16:10:18Z"));
  expect(wasInterrupted(entries)).toBe(true);
});

test("a pasted message matches what was sent", () => {
  expect(normalize('\n\n<pasted_content id="eb02">\nOne\n\n- two\n</pasted_content id="eb02">')).toBe(normalize("One\n\n- two"));
});

test("reads the message box", () => {
  expect(readPrompt(box())).toEqual({ kind: "empty" });
  expect(readPrompt(box("draft"))).toEqual({ kind: "draft", text: "draft" });
  expect(readPrompt(box("one\n  two"))).toMatchObject({ kind: "draft" });
  expect(readPrompt(TRUST)).toEqual({ kind: "trust" });
  expect(readPrompt("gabe@mac % ")).toEqual({ kind: "unknown" });
  expect(readPrompt(`${"─".repeat(60)}\n Do you want to make this edit?\n ❯ 1. Yes\n   2. No`)).toEqual({ kind: "unknown" });
});

test("reads Soler's session states and request owners", () => {
  expect(["working(since: 2026)", "idle", "needsInput(since: 2026)", "ended", "new thing", undefined].map(parseState)).toEqual(["working", "idle", "needsInput", "ended", "unknown", "unknown"]);
  expect(feedSessionId("cmux-feed-v1:Y2xhdWRl:MjZmMWYyNDItMjIzNy00OWQ5LTk0N2MtNzE2MGEwYTk2ODI2")).toBe("26f1f242-2237-49d9-947c-7160a0a96826");
  expect(feedSessionId("something else")).toBe("");
});

describe("workers", () => {
  test("a task goes to a new workspace, then the idle worker is reused", async () => {
    const { world, orchestrator } = setup();
    expect(await orchestrator.startWorker("alpha", "One")).toMatchObject({ worker: "alpha", status: "working", reused: false });
    expect(await orchestrator.startWorker("alpha", "Two")).toMatchObject({ worker: "alpha-2", reused: false });
    world.finish(world.pane(), "All fixed.");
    expect(await orchestrator.readWorker("alpha")).toMatchObject({ state: "idle", messages: ["All fixed."] });
    expect(await orchestrator.startWorker("alpha", "Three")).toMatchObject({ worker: "alpha", reused: true });
    expect(world.panes).toHaveLength(2);
  });

  test("a pane the user took over isn't reused", async () => {
    const { world, orchestrator } = setup();
    await orchestrator.startWorker("alpha", "One");
    world.log(world.pane(), "human", "mine"); world.finish(world.pane());
    expect((await orchestrator.listWorkers()).workers[0]).toMatchObject({ user_took_over: true });
    expect(await orchestrator.startWorker("alpha", "Two")).toMatchObject({ worker: "alpha-2" });
  });

  test("two starts at once don't share a worker", async () => {
    const { world, orchestrator } = setup();
    const started = await Promise.all([orchestrator.startWorker("alpha", "One"), orchestrator.startWorker("alpha", "Two")]);
    expect(started.map((w: any) => w.worker).sort()).toEqual(["alpha", "alpha-2"]);
    expect(world.panes.map((p) => p.log.length)).toEqual([1, 1]);
  });

  test("a folder that needs trusting is reported, not answered, and works afterwards", async () => {
    const { world, orchestrator, sends } = setup();
    world.onStart = (pane) => { pane.sessionId = ""; pane.screen = TRUST; };
    expect(await orchestrator.startWorker("alpha", "One")).toMatchObject({ status: "needs_trust", task_sent: false });
    expect(await orchestrator.startWorker("alpha", "One")).toMatchObject({ status: "needs_trust" });
    expect(world.panes).toHaveLength(1);
    expect(sends()).toEqual([]);
    Object.assign(world.pane(), { sessionId: "claude-new", screen: box() });
    expect(await orchestrator.sendToWorker("alpha", "One")).toMatchObject({ status: "working" });
  });

  test("a Claude that never appears is reported with its screen", async () => {
    const { world, orchestrator } = setup();
    world.onStart = (pane) => { pane.sessionId = ""; pane.screen = "zsh: command not found: claude"; };
    expect(await orchestrator.startWorker("alpha", "One")).toMatchObject({ status: "not_ready", task_sent: false, screen: expect.stringContaining("command not found") });
  });

  test("interrupting works, and the stale 'working' afterwards is seen through", async () => {
    const { world, orchestrator } = setup();
    await orchestrator.startWorker("alpha", "One");
    expect(await orchestrator.interruptWorker("alpha")).toEqual({ worker: "alpha", stopped: true });
    expect(world.pane().state).toBe("working");
    expect(await orchestrator.readWorker("alpha")).toMatchObject({ state: "idle", interrupted: true });
    expect(await orchestrator.sendToWorker("alpha", "Do this instead")).toMatchObject({ status: "working" });
  });

  test("waiting returns as soon as the worker needs the user", async () => {
    const { world, orchestrator } = setup();
    await orchestrator.startWorker("alpha", "One");
    world.onSleep = () => { world.onSleep = () => {}; world.asks(world.pane()); };
    expect(await orchestrator.readWorker("alpha", 50)).toMatchObject({ state: "waiting_for_user" });
  });

  test("an answered worker isn't still reported as waiting", async () => {
    const { world, orchestrator } = setup();
    await orchestrator.startWorker("alpha", "One");
    const item = world.asks(world.pane());
    await orchestrator.listDecisions();
    world.says("yes");
    let sleeps = 0;
    world.onSleep = () => { if (++sleeps === 3) world.pane().state = "working"; };
    await orchestrator.answerDecision(item.requestId, { mode: "once" }, "yes");
    expect((await orchestrator.listWorkers()).workers[0]).toMatchObject({ state: "working" });
  });

  test("an expired request is pointed out, since it only shows in the pane", async () => {
    const { world, orchestrator } = setup();
    await orchestrator.startWorker("alpha", "One");
    world.asks(world.pane()).status = "expired";
    expect(await orchestrator.listDecisions()).toMatchObject({ decisions: [], only_in_the_workers_pane: ["alpha"] });
  });
});
