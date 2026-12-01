# Council: design (draft for review)

**Status:** draft for Pierre's review. Builds on our brainstorm and on `docs/council/research.md` (about 60 sources), which changed several of my earlier proposals. Those changes are marked **↺**.

## What the research changes

1. **↺ Roles are methods, not personalities.** Giving a model a persona ("you are a cynical skeptic") has no measured effect on quality. What works is a *method with obligations*: "list at least 8 located reasons this fails", or "for each claim: its evidence, what's missing, what would change it". BMAD dropped its personas for this reason after A/B testing.
2. **↺ Variety of inputs matters more than variety of roles.** The best-supported gain (InfoDelphi) came from giving members *different information*: different files, lenses or evidence. Removing that difference removed most of the gain.
3. **Most of the value is in the blind first round.** Much of what's credited to debate actually comes from collecting independent answers. Talking to each other helps only under certain conditions. So round 1 is the core, and the record must show whether the later rounds actually changed anything.
4. **The main failure is giving in to peers.** Correct answers flip to wrong ones more often than the reverse, and agents converge even when nobody asks them to. Measures that work: anonymous positions during cross-examination, an explicit "kept / changed, and because of which argument" in every reply, never silently dropping a round-1 position, and treating fast unanimity as a warning sign.
5. **Small and short beats big and long.** 3–5 members and 1–2 cross-examination rounds, stopping early once nothing new is said. This is about *quality*, not cost: extra rounds mostly recalibrate, and longer contexts hurt. You can still raise both.
6. **Real dissent beats assigned dissent.** A member told to play devil's advocate is weaker than one that truly disagrees. Assigned objections stay useful for stress tests, but the memo labels them as assigned.
7. **The auditor must not grade its own side.** Models prefer their own outputs, so the auditor runs on a different model from the chair. With only Claude here, a different Claude model is the stand-in until other providers arrive.

## The flow

1. **Convene.** In any space, you ask the main agent (the chair) for a council on a topic. It writes `brief.md`: the question, context, constraints, what's already decided (so members don't reopen it), and the options so far.
2. **Questions (optional), through the new Ask view** (`herdr-ask <file>`). This is a general tool, also useful outside councils. A questions sheet has answers of the following types: text, single choice, multiple choice, file(s), image, link. Any question also takes attachments. Recommended answers come pre-filled. The answers come back as a message and in `<sheet>.answers.md`, with files copied next to it (as in the Test view).
3. **Seating, in the Council view.** The chair proposes seats. A **seat = method + lens + model + effort + program**, where the lens is what the seat looks through and which inputs it gets. You tick seats, change models and efforts, and edit or add seats. The chair can propose a **new method or lens**: you read and edit its text, then choose **keep** (saved to the library) or **one-off** (used only in this council). Then click **Convene**.
4. **Round 1, blind.** Each member gets the brief plus its lens and inputs, and writes its position in a fixed format (below) with a confidence level. Nobody sees anyone else's position. The script records the round-1 majority.
5. **Early-unanimity check.** If round 1 is unanimous, or nearly, the chair runs a **consensus challenger** or **pre-mortem** pass before going on.
6. **Cross-examination, 1–2 rounds by default.** Positions are shown **anonymously** as A, B, C… in shuffled order. Each member answers the others' arguments and states **kept / changed** for each point, naming the argument that changed its mind. The chair identifies the real points of disagreement and sends targeted questions to specific members. It states no opinion of its own until the memo. It stops early when nothing new is said or no position has moved.
7. **Your notes, without stopping anything.** At any time you can type a note in the Council view, to everyone or to one member. It's queued and added to the next round as "Pierre adds: …". **Wrap up now** ends the debate at the next round boundary.
8. **Memo, in the Plan view.** The chair builds it from the whole debate, not just the last round. **Every round-1 position is either kept or dismissed with a stated reason.** Every unresolved objection goes to the minority report. An objection to the premise itself becomes a **decision for you**, not a footnote. You approve, comment, or **send back** with a reason or a new angle for 1–2 more rounds. The chair can also send back on its own, with a stated reason that the auditor checks.
9. **Audit.** Computed measures plus a judging auditor (see the audit section). The audit proposes concrete edits to methods, lenses or the procedure; you approve them in the Plan view, and they land in the library.

Small questions can take a **fast lane**: one blind round, then the memo, with no cross-examination.

## Position format (what makes the view and the measures possible)

Each member writes `rN/<seat>.md` with a small header the script can read:

```markdown
---
seat: risk          # replaced by A/B/C in what other members see
round: 2
stance: "Option B: sync through our server"
confidence: 0.7
changed: [{ point: "P3", from: "against", to: "for", because: "A's point about offline edits" }]
---
## Claims
- [C1] … (evidence: src/sync.rs:120, link, measurement…)
## On the others' positions
- On B's [C2]: disagree, because …
## What would change my mind
- …
```

Claim IDs and kept/changed entries feed the stance board and the measures. The body stays free-form.

## Parts to build

