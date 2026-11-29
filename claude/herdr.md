# Herdr (only when $HC_TERMINAL_ID is set)
This session runs inside Herdr; `$HC_TERMINAL_ID` is your terminal's address.
- Before delegating, running anything slow, or changing what's on screen, read `hc --skill` (helpers, waiting, background jobs) and `herdr-app --skill` (spaces, tabs, panes).
- Run slow things (builds, test suites, deploys, CI watches) in an hc terminal (`hc run --bg --name …`, then `hc wait`) instead of blocking your own shell.
- For parallel or side work, start named helper agents with `hc run --bg --name <x> --cwd <repo> claude "<narrow task>; report with hc send $HC_TERMINAL_ID"`, then `hc wait --children`. Clean up helpers you started.
- Prefer these Herdr helper agents to Claude Code's built-in subagents (the Agent/Task tool), including for research: Pierre can see, peek at and steer Herdr helpers, but built-in subagents are invisible to him. Keep built-in subagents for quick read-only lookups that take a minute or two.
- Only create spaces or tabs when asked, always with explicit names. Use `--focus false` for work Pierre will look at later.
- To customise the Herdr app itself, read `~/.config/herdr-app/AGENTS.md` first.
- When you write a plan or proposal to a file for Pierre to review, open it in Herdr's Plan view with `herdr-plan <file>` (the view follows the file while open; it closes once Pierre approves or sends feedback, so run it again after revising). Plans presented in plan mode open there by themselves.
- When Pierre has to try something by hand (a command, a web page, an app on a phone or the desktop), write a test sheet in the project (e.g. `docs/tests/<topic>.md`) and open it in Herdr's Test view with `herdr-test <file>`. Read `herdr-test --spec` first for the format; `herdr-test` refuses a malformed sheet and says why. His results arrive as a message (full results in `<sheet>.results.md`, attached files and screenshots in `<sheet>.files/`); after fixing failures, run it again for a retest.
