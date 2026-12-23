# Soler orchestrator

One chat that starts and follows Claude Code workers across your projects. It has no tools of its own beyond the ten in `src/server.ts`: it can't edit files or run commands, and it can only open projects on your list.

You need Soler, [Bun](https://bun.sh) and a logged-in `claude`. Run these from this folder:

```bash
bun install
(cd ../agent-chat && bun install)
bun run scan    # list your repos in ~/Developer/projects.yaml
bun run setup   # create ~/.config/soler/orchestrator
bun run open    # from a terminal inside Soler
```

- **Project list:** edit nicknames and descriptions in `projects.yaml` whenever you like. Scanning again adds new repos and marks missing ones, and leaves the rest alone.
- **Role:** `CLAUDE.md` in the orchestrator's folder is yours to edit. `setup` never replaces it.
- **Restarts:** run `bun run open` again after restarting Soler or editing the role. The conversation carries on, in a new pane.
- **News:** the chat tells you when a worker finishes, needs an answer or stops unexpectedly. It waits until you've stopped typing, and only reports workers it started.
- **Approvals:** workers use your normal Claude settings, so in auto mode most tasks run without asking. The orchestrator checks with you before anything risky.

## What the code enforces

| Rule | Where |
| --- | --- |
| A permission can only be answered `once` or `deny`, and a plan `manual` or `deny` | `Orchestrator.reply` |
| An answer needs words from your latest message, sent after you were told about the request | `Consent.require` |
| It asks before sending to a worker you've typed in, stopped or left a draft in | `Orchestrator.takeover`, `occupied` |
| Text never goes to a worker that's showing a prompt | `Orchestrator.refuseUnlessTypable` |
| It only closes workspaces it opened, when they're idle | `Orchestrator.closeWorker` |
| It only opens folders on the project list | `resolveProject` |

The consent check proves you replied with those words. Whether they mean yes is still Claude's reading. There's also a moment between checking a worker's message box and sending, when something you start typing could be lost.

`bun run check` runs the type check and tests. They use a pretend Soler, so they open nothing.