| Part | What it is |
|---|---|
| `herdr-ask` + **Ask view** (`mods/ask`) | Questions sheet → form → answers message and file. Spec via `herdr-ask --spec`. |
| `herdr-council` (script) | Handles the mechanics so the chair can't get them wrong: `new` (creates the folder), `convene` (starts the members), `round` (builds each member's anonymised packet, sends it, waits for all files), `note`, `measure`, `close` (stops the members), `audit`. The **chair decides the content** (cruxes, questions, stopping, memo); **the script handles plumbing, anonymisation and records**. |
| **Council view** (`mods/council`), full tab | **Setup:** brief, seats with model, effort and program, new method or lens. **Live:** coloured timeline by round, **stance board** (members × disputed points: agree / disagree / changed), member strip with status and peek, note box, Wrap up now. **After:** memo link, audit scores. Members show under their real names for you; anonymity applies only to what they see. |
| **Library** (`council/methods/`, `council/lenses/` in herdr-setup) | One Markdown file each: what it does, its obligations, when to seat it. Synced to the laptop with the rest. |
| **Chair instructions** (`claude/council.md`, imported) | How to run a council: the protocol above, the anti-conformity rules, the memo format. |
| **Audit** (`herdr-council audit`) | Computed measures plus an auditor helper with a written rubric; writes `audit.md` and proposes library edits. |

Programs: each seat has `program: claude` for now. The script maps model and effort per program, so adding Codex or Gemini later means adding one small adapter. Nothing else in the design depends on Anthropic.

## Seed library

**Methods (how a seat thinks; each has obligations):**

| Method | Obligation | Seat it when |
|---|---|---|
| **Independent analyst** (the default) | Gives a position with confidence, reasons with evidence, and what would change its mind | Always; most seats use it, each with a different lens |
| **Evidence checker** | For each important claim on the table: evidence, what's missing, how to check it | The question turns on facts or the stakes are high |
| **Pre-mortem** | "It's 6 months later and this failed": at least 6 concrete failure stories, each tied to the plan | Once a front-runner emerges, or on early unanimity |
| **Consensus challenger** | Names the hidden assumption behind each point everyone agrees on and tests it | Round 1 agrees too quickly (triggered automatically) |
| **Option generator** | Reframes the problem; at least 3 options not yet on the table | Early, when the options look narrow |

**Lenses (what a seat looks through, and its inputs):**

| Lens | Looks at | Gets as inputs |
|---|---|---|
| **Pragmatist** | The simplest thing that works now; what to drop | The brief, the current code |
| **Long term** | Structure, how it ages, what it locks in | Architecture docs, dependencies |
| **Risk & security** | Data, privacy, failure and recovery, ranked by likelihood × impact | Deployment and infrastructure config, data flows |
| **User** | Friction and real needs of whoever uses the result | User-facing screens and docs, feedback |

Outside the debate: the **Chair** (your main agent; moderates and writes the memo) and the **Auditor** (after the debate, on a different model).

## Audit and improvement

- **Computed by the script:**
  - position changes per member and per round, with their cause
  - the round where disagreement collapsed, and whether that happened before any new evidence
  - round-1 positions that were later lost
  - novelty per round, as a simple text-overlap measure, since we have no local embedding model
  - members who *say* they agree but don't change position
  - unresolved objections missing from the memo
  - turns and time
- **Judged by the auditor against a rubric:**
  - engagement: does each reply answer specific claims?
  - use of evidence
  - whether each member actually applied its method
  - the multi-agent failure types from the MAST list
- **Its output:** `audit.md` with scores and up to 3 concrete proposals (edit a method's text, adjust a default). You approve them in the Plan view, and they're committed to the library.
- **Outcomes:** each council goes into a log (`council/log.md` in herdr-setup: topic, date, decision, scores). Later you can record how the decision turned out (`herdr-council outcome <id> "…"`). That's the only way to know whether councils beat a single answer; without it, the audit measures process only.

## Build order

1. **Ask view + `herdr-ask`**: useful on its own right away. Test it with a sheet, as we did for the Test view.
2. **`herdr-council` + library + chair instructions**, with only the files as output (no view yet). Run one real council on a real question of yours to tune the protocol.
3. **Council view**: setup, live timeline, stance board, notes.
4. **Audit + measures + log + outcomes.**
5. Later, separately: what to borrow from BMAD (below).

## Decisions for Pierre

- **A. Seats as method + lens** (replacing my earlier persona roles), following the research. *Recommended.*
- **B. Defaults:** 3–5 members, 1–2 cross-examination rounds, early stop when nothing new is said, all adjustable in the setup. *Recommended*, for quality rather than cost.
- **C. Anonymous positions in cross-examination** (you still see real names). *Recommended.*
- **D. Auditor on a different model from the chair** (a different Claude model for now). *Recommended.*
- **E. Where records live:** each council's files in the project (`docs/council/<date>-<topic>/`); the library and the log in herdr-setup, so improvements sync. *Recommended.*
- **F. Fast lane** (blind round + memo) for small questions. *Recommended*, chosen by the chair and visible in the setup.
- **G. Build order** as above, starting with the Ask view. *Recommended.*

## BMAD: what to borrow later

BMAD is at v7.1 (released yesterday). Its maintainers have moved in the same direction as this research: fewer personas, methods instead of characters, independent "fresh readers" that can't see each other, minimum finding counts, and set-aside findings that must give a reason and stay visible. Those ideas are already in this design. Its heavy planning chain is reported to be very expensive and too much ceremony for products that change fast. My take: don't install BMAD, but later borrow its **ticket tree** (each story is a self-contained spec a helper can execute) for big builds in your projects, with the Plan view approving the planning documents and the Test view as QA.
