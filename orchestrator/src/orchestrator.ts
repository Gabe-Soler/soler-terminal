import type { Consent } from "./consent.ts";
import type { Soler } from "./soler.ts";
import type { Entry } from "./transcript.ts";

export interface Deps {
  soler: Soler;
  consent: Consent;
  registryFile: string;
  workersFile: string;
  transcript: (path: string) => Promise<Entry[]>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export class Orchestrator {
  constructor(protected readonly deps: Deps) {}
  async startWorker(_project: string, _task: string): Promise<any> { throw new Error("not implemented"); }
  async listWorkers(): Promise<any> { throw new Error("not implemented"); }
  async sendToWorker(_worker: string, _text: string, _userWords?: string): Promise<any> { throw new Error("not implemented"); }
  async readWorker(_worker: string, _waitSeconds?: number): Promise<any> { throw new Error("not implemented"); }
  async interruptWorker(_worker: string, _userWords?: string): Promise<any> { throw new Error("not implemented"); }
  async listDecisions(): Promise<any> { throw new Error("not implemented"); }
  async answerDecision(_id: string, _answer: { mode?: string; selections?: string[]; feedback?: string }, _userWords: string): Promise<any> { throw new Error("not implemented"); }
  async closeWorker(_worker: string, _userWords?: string): Promise<any> { throw new Error("not implemented"); }
}
