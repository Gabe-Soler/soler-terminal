import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { parse } from "yaml";
import { expandHome } from "./paths.ts";
import { Refusal } from "./refusal.ts";

export interface Project { id: string; path: string; nicknames: string[]; description: string; missing: boolean }

export function parseRegistry(text: string): Project[] {
  const data = parse(text);
  if (!Array.isArray(data?.projects)) throw new Refusal("The project list has no `projects:` section.");
  return data.projects.map((raw: any) => ({
    id: String(raw?.id ?? ""),
    path: expandHome(String(raw?.path ?? "")),
    nicknames: Array.isArray(raw?.nicknames) ? raw.nicknames.map(String) : [],
    description: String(raw?.description ?? ""),
    missing: raw?.missing === true,
  })).filter((project: Project) => project.id && isAbsolute(project.path));
}

/** Read fresh every time, so an edit to the file takes effect at once. */
export async function loadRegistry(file: string): Promise<Project[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    throw new Refusal("There's no project list yet. The user needs to run the scan command first.");
  }
  return parseRegistry(text);
}

export const normalizeName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Exact names win. Otherwise every project that contains all the words is a candidate. */
export function findProjects(projects: Project[], query: string): { exact: boolean; named: boolean; projects: Project[] } {
  const wanted = normalizeName(query);
  if (!wanted) return { exact: false, named: false, projects: [] };
  const exact = projects.filter((p) => [p.id, ...p.nicknames].some((name) => normalizeName(name) === wanted));
  if (exact.length) return { exact: true, named: true, projects: exact };
  const parts = wanted.split(" ").filter((word) => !["my", "the", "project", "repo", "app"].includes(word));
  if (!parts.length) return { exact: false, named: false, projects: [] };
  const named = projects.filter((p) => { const text = normalizeName([p.id, ...p.nicknames].join(" ")); return parts.every((word) => text.includes(word)); });
  if (named.length) return { exact: false, named: true, projects: named };
  return { exact: false, named: false, projects: projects.filter((p) => { const text = ` ${normalizeName(p.description)} `; return parts.every((word) => text.includes(` ${word} `)); }) };
}

/** The one place a name becomes a folder. Raw paths never match, because names are compared, not joined. */
export async function resolveProject(file: string, name: string): Promise<Project> {
  const projects = await loadRegistry(file);
  const raw = name.trim();
  if (/[/\\~]/.test(raw)) throw new Refusal("Use a project name from the list, not a path.");
  const byId = projects.filter((p) => p.id === raw);
  const found = byId.length ? byId : (({ exact, projects }) => (exact ? projects : []))(findProjects(projects, raw));
  if (found.length > 1) throw new Refusal(`"${raw}" could mean ${found.map((p) => p.id).join(" or ")}. Ask the user which one.`);
  const project = found[0];
  if (!project) throw new Refusal(`No project is called "${raw}". Use find_project first.`);
  const stat = await lstat(project.path).catch(() => null);
  if (stat?.isSymbolicLink()) throw new Refusal(`The folder for ${project.id} is now a link to somewhere else. The user needs to check the project list.`);
  if (!stat?.isDirectory()) throw new Refusal(`The folder for ${project.id} isn't there any more. The user may have moved it.`);
  return { ...project, path: await realpath(project.path) };
}

export async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, file);
}
