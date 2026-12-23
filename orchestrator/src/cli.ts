// scan: update the project list. setup: create the orchestrator's folder.
// open: start its chat server if needed and show the chat beside this terminal.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, openSync } from "node:fs";
import { chmod, mkdir, readFile, stat } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import { collapseHome, locations } from "./paths.ts";
import { Refusal } from "./refusal.ts";
import { writeAtomic } from "./registry.ts";
import { scan } from "./scan.ts";

const ROOT = resolve(import.meta.dir, "..");
const at = locations();

const READ_AND_START = ["list_projects", "find_project", "list_workers", "read_worker", "list_decisions", "start_worker", "send_to_worker", "interrupt_worker"];

export async function setup(home: string, name: string): Promise<string[]> {
  const written: string[] = [];
  const write = async (path: string, text: string, replace: boolean) => {
    const file = join(home, path);
    if (existsSync(file) && (!replace || (await readFile(file, "utf8")) === text)) return;
    await writeAtomic(file, text);
    written.push(path);
  };
  const template = await readFile(join(ROOT, "template", "CLAUDE.md"), "utf8");
  await write("CLAUDE.md", template.replaceAll("{{name}}", name), false);
  await write(".claude/settings.json", `${JSON.stringify({
    permissions: { allow: READ_AND_START.map((tool) => `mcp__soler-orchestrator__${tool}`), deny: ["Edit", "Write", "Bash"] },
  }, null, 2)}\n`, false);
  // Generated: it only says where this checkout and Bun are.
  await write(".mcp.json", `${JSON.stringify({
    mcpServers: { "soler-orchestrator": { command: Bun.which("bun") ?? process.execPath, args: [join(ROOT, "src", "server.ts")] } },
  }, null, 2)}\n`, true);
  // Generated too: what Soler's Command Mode shortcut runs to get the chat's address.
  await write(LAUNCHER, launcher(home), true);
  await chmod(join(home, LAUNCHER), 0o700);
  return written;
}

const LAUNCHER = "open-chat";
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** An app started from the Dock doesn't have a terminal's PATH, so this says where Bun and Claude are. */
function launcher(home: string): string {
  const bun = Bun.which("bun") ?? process.execPath;
  // Soler's own `claude` wrapper is for its terminals, and moves with the app.
  const outsideApps = (process.env.PATH ?? "").split(delimiter).filter((dir) => dir && !dir.includes(".app/")).join(delimiter);
  const claude = Bun.which("claude", { PATH: outsideApps });
  const tools = [...new Set([bun, claude].filter((path) => path !== null).map(dirname))].join(delimiter);
  return `#!/bin/sh
# Written by \`bun run setup\`. Starts the chat server if needed and prints the chat's address.
export PATH=${quote(tools)}:"$PATH"
export SOLER_ORCHESTRATOR_HOME=${quote(home)}
exec ${quote(bun)} ${quote(join(ROOT, "src", "cli.ts"))} open --url
`;
}

interface Running { pid: number; port: number; token: string; version: string }

/** Changes when Soler restarts, which ends the chat server's access to it, or when the code or role is edited. */
async function version(): Promise<string> {
  const socket = process.env.CMUX_SOCKET_PATH;
  const info = socket && (process.env.CMUX_WORKSPACE_ID || process.env.CMUX_SOCKET_CAPABILITY) ? await stat(socket).catch(() => null) : null;
  if (!info) throw new Refusal("Run this in a terminal inside Soler.");
  const hash = createHash("sha256").update(`${socket}\n${info.ino}\n${info.birthtimeMs}`);
  const code = ["agent-chat/*.ts", "agent-chat/{adapters,src}/**/*.{ts,tsx,css}", "orchestrator/src/*.ts"].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: join(ROOT, ".."), absolute: true })]);
  for (const file of [...code.sort(), join(at.home, "CLAUDE.md"), join(at.home, ".mcp.json")]) hash.update(await readFile(file).catch(() => ""));
  return hash.digest("hex");
}

