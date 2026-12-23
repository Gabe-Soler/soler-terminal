// Reads Claude Code's own session log: the only place that says what was
// typed, what was answered and whether a turn was cut short.
import { readFile } from "node:fs/promises";

export interface Entry {
  id: string;
  at: number;
  kind: "human" | "assistant" | "interrupt" | "tool";
  text: string;
}

const INTERRUPT = /^\[Request interrupted by user/;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

export function parseTranscript(raw: string): Entry[] {
  const entries: Entry[] = [];
  for (const line of raw.split("\n")) {
    let row: any;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // The last line can be half-written.
    }
    if (row.isSidechain || row.isMeta || (row.type !== "user" && row.type !== "assistant")) continue;
    const content = row.message?.content;
    const base = { id: String(row.uuid ?? ""), at: Date.parse(row.timestamp ?? "") || 0 };
    const text = textOf(content).trim();
    if (row.type === "assistant") {
      if (text) entries.push({ ...base, kind: "assistant", text });
      else entries.push({ ...base, kind: "tool", text: "" });
    } else if (Array.isArray(content) && content.some((part) => part?.type === "tool_result")) {
      entries.push({ ...base, kind: "tool", text: "" });
    } else if (INTERRUPT.test(text)) {
      entries.push({ ...base, kind: "interrupt", text });
    } else if (text) {
      entries.push({ ...base, kind: "human", text });
    }
  }
  return entries;
}

export async function readTranscript(path: string): Promise<Entry[]> {
  if (!path) return [];
  try {
    return parseTranscript(await readFile(path, "utf8"));
  } catch (error: any) {
    if (error?.code === "ENOENT") return []; // Not written until the first message.
    throw error;
  }
}

/** Text as compared: Claude Code wraps long messages in a tag and may change spacing. */
export function normalize(text: string): string {
  return text.replace(/<\/?pasted_content\b[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** Soler keeps saying "working" after an interrupt, so the log decides. */
export function wasInterrupted(entries: Entry[]): boolean {
  return entries.at(-1)?.kind === "interrupt";
}
