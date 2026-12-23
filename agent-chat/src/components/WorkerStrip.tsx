import { agentChatText, type AgentChatTextKey } from "../i18n";
import type { WorkerSummary } from "../session";

const STATES: Record<string, { label: AgentChatTextKey; tone: string }> = {
  waiting_for_user: { label: "workerNeedsYou", tone: "needs-you" },
  needs_trust: { label: "workerNeedsYou", tone: "needs-you" },
  working: { label: "workerWorking", tone: "working" },
  idle: { label: "workerIdle", tone: "idle" },
  exited: { label: "workerExited", tone: "exited" },
};

/** The orchestrator's workers and what each is doing. Clicking one shows its pane. */
export function WorkerStrip({ workers, onOpen }: { workers: WorkerSummary[]; onOpen: (id: string) => void }) {
  if (!workers.length) return null;
  // Order stays put as states change, so a row never moves under the pointer.
  return (
    <div className="worker-strip">
      {workers.map(({ id, state }) => {
        const known = STATES[state];
        return (
          <button key={id} type="button" className={`worker ${known?.tone ?? ""}`} title={agentChatText("goToWorker").replace("{worker}", id)} onClick={() => onOpen(id)}>
            <span className="worker-dot" aria-hidden="true" />
            <span className="worker-name">{id}</span>
            {known ? <span className="worker-state">{agentChatText(known.label)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
