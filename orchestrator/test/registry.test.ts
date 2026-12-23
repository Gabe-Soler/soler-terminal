import { describe as group, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProjects, parseRegistry } from "../src/registry.ts";
import { describe, findRepos, scan } from "../src/scan.ts";

function tree() {
  const root = join(mkdtempSync(join(tmpdir(), "soler-scan-")), "dev");
  const repo = (path: string, readme?: string) => { mkdirSync(join(root, path, ".git"), { recursive: true }); if (readme) writeFileSync(join(root, path, "README.md"), readme); };
  repo("sites/portfolio", "# Portfolio\n\n![badge](x)\n\nMy **personal** site. More here.\n");
  repo("school/portfolio");
  repo("sites/portfolio/nested");
  repo("sites/node_modules/dep");
  repo("sites/.cache/hidden");
  mkdirSync(join(root, "worktree"));
  writeFileSync(join(root, "worktree", ".git"), "gitdir: elsewhere");
  symlinkSync(join(root, "sites"), join(root, "link"));
  return { root, file: join(root, "projects.yaml"), repo };
}

group("scan", () => {
  test("skips dependencies, hidden folders, nested repos, worktrees and links", async () => {
    const { root } = tree();
    expect((await findRepos(root)).map((path) => path.slice(root.length + 1))).toEqual(["school/portfolio", "sites/portfolio"]);
  });

  test("drafts entries with distinct IDs", async () => {
    const { root, file } = tree();
    expect((await scan(root, file)).added).toEqual(["portfolio", "sites-portfolio"]);
    expect(parseRegistry(readFileSync(file, "utf8")).map((p) => p.description)).toEqual(["", "My personal site."]);
  });

  test("scanning again keeps edits and comments, adds new repos and changes nothing else", async () => {
    const { root, file, repo } = tree();
    await scan(root, file);
    const edited = `${readFileSync(file, "utf8").replace("My personal site.", "Mine now").replace("nicknames: []", "nicknames: [notes] # for class")}`;
    writeFileSync(file, edited);
    expect((await scan(root, file)).added).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(edited);
    repo("new-one");
    expect((await scan(root, file)).added).toEqual(["new-one"]);
    expect(readFileSync(file, "utf8").startsWith(edited.trimEnd())).toBe(true);
  });

  test("marks a missing repo, keeps its details and unmarks it when it's back", async () => {
    const { root, file } = tree();
    await scan(root, file);
    renameSync(join(root, "sites/portfolio"), join(root, "../away"));
    expect((await scan(root, file)).missing).toEqual(["sites-portfolio"]);
    expect(readFileSync(file, "utf8")).toContain("My personal site.");
    renameSync(join(root, "../away"), join(root, "sites/portfolio"));
    expect((await scan(root, file)).back).toEqual(["sites-portfolio"]);
    expect(readFileSync(file, "utf8")).not.toContain("missing:");
  });

  test.each(["projects: [oops", "version: 1\n", "projects: 3\n"])("leaves a file it can't read alone: %p", async (text) => {
    const { root, file } = tree();
    writeFileSync(file, text);
    await expect(scan(root, file)).rejects.toThrow(/left alone/);
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  test("never runs or evaluates what it reads", async () => {
    const { root, file, repo } = tree();
    repo("evil", `$(touch ${root}/pwned) !!js/function 'x': "quoted" # not a comment\n`);
    await scan(root, file);
    expect(existsSync(join(root, "pwned"))).toBe(false);
    expect(parseRegistry(readFileSync(file, "utf8")).find((p) => p.id === "evil")?.description).toContain('"quoted" # not a comment');
  });
});

test.each([
  ["---\ntitle: x\n---\n# Hi\n\nReal text here now.", "Real text here now."],
  ["```sh\nnpm install some thing\n```\n<div>\n\nA [linked](http://x) tool for `code`.", "A linked tool for code."],
  ["# T\n\nA tool that wraps its\nlines at eighty. Then more.\n\nNext.", "A tool that wraps its lines at eighty."],
  ["# Only a title\n- a list item here", ""],
  [`${"word ".repeat(60)}`, `${"word ".repeat(27)}word…`],
])("describes %p", (markdown, expected) => expect(describe(markdown)).toBe(expected));

group("finding a project", () => {
  const projects = parseRegistry(`
projects:
  - {id: acme-site, path: /a, nicknames: [my site], description: Company pages}
  - {id: portfolio, path: /b, nicknames: [my site, personal], description: Notes on robotics}
  - {id: site, path: /c, nicknames: [], description: ""}
`);
  const ids = (query: string) => findProjects(projects, query).projects.map((p) => p.id);
  test("matches names loosely", () => { expect(ids("Acme Site")).toEqual(["acme-site"]); expect(ids("PERSONAL")).toEqual(["portfolio"]); });
  test("returns every project a name could mean", () => { expect(ids("my site")).toEqual(["acme-site", "portfolio"]); });
  test("an exact name beats a partial one", () => expect(ids("site")).toEqual(["site"]));
  test("falls back to descriptions, and to nothing", () => { expect(ids("the robotics project")).toEqual(["portfolio"]); expect(ids("zebra")).toEqual([]); expect(ids("my project")).toEqual([]); });
});
