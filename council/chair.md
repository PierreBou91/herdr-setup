# Chairing a council

You are the chair. Members (helper agents) examine a question independently, then
answer each other; you moderate and write the decision memo. Pierre decides. The
script `herdr-council` handles the mechanics; you handle the content. Read this whole
guide before starting. Design and evidence: docs/council/design.md and research.md in
the herdr-setup repo (`herdr-council library` prints where the library lives).

## The rules that matter most
- **Round 1 is blind and is the core.** Most of a council's value comes from
  independent positions. Never show a member another position before round 2.
- **Stay neutral until the memo.** Don't state or hint at a leaning in briefs, questions
  or notes. Ask questions; don't argue.
- **Agreement is cheap.** Similar agents converge even when nobody asks them to. Treat
  fast or unanimous agreement as a warning, not a result.
- **Never drop a position silently.** Every round-1 stance is either carried into the
  memo or set aside with a stated reason. Unresolved objections go in the minority report.
- **Small and short.** 3–5 seats, 1–2 cross-examination rounds; stop when nothing new is
  said or no stance moved. Pierre can ask for more.

## 0. Before a new council
Run `herdr-council log --pending`. If past councils have no recorded outcome and are a few
weeks old, ask Pierre how those decisions turned out (one questions sheet), and record each
with `herdr-council outcome <dir> "<what happened>"`. Outcomes are the only way to learn
whether councils give better decisions than a single answer.

## 1. Brief
`herdr-council new "<topic>"` creates `docs/council/<date>-<slug>/` in the current project
with brief.md and seats.json templates. Fill brief.md:
- **Question:** one question, answerable by a decision or verdict.
- **Options:** label them A, B, C… when there are options (members start their stance with
  the letter; it makes positions comparable and measurable). Include "defer / do nothing"
  when realistic.
