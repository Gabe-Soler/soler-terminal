import type { Entry } from "./transcript.ts";

/** Marks messages the event filter sends into the chat, so they never count as the user's words. */
export const EVENT_PREFIX = "[Soler event]";

export class Consent {
  constructor(private readonly chat: () => Promise<Entry[]>) {}
  async require(_words: string | undefined, _since: number | undefined): Promise<void> {
    throw new Error("not implemented");
  }
}
