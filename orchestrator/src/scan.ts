// Finds git repos and adds them to the project list. It reads README text as
// data, runs nothing, and never changes a name or description that's already there.
import { lstat, open, readFile, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Document, YAMLMap, YAMLSeq, parseDocument } from "yaml";
import { collapseHome, expandHome } from "./paths.ts";
import { Refusal } from "./refusal.ts";
import { normalizeName, writeAtomic } from "./registry.ts";

const SKIP = new Set(["node_modules", "bower_components", "build", "dist", "out", "target", "vendor", "Pods", "DerivedData", "venv", "env", "__pycache__", "Library"]);
const MAX_DEPTH = 6;
const HEADER = " Projects the Soler orchestrator may open. Edit nicknames and descriptions freely:\n scanning again only adds new repos and marks missing ones.";

export async function findRepos(root: string, depth = 0): Promise<string[]> {
  if (depth > MAX_DEPTH) return [];
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  if (depth > 0) {
    const git = entries.find((entry) => entry.name === ".git");
    if (git?.isDirectory()) return [root]; // Nested repos belong to this one.
    if (git) return []; // A `.git` file means a worktree or submodule.
  }
  const folders = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !SKIP.has(entry.name));
  return (await Promise.all(folders.map((entry) => findRepos(join(root, entry.name), depth + 1)))).flat().sort();
}

/** The first plain sentence of a README or CLAUDE.md. */
export function describe(markdown: string): string {
  let fenced = false;
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  for (const [index, line] of lines.entries()) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (fenced || /^\s*(#|>|\||[-*+] |\d+\. |!\[|\[!|<|={3,}|-{3,}|@)/.test(line) || /^\w+:/.test(line)) continue;
    // The rest of the paragraph, for READMEs that wrap their lines.
    const end = lines.findIndex((next, i) => i > index && !/^\s*[\p{L}\p{N}("'*_`[]/u.test(next));
    const text = lines.slice(index, end < 0 ? undefined : end).join(" ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "").replace(/[*_`]/g, "").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();
    if (text.split(" ").length < 3) continue;
    const sentence = text.match(/^.{12,}?[.!?](?=\s|$)/)?.[0] ?? text;
    return sentence.length > 140 ? `${sentence.slice(0, 139).trimEnd()}…` : sentence;
  }
  return "";
}

async function draftDescription(repo: string): Promise<string> {
  const names = await readdir(repo).catch(() => []);
  for (const wanted of [/^readme(\.md|\.txt)?$/i, /^claude\.md$/i]) {
    const name = names.find((n) => wanted.test(n));
    if (!name || !(await lstat(join(repo, name))).isFile()) continue;
    const file = await open(join(repo, name));
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(8_192), 0, 8_192, 0);
      const text = describe(buffer.subarray(0, bytesRead).toString("utf8"));
      if (text) return text;
    } finally {
      await file.close();
    }
  }
  return "";
}

const slug = (text: string) => normalizeName(text).replaceAll(" ", "-") || "project";

export interface ScanResult { added: string[]; missing: string[]; back: string[]; total: number }

export async function scan(root: string, file: string): Promise<ScanResult> {
  const before = await readFile(file, "utf8").catch((error) => { if (error.code === "ENOENT") return null; throw error; });
  const doc = before === null ? new Document({ version: 1, projects: [] }) : parseDocument(before);
  if (doc.errors.length) throw new Refusal(`${collapseHome(file)} isn't valid YAML, so it was left alone: ${doc.errors[0]!.message}`);
  if (before === null) doc.commentBefore = HEADER;
  const list = doc.get("projects");
  if (!(list instanceof YAMLSeq)) throw new Refusal(`${collapseHome(file)} has no \`projects:\` list, so it was left alone.`);

  const result: ScanResult = { added: [], missing: [], back: [], total: 0 };
  const known = new Set<string>();
  const ids = new Set<string>();
  for (const item of list.items) {
    if (!(item instanceof YAMLMap)) continue;
    const id = String(item.get("id") ?? "");
    ids.add(id);
    const path = expandHome(String(item.get("path") ?? ""));
    const real = await realpath(path).catch(() => null);
    if (real) known.add(real);
    if (!real && item.get("missing") !== true) { item.set("missing", true); result.missing.push(id); }
    if (real && item.get("missing") === true) { item.delete("missing"); result.back.push(id); }
  }
  for (const repo of await findRepos(root)) {
    if (known.has(await realpath(repo))) continue;
    let id = slug(basename(repo));
    if (ids.has(id)) id = slug(`${basename(dirname(repo))} ${basename(repo)}`);
    for (let n = 2, base = id; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    list.flow = false;
    list.add(doc.createNode({ id, path: collapseHome(repo), nicknames: [], description: await draftDescription(repo) }));
    result.added.push(id);
  }
  result.total = list.items.length;
  if (before === null || result.added.length || result.missing.length || result.back.length) {
    await writeAtomic(file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
  }
  return result;
}
