<h1 align="center">Soler</h1>
<p align="center">cmux with a VS Code-style file explorer, and live diffs of the files your AI agents are editing</p>

## What is Soler?

Soler is a personal fork of [cmux](https://github.com/manaflow-ai/cmux), the Ghostty-based macOS terminal with vertical tabs and notifications for AI coding agents. It adds a file explorer and agent-aware views, so you can browse a repo and watch Claude or Codex change it without keeping VS Code open.

Everything in cmux still works. Soler adds the following:

- **Explorer column.** A file tree sits between the workspace tabs and the terminal, styled like VS Code's Explorer. It follows the focused terminal's folder and colours files by git status. Files your `.gitignore` excludes are dimmed. The tree updates live as files change anywhere in it. Toggle it with **⌃⌘E**.
- **One side pane.** Links and files you Command-click in a terminal, files from the Explorer and the agent's Changes tab all open in one pane beside your terminals, instead of adding a new split each time. Something that's already open is shown again, not opened twice.
- **Preview tabs.** Command-click a link, or single-click a file in the Explorer, to open it in a **Preview** tab that the next one replaces. Command-clicking leaves your keyboard in the terminal. A preview stays open once you double-click its tab, pin or move it, edit the file, or click or type in the page. To open a tab that stays from the start, use **⌘⇧-click** on a link or double-click a file.
- **Agent markers.** Files an agent edited in the last 15 minutes get a dot. Folders containing them get one too, so collapsed folders show where the work is.
- **Branch and commit graph.** The current branch sits at the top of the Explorer, with ↑/↓ counts of commits to push and pull and a dot when there are uncommitted changes. Click it to search and switch branches. The **Graph** section under the file tree shows history like VS Code's Source Control Graph: coloured branch lanes, merges, and branch, remote and tag labels. Click a commit to list its files, and click a file to see its red/green diff for that commit. Both update on their own when you commit, switch or fetch.
- **Follow-agent mode.** Click the eye at the top of the Explorer to turn it on. While an agent edits, each file it touches opens beside the agent's terminal without taking focus. The file shows as a live diff against its last commit: removed lines in red, added lines in green, with new lines appearing one at a time. Files edited together open together, up to three stacked panes, then as tabs. **Show File** in a pane's header switches back to the normal editor.
- **Command Mode (beta).** One chat, on **⌃⌘J**, that starts and follows Claude Code across your projects. You can type or talk to it. See [Command Mode](#command-mode-beta).
- **`cmux files` CLI.** Agents and scripts can drive the Explorer:

  ```bash
  cmux files state                 # root, branch, selection, follow mode, recent agent edits
  cmux files graph --limit 20      # print the commit graph shown under the tree
  cmux files tree --depth 2        # print the tree
  cmux files reveal src/app.ts     # expand to a file and select it
  cmux files open README.md --pin  # open a file as a pinned tab
  cmux files show | hide | toggle  # show or hide the Explorer column
  cmux files follow on | off       # turn follow-agent mode on or off
  ```

## Command Mode (beta)

Press **⌃⌘J** and ask for what you want, like "fix the typo in the website's readme". The chat finds the project, starts a Claude Code worker in its own workspace and tells you when it's done.

[![Three pages built side by side by voice. Click to watch the demo.](site/demo.jpg)](https://gabe-soler.github.io/soler-terminal/#command-mode)

- **Several projects at once.** Each worker is listed at the top of the chat as Working, Needs you, Idle or Exited. Click one to go to its pane.
- **It comes to you.** It says when a worker finishes, has a question or stops, without being asked.
- **Voice.** Press **Talk** to speak instead of typing, and talk over a reply to stop it. **⌥M** mutes. Listening and speaking both happen on your Mac, and only the text goes to Claude.

Workers edit your real files using your own Claude Code settings, so commit your work first. The chat is told to explain risky steps and wait for your yes, but that's an instruction to Claude, not a guarantee. The [orchestrator README](orchestrator/README.md#what-the-code-enforces) lists what the code itself enforces.

It's early, and has only been used on one Mac so far.

### Set it up

You need Soler [installed](#run-soler-locally), [Claude Code](https://claude.com/claude-code) logged in, and [Bun](https://bun.sh) (`brew install bun`). Then:

```bash
cd ~/soler-terminal/agent-chat && bun install
cd ../orchestrator && bun install
bun run scan     # lists the git projects in ~/Developer
bun run setup
```

If your projects are somewhere else, say where: `SOLER_PROJECTS_ROOT=~/code bun run scan`. The list is `~/Developer/projects.yaml`, and you can edit it. The chat only opens projects on it.

For voice, build it once. This downloads about 1.1 GB of speech models:

```bash
~/soler-terminal/voice/build.sh
```

Then press **⌃⌘J** in Soler.

## Run Soler locally

Soler is built from source on your own Mac. You need an Apple Silicon Mac (M1 or later) and about 30 minutes for the first build. No Apple developer account is needed: the app is signed on your Mac and is meant for your own use.

### 1. Install the tools (once)

1. Install **Xcode** from the App Store and open it once to accept the license. Then, in Terminal:

   ```bash
   xcodebuild -downloadComponent MetalToolchain
   ```

2. Install **Rust**:

   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```

3. Install **Zig 0.16.0**:

   ```bash
   mkdir -p ~/.local/zig
   curl -L https://ziglang.org/download/0.16.0/zig-aarch64-macos-0.16.0.tar.xz | tar -xJ -C ~/.local/zig
   ```

You don't need Go. It's only used by cmux Cloud's VPN, which a locally signed build can't use.

### 2. Get the code (once)

```bash
git clone https://github.com/Gabe-Soler/soler-terminal.git ~/soler-terminal
cd ~/soler-terminal
export PATH="$HOME/.local/zig/zig-aarch64-macos-0.16.0:$HOME/.cargo/bin:$PATH"
./scripts/setup.sh
```

`setup.sh` fetches the submodules and the prebuilt Ghostty terminal library.

### 3. Build and install

Run this from macOS's **Terminal** app, not from inside Soler, because installing quits Soler:

```bash
cd ~/soler-terminal && ./scripts/soler-install.sh
```

The script builds Soler, installs it as `/Applications/Soler.app` and opens it. The first build takes a while; later ones are faster.

On first launch macOS may say the app is from an unidentified developer. Right-click **Soler** in Applications, choose **Open**, then **Open** again. You only need to do this once.

### Updating

Pull the latest code, then run the install script again:

```bash
cd ~/soler-terminal && git pull && ./scripts/soler-install.sh
```

Two options: `--skip-build` reinstalls the last build without compiling again, and `--no-open` doesn't open the app afterwards.

The script only ever touches Soler. It refuses to replace anything at `/Applications/Soler.app` that isn't Soler, and never quits or overwrites a regular cmux install.

### What the installed app has switched off

The install step names the app Soler in the menu bar and switches off the parts of cmux that talk to cmux's servers. It does this with cmux's own administrator policies, so they're enforced everywhere and Settings shows them as managed:

| Policy | Effect |
| --- | --- |
| `DisableTelemetry` | No crash reports or anonymous analytics are sent. |
| `DisableAutoUpdate` | Soler never offers to replace itself with an official cmux release. |
| `DisableCloud` | cmux Cloud machines and the Cloud VPN are hidden. They need cmux's servers. |
| `DisableRemoteControl` | No iOS companion pairing. |

To change the list, edit `POLICIES` in `scripts/soler-install.sh` and reinstall.

### Good to know

- **Soler runs alongside cmux.** Its bundle ID is `com.cmuxterm.app.debug.gmux` (Soler was called GMUX at first, and keeping the ID keeps your settings), so it keeps its own settings and sessions.
- **The app is signed on your Mac.** It isn't notarized by Apple, which is why the first launch shows a warning. Nothing else differs.
- **Sign-in does nothing.** The account menu may still appear, but there is no cmux backend behind a local build.
- **Live diffs compare against the last commit.** A line the agent added and later changed fades out instead of turning red. Edits made through shell commands such as `sed` aren't followed. Only the agent's edit tools are.

### Dev builds

For a debug build while working on Soler itself:

```bash
CMUX_DEV_BACKEND_MODE=local ./scripts/reload.sh --tag explorer
open -n ~/Library/Developer/Xcode/DerivedData/cmux-explorer/Build/Products/Debug/"cmux DEV explorer.app"
```

First run the `export` lines in `scripts/soler-install.sh`. See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and the rest of the contributor workflow.

## Upstream

Soler tracks [manaflow-ai/cmux](https://github.com/manaflow-ai/cmux). For cmux's own features, docs and keyboard shortcuts, see [cmux.com/docs](https://cmux.com/docs/getting-started). The translated `README.*.md` files describe upstream cmux, not Soler.

## License

Soler is a modified version of cmux and keeps its license: [GPL-3.0-or-later](LICENSE), with the server directories listed in [LICENSE](LICENSE) under the [Business Source License 1.1](web/LICENSE). Copyright in the original cmux code belongs to Manaflow, Inc. and its contributors.
