# herdr-setup

My setup for running coding agents (Claude Code, Codex) in Herdr: views and
commands that make agents easier to review, test and keep running, and one
set of instructions every agent reads.

## What's inside

| Piece | What it does |
|---|---|
| **Plan view** (`mods/plan`, `hooks/herdr-plan.sh`, `bin/herdr-plan`) | When an agent presents a plan (Claude Code plan mode, or a plan file opened with `herdr-plan <file>`), it opens beside the agent as rendered Markdown. Select a passage to comment on it, then **Request changes** or **Approve** (comments go along with the approval). The view closes once answered. |
| **Test view** (`mods/test`, `bin/herdr-test`) | When the user has to try something by hand, the agent writes a test sheet (`herdr-test --spec` for the format) and opens it with `herdr-test <file>`. Each step gets Pass / Fail / Skip, notes and attached files (screenshots, logs: any file); command blocks get **Run** and **Copy**, links get **Open**. Results go back to the agent as a message and to `<sheet>.results.md`. |
| **Ask view** (`mods/ask`, `bin/herdr-ask`) | When an agent needs several answers at once, it writes a questions sheet (`herdr-ask --spec`) and opens it with `herdr-ask <file>`. Answer types: text, one choice, several choices, file, image, link; every question also takes notes and attachments. Recommended options come pre-selected. |
| **Council** (`bin/herdr-council`, `council/`) | A debate among helper agents, chaired by your main agent (`herdr-council guide`). Seats are a method (how to think, with obligations) plus a lens (what to look at, which inputs). Round 1 is blind; later rounds are anonymous cross-examination; the chair writes a decision memo with a minority report, opened in the Plan view. An auditor on another model scores the debate and proposes library changes. Design and evidence: `docs/council/`. |
| **Restart or bring back agents** (`mods/restart-agents`, `bin/herdr-restart-agents`, `bin/herdr-resume`) | A palette command. **Restart** exits idle agents (Claude Code, Codex) and resumes the same conversations, so they pick up new instructions and hooks. **Bring back**: after a reboot, Herdr's terminals come back as plain shells; this resumes each one's conversation (recorded by the agents' session hooks) and reruns remembered commands (`herdr-resume remember <terminal>`). |
| **Agent adapter** (`lib/agents.sh`) | The one place that knows how each agent is started, resumed and found (Claude Code, Codex). The scripts above and the council ask it in neutral terms; adding an agent means adding a section there. |
| **Instructions for every agent** (`agents/herdr.md`, `bin/agents-md`) | One file, `~/.agents/AGENTS.md`, read by every agent: Claude Code imports it from `~/.claude/CLAUDE.md`, Codex reads it through `~/.codex/AGENTS.md` (a link). Setups own blocks in it (this one: use Herdr helpers rather than invisible subagents, run slow things in hc terminals, open plans and test sheets in the views); the rest is yours. `agents-md sync` refreshes the blocks after a `git pull`. Codex also reads a project's `CLAUDE.md` when it has no `AGENTS.md`. |

## Install

Needs Herdr (`herdr-app`, `hc`), a coding agent (Claude Code, Codex) and `jq` (macOS: `brew install jq`).

```sh
git clone https://github.com/PierreBou91/herdr-setup.git   # anywhere
cd herdr-setup
./install.sh --dry-run   # see what it would do
./install.sh
```

It links everything from the clone into fixed places, so `git pull` updates the
setup in place (views pick up changes the next time they open). Run it again after
moving the clone. Files it would replace are moved to
`~/.cache/herdr-setup/backup-<time>/`, never deleted. Instructions: the first run
moves what `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md` held into
`~/.agents/AGENTS.md` (copies in `~/.cache/agents-md/`), leaves `CLAUDE.md` with one
import line and makes `~/.codex/AGENTS.md` a link; the herdr block is refreshed
from `agents/herdr.md`. After a `git pull`, run `agents-md sync` (or `./install.sh`).
It adds its Claude Code hooks to `~/.claude/settings.json` if they aren't there,
leaving other settings alone.

Then restart agent sessions (palette: **Restart or bring back coding agents**). Codex asks you to trust its new hooks once (`/hooks`).

## Notes

- Works on Linux and macOS (scripts stick to bash 3.2 and BSD tools).
- To keep a command running across reboots (say, a keep-awake command: GNOME
  `gnome-session-inhibit --inhibit idle:suspend sleep infinity`, macOS
  `caffeinate -i`), start it in a Herdr terminal and run
  `herdr-resume remember <terminal>`; the bring-back dialog reruns it.
- Uninstall: remove the links (`~/.local/bin/herdr-*`, `~/.local/bin/agents-md`,
  `~/.claude/hooks/herdr-plan.sh`, `~/.config/herdr-app/mods/{plan,test,restart-agents}`),
  the herdr block in `~/.agents/AGENTS.md` and `~/.agents/blocks/herdr.md`, and the
  hooks in `~/.claude/settings.json`.
