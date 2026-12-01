# herdr-setup

My setup for running Claude Code agents in Herdr: views and
commands that make agents easier to review, test and keep running.

## What's inside

| Piece | What it does |
|---|---|
| **Plan view** (`mods/plan`, `hooks/herdr-plan.sh`, `bin/herdr-plan`) | When an agent presents a plan (Claude Code plan mode, or a plan file opened with `herdr-plan <file>`), it opens beside the agent as rendered Markdown. Select a passage to comment on it, then **Request changes** or **Approve** (comments go along with the approval). The view closes once answered. |
| **Test view** (`mods/test`, `bin/herdr-test`) | When the user has to try something by hand, the agent writes a test sheet (`herdr-test --spec` for the format) and opens it with `herdr-test <file>`. Each step gets Pass / Fail / Skip, notes and attached files (screenshots, logs: any file); command blocks get **Run** and **Copy**, links get **Open**. Results go back to the agent as a message and to `<sheet>.results.md`. |
| **Ask view** (`mods/ask`, `bin/herdr-ask`) | When an agent needs several answers at once, it writes a questions sheet (`herdr-ask --spec`) and opens it with `herdr-ask <file>`. Answer types: text, one choice, several choices, file, image, link; every question also takes notes and attachments. Recommended options come pre-selected. |
| **Council** (`bin/herdr-council`, `council/`) | A debate among helper agents, chaired by your main agent (`herdr-council guide`). Seats are a method (how to think, with obligations) plus a lens (what to look at, which inputs). Round 1 is blind; later rounds are anonymous cross-examination; the chair writes a decision memo with a minority report, opened in the Plan view. An auditor on another model scores the debate and proposes library changes. Design and evidence: `docs/council/`. |
| **Restart or bring back agents** (`mods/restart-agents`, `bin/herdr-restart-agents`, `bin/herdr-resume`) | A palette command. **Restart** exits idle Claude agents and resumes the same conversations, so they pick up new instructions and hooks. **Bring back**: after a reboot, Herdr's terminals come back as plain shells; this resumes each one's Claude conversation (recorded by a Claude hook) and reruns remembered commands (`herdr-resume remember <terminal>`). |
| **Instructions for agents** (`claude/herdr.md`) | Imported into `~/.claude/CLAUDE.md`: use Herdr helpers rather than invisible subagents, run slow things in hc terminals, open plans and test sheets in the views. |

## Install

Needs Herdr (`herdr-app`, `hc`), Claude Code and `jq` (macOS: `brew install jq`).

```sh
git clone https://github.com/PierreBou91/herdr-setup.git   # anywhere
cd herdr-setup
./install.sh --dry-run   # see what it would do
./install.sh
```

It links everything from the clone into fixed places, so `git pull` updates the
setup in place (views pick up changes the next time they open). Run it again after
moving the clone. Files it would replace are moved to
`~/.cache/herdr-setup/backup-<time>/`, never deleted. In `~/.claude/CLAUDE.md` it
adds (or replaces) only a block between `# >>> herdr >>>` markers holding one line,
`@~/.claude/herdr.md`; it adds its Claude Code hooks to `~/.claude/settings.json`
if they aren't there, leaving other settings alone.

Then restart Claude sessions (palette: **Restart or bring back Claude agents**).

## Notes

- Works on Linux and macOS (scripts stick to bash 3.2 and BSD tools).
- To keep a command running across reboots (say, a keep-awake command: GNOME
  `gnome-session-inhibit --inhibit idle:suspend sleep infinity`, macOS
  `caffeinate -i`), start it in a Herdr terminal and run
  `herdr-resume remember <terminal>`; the bring-back dialog reruns it.
- Uninstall: remove the links (`~/.local/bin/herdr-*`, `~/.claude/hooks/herdr-plan.sh`,
  `~/.claude/herdr.md`, `~/.config/herdr-app/mods/{plan,test,restart-agents}`), the
  herdr block in `~/.claude/CLAUDE.md` and the hooks in `~/.claude/settings.json`.