/** Asks the chat server for the orchestrator. Only the server that was given this token can answer. */
async function chatUrl(server: Running): Promise<string | null> {
  const origin = `http://127.0.0.1:${server.port}`;
  const response = await fetch(`${origin}/${server.token}/api/orchestrator`, { method: "POST", headers: { origin }, signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!response) return null;
  const body = await response.json().catch(() => null) as { url?: string; error?: string } | null;
  if (body?.error) throw new Refusal(`The chat server said: ${body.error}`);
  return response.ok && body?.url ? body.url : null;
}

async function start(version: string): Promise<{ server: Running; url: string }> {
  const file = join(at.state, "server.json");
  const saved: Running | null = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
  const url = saved && (await chatUrl(saved));
  if (saved && url && saved.version === version) return { server: saved, url };
  // It answered to our token, so this really is the old chat server and not a reused process ID.
  if (saved && url) process.kill(saved.pid, "SIGTERM");

  await mkdir(at.state, { recursive: true, mode: 0o700 });
  const portFile = join(at.state, `port-${process.pid}.json`);
  const token = randomBytes(24).toString("hex");
  const log = openSync(join(at.state, "server.log"), "w", 0o600);
  const child = spawn(process.execPath, ["server.ts"], {
    cwd: join(ROOT, "..", "agent-chat"), detached: true, stdio: ["ignore", log, log],
    // Hooks off, or Soler would show this chat as an agent working in the terminal it was opened from.
    env: { ...process.env, CMUX_AGENT_CHAT_PORT: "0", CMUX_AGENT_CHAT_TOKEN: token, CMUX_AGENT_CHAT_STATE_FILE: portFile, CMUX_CLAUDE_HOOKS_DISABLED: "1" },
  });
  child.unref();
  for (let i = 0; i < 60; i++) {
    await Bun.sleep(250);
    const port = await readFile(portFile, "utf8").then((text) => Number(JSON.parse(text).port)).catch(() => 0);
    if (!port) continue;
    await Bun.file(portFile).delete();
    const server: Running = { pid: child.pid!, port, token, version };
    await writeAtomic(file, `${JSON.stringify(server)}\n`);
    const opened = await chatUrl(server);
    if (opened) return { server, url: opened };
    break;
  }
  throw new Refusal(`The chat server didn't start. Its log is ${collapseHome(join(at.state, "server.log"))}.`);
}

async function command(args: string[]): Promise<string> {
  const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Refusal(err.trim() || `${args[0]} failed`);
  return out.trim();
}

async function main(name: string | undefined, flags: string[]) {
  if (name === "scan") {
    const result = await scan(at.projectsRoot, at.registry);
    console.log(`${result.total} projects in ${collapseHome(at.registry)}`);
    if (result.added.length) console.log(`Added: ${result.added.join(", ")}`);
    if (result.missing.length) console.log(`Missing: ${result.missing.join(", ")}`);
    if (result.back.length) console.log(`Found again: ${result.back.join(", ")}`);
    return;
  }
  if (name === "setup") {
    const full = await command(["git", "config", "user.name"]).catch(() => "");
    const written = await setup(at.home, full.split(/[\s-]/)[0] || "the user");
    console.log(written.length ? `Wrote ${written.join(", ")} in ${collapseHome(at.home)}` : `${collapseHome(at.home)} is already set up`);
    return;
  }
  if (name === "open") {
    const current = await version();
    if (!existsSync(join(at.home, ".mcp.json"))) throw new Refusal("Run `bun run setup` first.");
    const { url } = await start(current);
    if (flags.includes("--url")) return console.log(url);
    await command([process.env.CMUX_BUNDLED_CLI_PATH || "cmux", "browser", "open", url, "--focus", "true"]);
    console.log("The orchestrator is open beside this terminal.");
    return;
  }
  throw new Refusal("Usage: bun run scan | setup | open");
}

if (import.meta.main) {
  main(process.argv[2], process.argv.slice(3)).catch((error) => {
    console.error(error instanceof Refusal ? error.message : error);
    process.exitCode = 1;
  });
}