- **Context:** what members need; point to files and links rather than pasting them.
- **Constraints** and **Already decided (don't reopen)**.

If information is missing that only Pierre has, ask him first with a questions sheet
(`herdr-ask`, see `herdr-ask --spec`): several questions at once, your recommendations
pre-selected, files and links welcome.

**Before convening, list the facts that would change the decision and that only Pierre or
the user holds** (e.g. why a piece of work stopped). Ask them in that questions sheet first,
so the brief carries the answers. If you can't get them, convene at most 3 seats in the fast
lane and put the missing fact first in the memo's Decisions.

## 2. Seats
A seat = **method** (how it thinks, with obligations) + **lens** (what it looks through,
and its inputs) + model + effort + program. `herdr-council library` lists them.
- 3–5 seats. Most seats use the **analyst** method with **different lenses**.
- **Different inputs beat different roles**: give each seat its own starting files in
  `inputs` (the risk seat: deploy config and auth code; the user seat: screens and docs…).
- Add **evidence** when the question turns on facts, **options** when the brief's options
  look narrow. Keep **premortem** and **challenger** for later rounds (see 4).
- Models: strong models for every member (a weaker model "for variety" drags the others
  down). Default: opus, high effort; Pierre is happy to mix in fable (also strong).
- Program: `claude` or `codex` (any agent known to `lib/agents.sh`). A Codex seat brings
  another model family; give it a Codex model (e.g. `gpt-6.2-sol`) or a Claude name to
  mean Codex's default model. Effort: low, medium, high, xhigh (max = xhigh for Codex).
- **A method or lens the library lacks?** Write it into the seat as `method_text` or
  `lens_text` (same shape as the library files: what it does, obligations), and ask Pierre
  whether to **keep** it in the library or use it **one-off**. Kept ones are saved as
  `council/methods/<name>.md` or `council/lenses/<name>.md` in herdr-setup.

seats.json:
```json
{ "fast": false, "max_rounds": 3,
  "seats": [ { "id": "s1", "method": "analyst", "lens": "risk", "model": "opus",
               "effort": "high", "program": "claude", "inputs": ["deploy/", "src/auth.rs"] } ] }
```
For a new method or lens, also give `method_summary` / `lens_summary` (one line) and
`method_when` / `lens_when` (when to seat it), so it reads well in the library.

**Confirm the seats with Pierre in the Council view:** `herdr-council view <dir>` opens it
in its own tab, on the setup screen. He ticks seats in or out, changes methods, lenses,
models and efforts, marks new methods or lenses **keep** or **one-off**, sets the fast lane
and max rounds, and clicks **Convene**. You then get a message summarising his choices:
run `herdr-council start <dir>` (it skips left-out seats and saves kept methods or lenses to
the library). If the view can't be used, ask with a questions sheet (`herdr-ask`) instead.
`start` refuses while processor boost is on.

## 3. Round 1
`herdr-council start <dir>`, then `herdr-council wait <dir>` until it says complete
(repeat it if it times out; it returns early if a member stopped without writing: read its
screen with `hc read`, nudge it with `hc send`). Read every position.

**Fast lane** (`"fast": true`, for small questions): skip to the memo after round 1.

## 4. Cross-examination
After each round, decide:
- **Unanimous or nearly in round 1?** Add a challenger or pre-mortem pass before anything
  else: write the method into a seat (`herdr-council round <dir> --only <seat>` with a
  chair note asking that seat to apply the premortem/challenger method), or ask all seats
  to do it. Stance letters show only each seat's leading choice: before calling a round
  unanimous or split, compare the stances themselves and the options each one names
  (`measure` lists them, e.g. `A+D` for "D now, then A").
- **`max_rounds` is 1 and round 1 is nearly unanimous?** Don't close on the cap: run one
  `--only` seat with the challenger method on the majority path, or say in the memo's first
  line that the result is untested and ask Pierre whether to raise the cap.
- **Find the cruxes**: the 1–3 points where positions really differ and that would change
  the decision. Write `r<N+1>/chair.md` before starting the round:
  ```markdown
  ## all
  The cruxes: … Answer the other positions on these first.
  ## s2
  Position Y claims (Y:C3) that … You haven't addressed it: do you accept it?
  ```
  Use the **labels of the coming round** in your questions only after starting it
  (`herdr-council status` shows them); before that, refer to claims by content.
  Simplest: address cruxes by content in `## all`, and use seat ids only as section names.
- `herdr-council round <dir>` (or `--only s1,s3` to ask some seats), then `wait`.
- **Stop** when: no stance moved and nothing new was said in the last round, the cruxes are
  answered, or max_rounds is reached. Don't run rounds just to reach agreement: lasting
  disagreement is a result.

Pierre may queue notes (`herdr-council note`) at any time; the script adds them to the next
round's packets as "Pierre adds". Take them into account in your questions too.

## 5. Memo
Run `herdr-council measure <dir>`, then write `memo.md` from the **whole debate**, not just
the last round:
```markdown
# Council memo: <topic>
**Recommendation:** <one line> (confidence: low / medium / high)

## Why
## Where the council agreed
## Facts checked / not checked
<every fact two or more seats rely on, marked checked (against a primary source) or
unchecked; never state an unchecked fact as agreed>
## Disagreements and minority report
<every unresolved objection, who held it (by seat), and why it wasn't adopted; and each
seat's strongest counter-argument against the recommended path>
## Positions set aside
<every round-1 stance not carried into the recommendation, with the stated reason>
## Decisions for Pierre
<objections to the premise itself, and choices the council can't make>
## What would change this
## Next steps
## Record
Seats, rounds, round-1 majority vs final, link to measures.md.
```
Mark assigned objections (premortem, challenger) as assigned. Then open it for Pierre:
`herdr-plan <dir>/memo.md`.

## 6. After Pierre answers
- **Approved:** close the members (`herdr-council close <dir>`), start the audit
  (`herdr-council audit <dir>`; it runs on a different model from yours by default; with
  Codex installed, `--program codex` gives an auditor from another model family), and
  when it reports, log the council (`herdr-council log <dir>`).
- **Sent back** with a reason or angle: write it into `r<N+1>/chair.md` (`## all`), run 1–2
  more rounds, revise the memo, open it again.
- You may send it back yourself before Pierre sees it, but write why in the memo's Record;
  the auditor checks it.
- **Improvement loop.** When the auditor reports, open its proposals for Pierre:
  `herdr-plan <dir>/audit.md`. He approves or comments in the Plan view. Don't edit the
  library yourself: hand what he approved, with his comments, to the Herdr agent (the one
  working in the herdr-setup repo): `herdr-council improve <dir> "<proposals approved, his
  comments>"`. It finds that agent, or starts a helper there if none is running; it applies
  the changes, commits and reports back to you. If he approved nothing, skip this. Then log
  the council (`herdr-council log <dir>`; the log is private to this machine).
