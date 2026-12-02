# Council: BMAD and this setup

## Question
What, if anything, should Pierre's Herdr + Claude Code setup (the herdr-setup repo) take
from the BMAD method, and in what form?

## Options
- A: Take nothing more from BMAD beyond the ideas already in the council design.
- B: Re-implement selected BMAD practices natively in herdr-setup (for example its ticket
  tree of self-contained story specs, or its fresh-reader critique methods), using the
  existing Plan, Test, Ask and council tools.
- C: Install BMAD v7 itself next to this setup and connect it to Herdr (its personas and
  workflows running as Herdr helpers; its planning documents going through the Plan view).
- D: Decide later, after the council view exists and a few councils have run.
(Combinations are allowed: say which.)

## Context
- herdr-setup: README.md, claude/herdr.md (instructions every agent gets), bin/ (herdr-plan,
  herdr-test, herdr-ask, herdr-council...), mods/ (the Herdr views), council/ (the council
  library).
- The council design and the evidence behind it: docs/council/design.md and
  docs/council/research.md (section 4 is about BMAD v7.1 and what practitioners report).
- BMAD itself: https://github.com/bmad-code-org/BMAD-METHOD (README, docs/, skills/, CHANGELOG).
- Pierre: a solo developer with several personal projects in parallel (web apps, an Android
  app, games, tools), each run by Claude Code agents in Herdr. He has plenty of tokens and
  is willing to use them on things that improve quality.

## Constraints
- Must keep working on Linux and macOS, and stay usable from a public repo.
- Pierre reviews plans in the Plan view and tests in the Test view; whatever is adopted
  should fit how he already works rather than replace it.

## Already decided (don't reopen)
- The council itself (design.md) is being built; this question is about BMAD beyond it.
- Herdr helpers, not invisible built-in subagents, for delegated work.
