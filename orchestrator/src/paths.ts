import { homedir } from "node:os";
import { join } from "node:path";

export function expandHome(path: string): string {
  return path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

export function collapseHome(path: string): string {
  const home = homedir();
  return path === home ? "~" : path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
}

/** Everything the orchestrator reads or writes. The overrides exist for tests. */
export function locations(env: Record<string, string | undefined> = process.env) {
  const home = expandHome(env.SOLER_ORCHESTRATOR_HOME || "~/.config/soler/orchestrator");
  return {
    home,
    state: join(home, "state"),
    workers: join(home, "state", "workers.json"),
    registry: expandHome(env.SOLER_PROJECTS_FILE || "~/Developer/projects.yaml"),
    projectsRoot: expandHome(env.SOLER_PROJECTS_ROOT || "~/Developer"),
    claudeProjects: expandHome(env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, "projects") : "~/.claude/projects"),
  };
}
