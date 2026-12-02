# Council memo: BMAD and this setup

**Recommendation:** B narrow + D, not C. Take two BMAD practices, re-implemented natively and
small: a **review step for ordinary plans and diffs** (independent readers with located
findings), tried on one real plan first, and **story specs for builds split across helpers**,
adopted now or at the first such build depending on how often you have them (decision 1).
Don't install BMAD. (confidence: medium-high on "not C" and on the shape; medium on timing)

## Why
- **The cheap, best-supported BMAD ideas are already in the council** (method over persona,
  blind independent readers, minimum findings, set-aside with reasons). What's missing is
  *pointing them at a document*: no method today produces located findings against a plan or
  diff (s4 checked this, round 2: "partly confirmed").
- **Story specs solve a real gap when work is split across helpers.** A helper gets a one-line
  task; a self-contained spec (goal, inputs, scope, acceptance) carries the context. The form
  all four converged on: **one build file with stories as `##` sections**, approved once in
  the Plan view (the view shows one file; one approval instead of one plan prompt per
  helper), with each story's acceptance lines becoming the test sheet's `Expected:` lines.
- **Installing BMAD (C) costs more than it gives here:** 9 of its last 16 releases carry
  breaking changes (s2, confirmed by s4); its multi-reader parts run as built-in subagents you
  can't see, against an already-decided rule; it adds Node 22+, Python and uv to a setup whose
  point is needing almost nothing, and writes `_bmad/` folders into every project.

## Where the council agreed
- Not C as a dependency of herdr-setup or across projects (all four, after a challenge).
- The review step reuses the council's mechanics (fast lane, blind seats); no separate tool.
- Story specs: one build file with sections, not a ticket tree of files; behind a guide
  command with one pointer line in the agent instructions (every always-on line costs every
  agent in every project, s2).
- Measure whatever is adopted (s4, s3): does the review find things your own Plan and Test
  reviews would have caught later? Do you delete most pre-filled findings?

## Disagreements and minority report
- **How the review step should look** (decision 2):
  - s1 and s4: one artifact-review method in the library plus a short fast-lane recipe in the
    chair guide (trimmed: no seat-confirmation sheet, findings instead of a decision memo).
  - s3: reviewers' located findings arrive as **pre-filled comments in the Plan view** you
    already use, rather than as a memo. Risk s3 names itself: with a dozen pre-filled comments
    you might skim and approve; their deletion rate would show it within a few plans.
  - s2: build nothing yet; run the existing fast lane on one real plan, then at most add a
    paragraph to the chair guide.
- **A one-project BMAD trial** (s2, minority, after the assigned challenge): installing BMAD
  unmodified and pinned in a single project, for a few weeks, avoids the churn cost (a pin
  doesn't follow upstream) and would test the real thing rather than an imitation. The others
  keep "never C" because its readers stay invisible subagents. s2 marks it a fallback, worth it
  only if you'd rather test the real thing and accept short read-only subagents under the
  exception in your instructions.

## Positions set aside
- **A (take nothing more):** set aside by all four: the artifact-review gap and the
  multi-helper context gap are real and cheap to close. It returns if the first review trial
  gives findings you mostly dismiss (s2, s4) or story specs add nothing a plain plan file gave.
- **s1's round-1 D ("build nothing now, trial first"):** carried in part: both adoptions start
  as trials or depend on your answer; s1 itself moved to B narrow after finding the missing
  method (round 2).
- **s3's round-1 "story specs now, unconditionally":** set aside by s3 itself in round 2 for
  the zero-file trial when such builds are rare.
- **The cost argument against BMAD:** dropped by everyone in round 2: all reports of BMAD being
  expensive predate v7 (s4). "Not C" now rests on churn, invisible subagents and footprint.

## Decisions for Pierre
1. **Are builds split across several helpers or sessions common in your projects?**
   Common → add the one-file story format now (a `herdr-build --spec`-style guide plus one
   pointer line). Rare or unsure → nothing yet; the next such build is the trial, done with the
   existing Plan and Test views, and the format is written down only if it helped.
2. **The review step's form:** (a) method + fast-lane recipe (s1, s4); (b) findings as
   pre-filled Plan view comments (s3); (c) trial the existing fast lane first (s2). Chair's
   suggestion: start with (c) on your next real plan using a new artifact-review method (it's
   one Markdown file), and build (b)'s Plan view integration only if the findings prove useful.
3. **A pinned one-project BMAD trial (s2's minority fallback):** yes or no.

## What would change this
- Toward C: BMAD supporting readers as external processes (so Herdr helpers could run them)
  and two quarters without breaking changes to its ticket layout (s2, s3, s4).
- Toward A: the first review trial yields findings you mostly dismiss.
- Toward story specs now regardless: one build where a helper went off-spec or re-asked
  something already decided.

## Next steps
- After your decisions: write the artifact-review method (council/methods/review.md) and, per
  decision 2, either the chair-guide recipe or the Plan view integration.
- Per decision 1: the story format and its guide, or a note to trial it on the next build.
- Then the council's own audit, and logging this council.

## Record
4 seats (analyst/pragmatist opus, analyst/longterm fable, analyst/user opus, evidence opus),
2 rounds. Round 1: s1 D, s2/s3/s4 B; unanimous rejection of C, challenged in round 2 (assigned
to s2, which moved to allowing a pinned trial). Round 2: all B + D, with every change citing an
argument or checked fact (see measures.md). Stopped after round 2: positions converged after new
evidence, the remaining differences are choices for Pierre. Pierre's builds question was asked
in chat during round 2; no answer had arrived, so it's decision 1.

## Pierre's decision (2026-12-02)
Deferred: nothing to implement for now (no project at hand to try it on). The memo is kept to
come back to later.
