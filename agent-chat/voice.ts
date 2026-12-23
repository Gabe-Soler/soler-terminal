// Talking to the orchestrator. A native helper (voice/) listens and speaks on
// this Mac; this passes what it hears to the chat and the chat's replies to it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AgentEvent } from "./types";

export interface VoiceStatus {
  state: "off" | "loading" | "listening" | "hearing" | "speaking";
  muted: boolean;
  problem?: string;
}

export interface VoiceChat {
  running(): boolean;
  send(text: string): void;
  /** Ends the orchestrator's reply. Workers carry on. */
  stop(): void;
  show(status: VoiceStatus): void;
}

const STOP_MS = 3_000;
const STATES = ["loading", "listening", "hearing", "speaking"];

export class OrchestratorVoice {
  private proc?: Bun.Subprocess<"pipe", "pipe", "inherit">;
  /** Said over a reply, and sent once that reply has ended. */
  private waiting = "";
  private timer?: ReturnType<typeof setTimeout>;
  private visible = true;
  status: VoiceStatus = { state: "off", muted: false };

  constructor(
    private readonly chat: VoiceChat,
    private readonly command = [process.env.SOLER_VOICE || join(import.meta.dir, "..", "voice", ".build", "release", "SolerVoice"), "--helper"],
  ) {}

  /** While true, news from workers waits. */
  get busy(): boolean {
    return this.waiting !== "" || this.status.state === "hearing" || this.status.state === "speaking";
  }

  on() {
    if (this.proc) return;
    if (!existsSync(this.command[0]!)) return this.update({ state: "off", problem: "Voice isn't built yet. Run ./build.sh in the voice folder of your Soler checkout." });
    // It needs nothing from this server's environment, which holds the key to Soler.
    const { HOME, PATH, TMPDIR } = process.env;
    const proc = Bun.spawn(this.command, { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: { HOME, PATH, TMPDIR } });
    this.proc = proc;
    this.update({ state: "loading", muted: false, problem: undefined });
    this.sendMute();
    void this.read(proc).catch((err) => console.error("[agent-chat] voice failed", err)).then(() => proc.exited).then(() => {
      if (this.proc !== proc) return;
      this.proc = undefined;
      this.update({ state: "off", problem: this.status.problem ?? "Voice stopped unexpectedly." });
      this.flush();
    });
  }

  off() {
    const proc = this.proc;
    this.proc = undefined;
    proc?.kill();
    this.update({ state: "off", muted: false, problem: undefined });
    this.flush();
  }

  mute(muted: boolean) {
    this.update({ muted });
    this.sendMute();
  }

  /** The microphone is only open while the chat can be seen. */
  seen(visible: boolean) {
    if (visible === this.visible) return;
    this.visible = visible;
    this.sendMute();
  }

  /** Everything that happens in the chat, in order. */
  event(event: AgentEvent) {
    if (event.kind === "user") this.tell({ op: "reply" });
    else if (event.kind === "delta" || event.kind === "assistant") this.tell({ op: "text", text: event.text });
    else if (event.kind === "tool-start") this.tell({ op: "flush" });
    else if (event.kind === "done") {
      this.tell({ op: "end" });
      if (this.waiting) queueMicrotask(() => this.flush());
    }
  }

  private async read(proc: NonNullable<typeof this.proc>) {
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line && this.proc === proc) this.hear(line);
    }
  }

  private hear(line: string) {
    let message: any;
    try {
      message = JSON.parse(line);
    } catch {
      return console.error("[agent-chat] unreadable voice message");
    }
    if (STATES.includes(message.state)) this.update({ state: message.state });
    if (typeof message.problem === "string") this.update({ problem: message.problem });
    if (typeof message.said === "string" && message.said.trim()) this.said(message.said.trim());
  }

  private said(text: string) {
    this.waiting = this.waiting ? `${this.waiting} ${text}` : text;
    if (!this.chat.running()) return this.flush();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), STOP_MS);
    this.chat.stop();
  }

  private flush() {
    clearTimeout(this.timer);
    const text = this.waiting;
    this.waiting = "";
    if (text) this.chat.send(text);
  }

  private sendMute() {
    this.tell({ op: "mute", on: this.status.muted || !this.visible });
  }

  private tell(message: object) {
    if (!this.proc || this.proc.exitCode !== null) return;
    this.proc.stdin.write(`${JSON.stringify(message)}\n`);
    this.proc.stdin.flush();
  }

  private update(change: Partial<VoiceStatus>) {
    this.status = { ...this.status, ...change };
    this.chat.show(this.status);
  }
}
