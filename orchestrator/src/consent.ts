// "My approval is mine", in code. The orchestrator has to quote the user, and
// the quote is checked against Claude Code's own log of this chat, which the
// orchestrator can't write to.
import { Refusal } from "./refusal.ts";
import type { Entry } from "./transcript.ts";

/** Marks messages the event filter sends into the chat, so they never count as the user's words. */
export const EVENT_PREFIX = "[Soler event]";

const words = (text: string) => text.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();

export class Consent {
  constructor(private readonly chat: () => Promise<Entry[]>) {}

  /** Passes only if `quote` is in the user's latest message, sent after `since`. */
  async require(quote: string | undefined, since: number): Promise<void> {
    const latest = (await this.chat()).findLast((entry) => entry.kind === "human" && !entry.text.startsWith(EVENT_PREFIX));
    if (!latest || latest.at <= since) throw new Refusal("The user hasn't replied since you told them about this. Ask them and wait for their answer.");
    const quoted = words(quote ?? "");
    if (!quoted || !` ${words(latest.text)} `.includes(` ${quoted} `)) {
      throw new Refusal("user_words must be copied exactly from the user's latest message. If they didn't clearly agree, ask them.");
    }
  }
}
