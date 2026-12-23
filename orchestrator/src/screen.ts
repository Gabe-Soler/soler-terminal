export type Prompt = { kind: "empty" } | { kind: "draft"; text: string } | { kind: "trust" } | { kind: "unknown" };

const RULE = /^\s*─{20,}/;

/** What's in Claude Code's message box: the lines between the last two rules. */
export function readPrompt(screen: string): Prompt {
  const box = messageBox(screen);
  if (box === null) {
    return /trust this folder/i.test(screen) && /enter to confirm/i.test(screen) ? { kind: "trust" } : { kind: "unknown" };
  }
  return box ? { kind: "draft", text: box } : { kind: "empty" };
}

function messageBox(screen: string): string | null {
  const lines = screen.split("\n").map((line) => line.trimEnd());
  const rules = lines.flatMap((line, index) => (RULE.test(line) ? [index] : []));
  const [top, bottom] = rules.slice(-2);
  if (top === undefined || bottom === undefined) return null;
  const box = lines.slice(top + 1, bottom);
  if (!box[0]?.trimStart().startsWith("❯")) return null;
  return box.join("\n").trimStart().slice(1).trim();
}
