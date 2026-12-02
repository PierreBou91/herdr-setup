# Library changes proposed by the audits of the BMAD council

Two audits ran on this council: Sonnet (`audit.md`, 17/20) and Fable (`audit-fable.md`, 17/20).
Below, their proposals merged into concrete edits, each with the evidence. Approve to apply all,
or comment on the ones to drop or change. Nothing changes in the library until you approve.

## 1. Facts only Pierre has: ask him before the next round, through the right channel
*Both audits.* Three round-1 positions said the answer turned on one fact only Pierre knew
(are multi-helper builds common?). I asked in chat during round 2, didn't wait, and never queued
it as a note, so no member saw it; round 2 asked every seat to argue both branches instead.

**Edit `council/chair.md`:**
- §1 (brief), add: "Before seating, list the facts only Pierre has that could flip the answer, and
  ask them in the setup (questions sheet) so the brief carries them."
- §4, new bullet after "Find the cruxes": "**A crux that is a fact only Pierre has?** Ask him
  before starting the next round (questions sheet; a single quick one can be asked in chat) and
  wait. Put his answer in `## all` and queue it with `herdr-council note`. Don't ask the seats to
  argue both branches of something he can settle in a line."

## 2. Run the challenge as its own round, and never present untested material as tested
*Both audits.* The challenge to "never C" ran in the same round as everyone else's answers, so no
other seat saw it, yet the memo said "all four, after a challenge". s3's Plan-view idea and s4's
verdicts also first appeared in the last round and were answered by no one.

**Edit `council/chair.md`:**
- §4, "Unanimous or nearly in round 1?" bullet: "Run this pass as **its own round**
  (`herdr-council round <dir> --only <seat>`), then run the cross-examination round, whose packets
  carry the challenge, so the others answer it."
- §4 stop rule, add: "Not met while the last round brought new material (a challenge, a new
  proposal, an evidence verdict) that the other seats haven't answered: run one short
  `--only` round on it, or stop and label it."
- §5 memo, add: "Label everything that first appeared in the last round as **untested by the other
  seats**. Don't describe a check that didn't happen."

## 3. Evidence: say whether a source was read directly or through a summary
*Sonnet.* "9 of 16 releases breaking" came from a summarising web fetch that read the first 100k of
188k characters; s4's "confirmed" used the same route, and the memo repeated it without a caveat.

**Edit `council/methods/evidence.md`**, add an obligation: "For each external claim, say whether you
read the source itself or a summary of it. A claim checked only through a summary is at most
**partly confirmed** and keeps its caveat. When a cheap direct check exists (fetch the raw file,
grep it), run it."
**Edit `council/chair.md` §5:** "Carry evidence caveats into the memo next to the figure."

## 4. Options: one letter per real choice
*Fable.* Option B bundled several practices and the brief said "combinations allowed", so s2 and s3
were both "B" while wanting opposite things first; the stance board and measures couldn't tell them
apart, and "unanimous" in round 2 was misleading.

**Edit `council/chair.md` §1, Options bullet:** "One letter per real choice. Split bundles ('selected
practices') into their parts (B1, B2...), or ask one question per part. Avoid 'combinations
allowed': when every stance is a combination, letters stop telling positions apart."

## 5. Brief neutrality: quote rules with their exceptions, describe each option at its best
*Fable.* The brief quoted the helpers rule without its exception and described C in its heaviest
form; three seats used that line against C, and only the assigned challenge found the exception.

**Edit `council/chair.md` §1, add:** "Describe each option in its strongest reasonable form, and quote
rules and constraints with their exceptions. The brief frames every seat's round 1; a one-sided
line there shows up as false agreement."

## 6. Members: new claims get new numbers
*Fable.* Three seats reused claim numbers for new claims in round 2; one cross-reference then
pointed at a claim its author was withdrawing.

**Edit `council/member.md`:** "Keep a claim's number only while it's the same claim. A new or
reversed claim gets a new number (C10, C11...); a withdrawn one is listed as withdrawn."

## 7. Default auditor: Fable
*From comparing the two audits.* Fable caught the brief's framing bias, the unanswered challenge,
the bundled options and the claim-number reuse, which Sonnet missed; it also checked code claims
itself and disclosed its own model overlap with a seat. Both scored 17/20.

**Edit `bin/herdr-council`:** default auditor model `fable` (still overridable with `--model`), and
**`council/chair.md` §6:** "For important councils, run a second audit on another model
(`--model sonnet --out audit-sonnet.md`) and compare."

## Decision (2026-12-02)
Not applied. Pierre: the council was a proof of concept that worked; no review of these proposals.
