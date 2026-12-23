// Decides what to tell the chat and when. It reports each thing once, merges
// what arrives together and stays quiet while the user is typing or being answered.
import { EVENT_PREFIX } from "./consent.ts";
import type { News, State, WorkerStatus } from "./orchestrator.ts";

type Kind = News["kind"] | "ready";

const WORDS: Record<Kind, string> = {
  decision: "needs a decision",
  in_pane: "is waiting for an answer in its own pane",
  finished: "finished",
  exited: "stopped unexpectedly: Claude exited before finishing",
  ready: "is ready now that its folder is trusted, and hasn't been given its task yet",
};
const URGENCY: Kind[] = ["decision", "in_pane", "exited", "ready", "finished"];

export class Watcher {
  quiet = false;
  private readonly told = new Set<string>();
  private states = new Map<string, State>();
  private shown = "";
  /** Changes that only show once, kept until they've been said. */
  private changes: { worker: string; kind: Kind }[] = [];

  constructor(
    private readonly look: () => Promise<{ workers: WorkerStatus[]; news: News[] }>,
    private readonly say: (text: string) => void,
    /** Called with the whole list whenever a worker appears, leaves or changes state. */
    private readonly show: (workers: WorkerStatus[]) => void = () => {},
  ) {}

  /** Whether someone is expected to answer in a pane, which no event announces. */
  get waitingForUser() {
    return [...this.states.values()].some((state) => state === "waiting_for_user" || state === "needs_trust");
  }

  /** Looks at every worker and, if the chat is free, says what's new. Returns whether something is still waiting to be said. */
  async check(): Promise<boolean> {
    const { workers, news } = await this.look();
    const list = JSON.stringify(workers);
    if (list !== this.shown) { this.shown = list; this.show(workers); }
    const states = new Map(workers.map(({ id, state }) => [id, state]));
    for (const [worker, state] of states) {
      const before = this.states.get(worker);
      if (state === "idle" && before === "needs_trust") this.changes.push({ worker, kind: "ready" });
    }
    this.states = states;
    this.changes = this.changes.filter(({ worker }) => states.has(worker));
    const fresh = news.filter(({ key }) => !this.told.has(key));
    const lines = [...this.changes, ...fresh]
      .sort((a, b) => URGENCY.indexOf(a.kind) - URGENCY.indexOf(b.kind))
      .map(({ worker, kind }) => `${worker} ${WORDS[kind]}.`);
    if (!lines.length) return false;
    if (!this.quiet) return true;
    for (const { key } of fresh) this.told.add(key);
    this.changes = [];
    this.quiet = false; // Until the chat says it's free again.
    this.say([EVENT_PREFIX, ...new Set(lines)].join("\n"));
    return false;
  }
}
