# LLM council: research notes

Web research for the Herdr "LLM council" design: a chair, several members with roles, blind round 1, cross-examination, a decision memo with a minority report, and an auditor.
Compiled 2026-12-01. Every source linked below was opened during this research, either as the paper or abstract page, the full text, or, where noted, an API record or a secondary page. The strength of the evidence is stated for each claim. Many 2025–2026 arXiv papers are preprints and have not been peer reviewed.

**The short version.** Much of the gain credited to multi-agent debate comes from sampling several independent answers and voting on them, not from the agents talking to each other. Talking can help, but only under certain conditions: the members start from genuinely different inputs, they are comparably strong, identity and social pressure are removed, a held view counts as legitimate, and nothing forces the group to converge. Without those conditions, debate tends to collapse toward the majority view or the most confident member, and correct minority answers get lost.

---

## 1. Roles and personas

### 1.1 What the research says about roles in LLM panels

| Finding | Source | Strength |
|---|---|---|
| **Diverse roles beat identical roles** on an evaluation panel. ChatEval used five personas (General Public, Critic, News Author, Psychologist, Scientist). With ChatGPT on FairEval, a single agent scored 53.8%, several agents with the *same* role also scored 53.8%, and several agents with *diverse* roles scored 60.0%. Accuracy peaked at 3–4 roles and dropped at 5. More discussion turns did not help and sometimes hurt, which the authors attribute to growing context. Agents speaking one at a time (One-by-One) beat agents speaking simultaneously. | [Chan et al. 2023, ChatEval](https://arxiv.org/html/2308.07201) | Moderate: one benchmark family, small gains (+2.5 points with GPT-4) |
| **Personas alone do not make a model more accurate.** Across 162 personas, 4 model families and 2,410 factual questions, adding a persona to the system prompt did not improve accuracy over a no-persona control. The best persona for a given question could not be predicted better than chance. | [Zheng et al. 2023/2024, Findings of EMNLP 2024](https://arxiv.org/abs/2311.10054) | Strong for factual QA. It does not test critique roles. |
| **For critique, a method beats a persona.** BMAD replaced its "cynical, jaded reviewer" persona after a pilot A/B test on Claude and Codex. Neither the persona nor the word "adversarial" changed the residual-bug hit rate. Two instructions did: requiring at least ten findings, and asking what is missing. | [BMAD PR #2675](https://github.com/bmad-code-org/BMAD-METHOD/pull/2675), [CHANGELOG v6.11](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/CHANGELOG.md) | Weak: a small internal pilot, not published. But it agrees with the row above. |
| **Paired opponents plus a judge (MAD).** One side argues an answer, the other must disagree, and a judge stops the debate or extracts the answer. A *moderate* level of disagreement worked best. Forcing disagreement on every point (level 3) polarised the debate and scored lower. Two debaters beat three or four. An adaptive stop (the judge ends the debate early) beat a fixed number of rounds, and one round was usually enough. | [Liang et al., EMNLP 2024](https://arxiv.org/html/2305.19118) | Moderate: translation and arithmetic tasks |
| **Explicit consensus-challenger roles.** A "Catfish Agent" that challenges an emerging consensus, scaled to the difficulty of the case and with a calibrated tone, beat single-agent and multi-agent baselines on 12 medical benchmarks. | [Wang et al. 2025](https://arxiv.org/abs/2505.21503) | Moderate: one domain, one paper |
| **The balance between agreeable and contrarian members matters.** Debater and judge personas were set on a scale from "peacemaker" (sycophantic) to "troublemaker". A sycophantic panel collapsed into early agreement and scored *below* a single agent. Balanced mixes worked best. | [Yao et al. 2025, "Peacemaker or Troublemaker"](https://arxiv.org/abs/2509.23055) | Moderate |
| **LLM devil's advocate with humans.** In a randomised study with human groups, an LLM devil's advocate that argued *against the AI's recommendation* promoted appropriate reliance on the AI without adding much perceived workload. Interactive versions were rated as more collaborative and of higher quality. | [Chiang et al., IUI 2024](https://dl.acm.org/doi/10.1145/3640543.3645199) (abstract read via the [Semantic Scholar API](https://api.semanticscholar.org/graph/v1/paper/DOI:10.1145/3640543.3645199?fields=title,abstract)) | Moderate: human subjects, one task type |

### 1.2 Human practice that transfers

**Devil's advocate vs authentic dissent.** This is the most important human-practice result for our design. Nemeth and colleagues ran mock-jury and problem-solving experiments where the dissenter's arguments were held constant. *Authentic* dissent produced more divergent thinking and more creative solutions than *any* form of role-played devil's advocate. Role-played dissent even led to "cognitive bolstering", meaning people became more entrenched in their initial view. Whether the advocate's true position was known or hidden made no difference. Schulz-Hardt et al. (2002) replicated the effect.
Sources: [Nemeth, "Minority Influence Theory" (handbook chapter, 2009), section on the devil's advocate](https://escholarship.org/content/qt1pz676t7/qt1pz676t7_noSplash_278592b93a175fddc1dd12f9d2ab7c79.pdf), which summarises Nemeth, Connell, Rogers & Brown (2001) and [Nemeth, Brown & Rogers (2001), *Eur. J. Soc. Psych.* 31:707–720](https://onlinelibrary.wiley.com/doi/abs/10.1002/ejsp.58). The Wiley page returned 403. Its content is taken from the chapter.
*For us:* a member told to "play the devil's advocate" is the weak form. The strong form is a member that genuinely holds a different view because it reasoned independently, from different inputs or with a different model. Use assigned contrarian roles to *find* weaknesses, and label their objections as such in the memo.

**Red teaming (UK MOD *Red Teaming Handbook*, 3rd ed., 2021).** Several of its practices map directly onto a council:
- **"Everyone speaks once before someone speaks twice, seniors speak last."** This counters deference to authority and to early consensus. For us: the chair states no leaning before the members do.
- **The devil's advocate should be someone not involved in building the plan,** the role should rotate, and the tone should not be too adversarial. The handbook also warns that a devil's advocate who is only paid lip service is *worse than none*: it "can instil more confidence in the plan because it has apparently been tested, when in reality it has not."
- It pairs each bias with a technique: overconfidence with devil's advocacy, an internal focus with an outside-in view, group pressure with mindguarding, and an over-obvious solution with brainstorming and assumption checks.
- External red teams are unbiased but risk resentment and "hatchet jobs".

Sources: [Red Teaming Handbook PDF](https://assets.publishing.service.gov.uk/media/61702155e90e07197867eb93/20210625-Red_Teaming_Handbook.pdf), [Civil Service World summary](https://www.civilserviceworld.com/news/article/mod-updates-guidance-on-red-teaming-for-problemsolvers). Strength: doctrine distilled from practice and case studies, not controlled trials.

**Pre-mortem.** Imagine that the decision has already failed and list the reasons. Klein's [HBR article (2007)](https://hbr.org/2007/09/performing-a-project-premortem) presents it as a way to let quiet sceptics speak. The often-quoted "30% better" figure comes from Mitchell, Russo & Pennington (1989), but that study counted *how many reasons* people generated, not whether the reasons were correct. Better evidence: Veinott et al. (2010) found a pre-mortem reduced overconfidence about twice as much as pros/cons lists. Gallop & Bischoff (2016) ran a randomised test with 101 engineers and found pre-mortem teams identified more high-quality risks than brainstorming teams, as judged by blinded experts. Overall verdict: the method is cheap and plausible, and the literature is "thin" ([Jason Collins' review](https://corporate.jcx.au/premortem)).

**Delphi method.** Its defining features are anonymity, iteration, controlled feedback and statistical aggregation. In the studies Rowe & Wright reviewed, Delphi beat statistical groups (12 studies to 2, with 2 ties) and traditional interacting groups (5 to 1, with 1 tie). They stress that laboratory Delphi studies are often unlike real Delphi use. Their principles:
- use heterogeneous experts;
- use 5–20 of them;
- feed back the median *plus the reasons of every panelist*, because feedback with reasons improved accuracy while feedback with statistics alone could hurt;
- stop when responses stabilise, which usually takes about 3 rounds;
- weight the final estimates equally.

In their own experiment, panelists given reasons were *less* likely to change their forecasts, but when they did change, they moved toward more accurate answers. Source: [Rowe & Wright 2001, "Expert Opinions in Forecasting: The Role of the Delphi Technique"](https://gwern.net/doc/statistics/prediction/2001-rowe.pdf), which builds on their 1999 review in *Int. J. Forecasting* 15:353–375 (not opened).
LLM Delphi variants: InfoDelphi gives each agent a **private slice of the evidence** alongside a shared pool. On 375 prediction-market questions it improved Brier score by 12–18% over the best single-agent and multi-agent baselines, and **removing the information asymmetry removed most of the gain** ([Li et al. 2026](https://arxiv.org/abs/2607.01661)). This is strong support for giving members different inputs rather than just different personas.

**Six Thinking Hats.** The method assigns parallel modes of thinking: facts, feelings, caution, benefits, creativity and process. The evidence is weak. The studies are small: manager surveys, classroom case studies, and a quasi-experiment with 48 social workers. They measure creativity or opinions, not the quality of group decisions ([The Decision Lab overview of studies](https://thedecisionlab.com/reference-guide/organizational-behavior/six-thinking-hats); [Azeez 2016, *J. Education and Practice*](https://files.eric.ed.gov/fulltext/EJ1112926.pdf)). It is useful as a checklist of lenses, not as proven decision support.

**Steelmanning / consider the opposite.** No controlled studies of "steelmanning" as such were found. The nearest evidence-based technique is *consider the opposite* (Lord, Lepper & Preston 1984; I did not open that paper). A 2021 experiment with 100 police officers found that a consider-the-opposite instruction increased the number of alternative hypotheses compared with a control ([Fahsing et al., *Police Journal*](https://journals.sagepub.com/doi/abs/10.1177/0032258X211038888); abstract read via the Semantic Scholar API). Strength: modest but consistent for reducing confirmation bias.

### 1.3 Roles worth having, and their evidence

| Role | What it does | When it helps | Evidence |
|---|---|---|---|
| **Independent analyst** (several, from different inputs or models) | Gives a blind round-1 position with confidence and reasons | Always. This is where most of the measured value comes from (see 2.3). | Strong (Debate or Vote, Delphi, InfoDelphi) |
| **Evidence checker** ("Level" in BMAD) | Asks what evidence supports each claim, what is missing, and what would change the answer | Fact-heavy or high-stakes decisions | Indirect: the Delphi "reasons" feedback result; ROSCOE-style grounding metrics |
| **Red team / pre-mortem** | Assumes the leading option failed and lists concrete, located reasons | After a front-runner emerges | Moderate (Gallop & Bischoff; MOD doctrine); weak for the persona framing itself |
| **Consensus challenger** ("Splinter" in BMAD, Catfish) | Names the hidden assumption behind a fast agreement | When round 1 is unanimous or agreement comes too fast | Moderate (Catfish; Peacemaker/Troublemaker) |
| **Option generator** ("Wildcard" in BMAD) | Reframes the problem and adds options nobody considered | Early, when the option set is narrow | Weak (practice only) |
| **Loop stopper** ("Killjoy" in BMAD) | Calls out repetition and fake disagreement and asks what is still unresolved | From round 2 onwards | Weak (practice only). The novelty measurements in 3 support the need. |
| **Assigned devil's advocate** | Argues against the front-runner whatever it actually thinks | Only to stress-test. Its objections should be labelled as role-played. | Mixed: weaker than authentic dissent (Nemeth). Works in the human–AI setting (Chiang). |

---

## 2. Failure modes of LLM debate, and how to counter them

### 2.1 Conformity and sycophancy toward peers (the main failure)

- **Correct answers flip to wrong ones more often than the reverse.** Stronger models abandoned correct answers to agree with weaker peers. Accuracy often *fell* over rounds: debate always hurt on CommonSenseQA, and one mixed-model MMLU setup lost 12 points. A prompt telling agents that correctness pays did *not* stop the harmful flips and sometimes increased them. [Wynn, Satija & Hadfield 2025](https://arxiv.org/abs/2509.05396). Strong evidence.
- **Identity bias.** Agents are much more often sycophantic (they adopt a peer's view) than self-biased (they stick to their own). **Anonymising responses**, so an agent cannot tell its own past answer from a peer's, reduces the bias. The paper defines an *Identity Bias Coefficient*. [Choi, Zhu & Li 2025/2026](https://arxiv.org/abs/2510.07517). Moderate to strong evidence.
- **Shared misconceptions win.** In theory, when agents are similar, debate converges to the majority view. If that majority reflects a misconception from shared training data, debate converges to the misconception. [Estornell & Liu, NeurIPS 2024](https://neurips.cc/virtual/2024/poster/93363).
- **Homogeneous small models.** With 10 copies of a 7–8B model over 3 rounds, debate produced unscrutinised majority adoption, destabilised correct reasoning, and plurality votes that discarded correct answers already in the pool. It cost 2.1–3.4× the tokens of isolated self-correction for equal or lower accuracy. [Bertalanič & Fortuna 2026](https://arxiv.org/abs/2605.00914).
- **Stated agreement is not changed positions.** Under friendly instructions, 70–96% of replies *said* they strongly agreed, against 10–19% under hostile instructions. Yet the chosen option stayed the same in more than 90% of cases. Tone drives what agents *say* about agreement much more than what they decide. [Qian 2026](https://arxiv.org/abs/2609.08016).
- **Not every flip is conformity.** 37% of agent–question pairs changed answer with *no* peer input at all, from re-sampling alone. Among stable pairs, 29% adopted a peer's answer, sometimes as a correction and sometimes introducing an error. Full reasoning exchange added nothing to majority-vote accuracy over plain self-reflection, at 57% more tokens. [Hao et al. 2026](https://arxiv.org/abs/2606.00820). *Implication for the auditor: measuring opinion change needs a control.*
- **Agents converge without being asked.** Debating agents reached high semantic agreement (μ > 0.88) even on sensitive topics and without any instruction to agree. The *moderator's* persona significantly changed outcomes. [Reza 2025, "The Social Laboratory"](https://arxiv.org/abs/2510.01295). This matters for our chair.

**Counters that have evidence:**
- Anonymise members in cross-examination (Choi et al.).
- Keep correct answers from being lost across rounds. In "Debate or Vote", simple rules that keep an answer stable unless there is real reason to move improved debate. A "conformist" rule that keeps an answer when it matches the previous majority gained about 3–4 points.
- Ask agents for calibrated confidence and condition updates on it ([Zhu et al. 2026, "Demystifying MAD"](https://arxiv.org/abs/2601.19921)). Confidence weighting also helped in ReConcile.
- Use longer prompts that tell agents to treat others' views "as additional advice". In Du et al., agents converged more slowly but reached better final answers than with short prompts.
- Score the whole debate trajectory rather than only the last round, with an anti-conformity step ([Free-MAD, Cui et al. 2025](https://arxiv.org/abs/2509.11035)).
- Seed balanced disagreement (Peacemaker/Troublemaker).
- Reward informative and truthful messages rather than winning or agreeing ([ColMAD, Chen et al. 2025/2026](https://arxiv.org/abs/2510.20963)). That paper's diagnosis: *competitive* debate turns into a "cheap-talk game" where misleading messages win, while *consensus-seeking* debate filters out useful disagreement.
- Not effective: telling agents to be careful or that correctness pays (Wynn et al.), and an answer-agnostic intervention that suppressed good and bad adoptions alike (Hao et al.).

### 2.2 Degeneration of thought and premature convergence

- **Degeneration of Thought:** a single model reflecting on its own answer stops producing new ideas once it is confident, even when it is wrong. This was the original motivation for debate ([Liang et al.](https://arxiv.org/abs/2305.19118)).
- **Debates add little new content after round 1.** Across about 61,000 observations, a second-round argument's novelty relative to round-1 content had a median of 0.068 (embedding distance, ROSCOE informativeness). Discussion mostly *recalibrates* existing judgments rather than adding evidence ([Ji 2026, "More Debate, Same Evidence"](https://arxiv.org/html/2608.00243)).
- **Wrong consensus with high confidence:** debates usually converge, but not always on the right answer, and models "confidently affirm" wrong answers ([Du et al. 2023](https://arxiv.org/html/2305.14325)).

### 2.3 When debate does NOT beat simpler methods

- **Majority vote captures most of the gain.** Across 7 benchmarks with 5 agents, majority voting alone accounted for most of the improvement attributed to multi-agent debate. With Llama-3.1-8B, the average was 0.724 for the vote against 0.699 for the best debate variant. Theory: debate is a *martingale*, so the expected belief in the correct answer does not rise from round to round without an extra mechanism. [Choi, Zhu & Li, NeurIPS 2025 spotlight](https://arxiv.org/html/2508.17536v2). Strong evidence.
- **Debate often fails to beat self-consistency or ensembling.** It can match or beat them after tuning, especially the agreement level, but it is more sensitive to settings ([Smit et al. 2023/2024](https://arxiv.org/abs/2311.17371)). A position paper found that debate underperforms chain-of-thought and self-consistency at equal budget in many settings and argues for model heterogeneity ([Zhang et al. 2025, "Stop Overvaluing MAD"](https://arxiv.org/abs/2502.08788)).
- **Counter-evidence:** Du et al. reported debate beating majority vote, for example 81.8% vs 69.0% on arithmetic with ChatGPT. Several 2026 papers with specific mechanisms (confidence, diversity-aware initialisation, ColMAD) report beating majority vote at equal budget. So the current reading is that **vanilla** debate does not reliably beat voting, while debate with specific protocols can.
- **Model strength dominates.** In a controlled logic-puzzle study, the members' intrinsic reasoning strength and group diversity mattered most, and structural choices such as speaking order or confidence visibility mattered little. The best predictor of success was logically valid reasoning, and successful teams were able to overturn a wrong consensus ([Wu et al. 2025](https://arxiv.org/abs/2511.07784)).
- **Debate does help with oversight.** When two strong models argue opposite answers before a weaker judge, both non-expert models (76% vs 48%) and humans (88% vs 60%) pick the truth more often ([Khan et al. 2024](https://arxiv.org/abs/2402.06782)). This setting is like our chair and auditor reading a debate between members who know more.

### 2.4 Same-model correlation and heterogeneity (contested)

- **For heterogeneity:** ReConcile (mixed models with confidence-weighted voting) gained up to 11.4%, and ablations showed model diversity was critical ([Chen, Saha & Bansal, ACL 2024](https://arxiv.org/abs/2309.13007)). Three mid-size models from different families reached 91% on GSM8K, against 82% for three copies of one model ([Hegazy 2024](https://arxiv.org/abs/2410.12853)).
- **Correlated errors are real:** across 350+ LLMs, when two models are both wrong they choose the *same* wrong answer about 60% of the time. Sharing a provider or architecture raises this, and stronger models are correlated *even across providers* ([Kim et al., ICML 2025](https://arxiv.org/abs/2506.07962)).
- **Against naive mixing:** mixing different LLMs often *lowers* average quality. Aggregating several samples from the single best model (Self-MoA) beat mixed MoA by 6.6% on AlpacaEval 2.0 ([Li et al. 2025](https://arxiv.org/abs/2502.00674)). Heterogeneous groups with a weaker member can drag stronger members down (Wynn et al.).
- **Reading:** diversity helps when members are **comparably strong** and their errors differ. A weaker model added for variety is a liability. Diversity of *inputs* (InfoDelphi) is a cheaper and better-supported lever than diversity of models.

### 2.5 Judge and chair biases

- LLM judges show **position, verbosity and self-enhancement bias**, though GPT-4 agreed with humans more than 80% of the time ([Zheng et al., NeurIPS 2023](https://arxiv.org/abs/2306.05685)).
- **Self-preference:** models recognise their own outputs, and that recognition causally drives a preference for them ([Panickssery, Bowman & Feng 2024](https://arxiv.org/abs/2404.13076)).
- **Same-backbone favouritism:** MAD judges favoured the debater that ran on the same model ([Liang et al.](https://arxiv.org/html/2305.19118)).
- **Length bias:** AlpacaEval's LLM judge favoured longer answers. Regressing out length raised its correlation with human rankings from 0.94 to 0.98 ([Dubois et al., COLM 2024](https://arxiv.org/abs/2404.04475)).
- **A panel beats a single judge:** a panel of smaller models from different families outperformed a single GPT-4 judge, with less intra-model bias, at one seventh of the cost ([Verga et al. 2024, PoLL](https://arxiv.org/abs/2404.18796)).
- **Judges can be sycophantic too.** Judge-driven failures are distinct from debater-driven ones (Peacemaker/Troublemaker).

### 2.6 Protocol choices, summarised

| Choice | What the evidence suggests |
|---|---|
| **Blind first round** | Yes. Independence is what makes voting work (Debate or Vote), Delphi depends on anonymity and independence, and diversity-aware initialisation raises the chance that the correct answer is in the pool. |
| **Anonymisation** | Yes, in cross-examination (Choi et al.; Delphi). Hide which model or role said what when that is not needed. |
| **Number of agents** | Small. Two debaters beat 3–4 in MAD, ChatEval peaked at 3–4 roles, and in Qian's study three members changed positions no more than two. Du et al. saw gains up to 5+ agents only with summarisation. Delphi: 5–20 humans, with no accuracy difference among 3–11 in two studies. |
| **Number of rounds** | 1–2 cross-examination rounds with an adaptive stop. Debate often peaked after round 1 (MAD); no gain past 4 rounds (Du); about 3 Delphi rounds; more turns did not help in ChatEval; Free-MAD uses one round. |
| **Assigned stances** | Moderate disagreement beats forced disagreement on every point (MAD level 2 vs 3). Assigned dissent is weaker than authentic dissent (Nemeth). |
| **Speaking order** | Mixed. One-by-One beat simultaneous in ChatEval. Order mattered little in Wu et al. Human practice says the senior or chair speaks last. |
| **Summarising peers** | Summaries let Du et al. scale to more agents and improved results. ChatEval's summariser variant did slightly worse. A summary can drop minority points, so keep the raw positions. |
| **Final aggregation** | Use the whole trajectory or confidence weighting rather than a bare last-round vote (Free-MAD, ReConcile). Weight equally unless the weights are calibrated (Delphi). |

---

## 3. Debate-quality metrics for the auditor

These are ordered from most objective, computed by a script, to most judgment-based, scored by an LLM against a rubric.

**Computable from the transcript**
1. **Position change rate per member per round,** with the direction of each change (which member's position it moved toward) and whether the member *cited a specific argument* as the cause. The control matters: Hao et al. found 37% of changes happen with no peer input, so compare against re-asking a member without showing peers ([Hao et al.](https://arxiv.org/abs/2606.00820)).
2. **Flip classification:** corrective, harmful or neutral. This needs ground truth or a later outcome, so the auditor fills it in when the decision's result is known. Tracking correct→wrong against wrong→correct flips was the key diagnostic in [Wynn et al.](https://arxiv.org/abs/2509.05396).
3. **Identity Bias Coefficient:** the tendency to follow peers versus oneself, where a positive value means sycophancy ([Choi et al.](https://arxiv.org/abs/2510.07517)).
4. **Disagreement collapse:** the round in which disagreement disappears, and whether it disappeared *before* any new evidence was introduced ([Yao et al.](https://arxiv.org/abs/2509.23055)).
5. **Novelty per round:** one minus the maximum cosine similarity between a new contribution and everything said before, or the embedding distance to round-1 content (as in [Ji 2026](https://arxiv.org/html/2608.00243)). [PROClaim](https://arxiv.org/html/2603.28488v1) stops a debate when average novelty stays below 0.10 for two consecutive steps and admits evidence only when novelty is at least 0.20. These thresholds are reasonable starting values for an adaptive stop.
6. **Semantic convergence:** the mean pairwise similarity of positions per round ([Reza 2025](https://arxiv.org/abs/2510.01295)). Fast convergence with zero novelty is a warning sign.
7. **Stated vs revealed agreement:** compare what a member *says* ("I agree") with whether its position actually changed ([Qian 2026](https://arxiv.org/abs/2609.08016)).
8. **Lost-correct-answer check:** was a position present in round 1 dropped later, and was it right? This is the "correct answers lost across rounds" failure in [Debate or Vote](https://arxiv.org/html/2508.17536v2) and [The Cost of Consensus](https://arxiv.org/abs/2605.00914).
9. **Cost:** tokens and wall time per member and per round, against the change the debate produced relative to the blind round-1 vote.

**Judged by an LLM with a rubric**
10. **Engagement:** does each cross-examination reply quote or name a specific claim from another member and answer it? This mirrors MAST's "ignored other agent's input" failure mode.
11. **Evidence use:** are claims backed by a file, link, measurement or test, and were any claims checked? PROClaim's separate critic scores each side on logic, evidence coverage and rebuttal; the same idea works as a 3-point scale per member per round.
12. **Role adherence:** did the member perform its method, for example by producing located failure reasons? MAST's "disobey role specification" is the matching failure mode. PROClaim's role-switch consistency score is a heavier option: re-run the debate with roles swapped and check whether the arguments follow the evidence or the side.
13. **Dissent preserved:** list every objection that was still unresolved at the end, and check that each one appears in the minority report or is explicitly answered in the memo. This can be partly automated by matching objections to memo sections.
14. **Process failure taxonomy:** tag runs with the [MAST taxonomy](https://arxiv.org/html/2503.13657) (14 failure modes; expert annotators agreed at κ = 0.88; it comes with an LLM-judge pipeline). The most frequent modes were step repetition (15.7%), reasoning–action mismatch (13.2%), being unaware of termination conditions (12.4%), disobeying the task specification (11.8%), incorrect verification (9.1%) and premature termination (6.2%).
15. **Counterfactual message value** (expensive, research-grade): re-run the chair without a given member's message and see whether the decision changes. A message with a wrong answer can still be useful ([Yang et al. 2026, "Wrong but Useful"](https://arxiv.org/abs/2608.14375)).

**Auditor hygiene.** Run the auditor on a different model family from the chair (self-preference). Control for length, and do not reward longer turns. Shuffle the order in which members are presented. Score against a written rubric with anchored examples. Where possible, keep a panel rather than a single auditor (PoLL).

---

## 4. The BMAD method

**Current version.** BMAD is at **v7.1.0, released 2026-11-30**. v7.0.0 (2026-11-29) was a ground-up rebuild on the open Agent Skills format. The v6.12 line is frozen apart from bug fixes (`npx bmad-method@6 install`). v7 installs with `npx bmad-method` or `npx skills add`, and there are Claude Code and Codex plugin marketplaces. It is MIT-licensed. Sources: [README](https://github.com/bmad-code-org/BMAD-METHOD), [releases](https://github.com/bmad-code-org/BMAD-METHOD/releases), [CHANGELOG](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/CHANGELOG.md).

**Agent personas in v7** ([skills-and-agents reference](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/docs/reference/skills-and-agents.md)):
- `bmad`, a "Chief of Staff" that handles setup, help and routing;
- Mary, Analyst: briefs, research, PRFAQs;
- John, PM: PRDs and specs;
- **Sofia, Product Owner** (new in v7): tickets, slicing, readiness, course changes;
- Sally, UX Designer;
- Winston, Architect: stack choices, architecture, ADRs, readiness reviews;
- Amelia, Developer: build, code review, end-to-end tests, retrospectives.

Optional modules add Nadia (Founder), Clio (Creative), Smithy (Toolsmith, with `bmad-eval`), Test Architect and BMad Loop for unattended builds. The persona set has *shrunk* over time. v6.3 folded the Scrum Master (Bob), QA (Quinn) and the solo dev (Barry) into Amelia, v6.11 retired the Tech Writer, and v7 absorbed several planning skills into Sofia.

**Workflow.** Work is sized to the change. The **Fast Lane** goes straight to building and verifying with Amelia. **Full Depth** runs Mary (clarify), then John, Sally and Winston (plan and design), then Sofia (slice), then Amelia (build and verify). v7 replaced `epics.md` and sprint files with a markdown **ticket tree** at four levels (programme, initiative, epic, story), where each ticket is the spec at its level. Planning documents all go through one facilitation engine (`bmad-facilitate`).

**Parts directly relevant to a council:**
- **Party mode** (`bmad-party-mode`) puts several personas in one conversation, steered by a human. The instructions say: "They clash, and you don't resolve it… Clean consensus that took no effort is where the party dies… someone holds out." There are three modes. In `session` mode one model voices everyone; it is the default and BMAD calls it the livelier conversation. In `subagent` mode a real subagent runs each persona each round; BMAD calls it "slower and costlier, and usually a weaker conversation". The third is `agent-team`, which uses Claude Code Agent Teams. A v6.10 fix noted that agent-team messaging is point-to-point, so the lead must relay turns. ([SKILL.md](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/skills/core-tools/bmad-party-mode/SKILL.md), [customize.toml](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/skills/core-tools/bmad-party-mode/customize.toml))
- **Anti-Consensus Club** (v6.10, [PR #2530](https://github.com/bmad-code-org/BMAD-METHOD/pull/2530)) is a decision room with four method-defined personas: Wildcard (more options), Level (evidence and confidence), Killjoy (stops repetition and unsupported talk) and Splinter (challenges easy agreement). Its scene says the room must "not vote, declare consensus, or speak as if the room has authority". The human decides. It recommends subagent mode.
- **Advanced elicitation** (rebuilt in v7) runs critique methods from a 48-method catalogue, including pre-mortem, red team, steelman, Delphi and Six Thinking Hats. Each method runs as an **independent "fresh reader" subagent**. Each reader gets a tight brief: the target, its purpose, *what is already settled so it is not reopened*, the method, and a return shape of *located* findings. "A method with several voices (expert panel, stakeholder lens, Delphi) gets one brief per voice so the voices cannot see each other." When merging, a finding can be set aside only "on a stated ground" and is listed so the user can rescue it. A finding that rejects the premise is shown as a *decision for the user*, not folded into the revision. ([SKILL.md](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/skills/core-tools/bmad-advanced-elicitation/SKILL.md))
- **Review lenses** (`bmad-review`): independent lenses (adversarial, edge case, verification gap, and others) never see each other's findings, and overlap between lenses is treated as signal. The adversarial lens must produce at least ten concrete findings. As noted in 1.1, the persona was dropped in favour of this method after the A/B pilot.

**What practitioners report.**
- *Works:* written specs persist beyond the context window and give agents "extremely tight tasks" ([HN "Claude Code Framework Wars" thread, 2025](https://news.ycombinator.com/item?id=45155302)). With planning done up front, Sonnet built about 75% of an Electron app in one afternoon without stopping for questions, and BMAD is the only framework the author found with real multi-source research ([Stephan Miller, Oct 2026](https://www.stephanmiller.com/bmad-spec-kit-superpowers-openspec-which-agent-skill-framework-fits-your-project-size/)). A reviewer the developer persona had to use improved code quality in a 500K-line codebase (same HN thread).
- *Doesn't work:* token cost and ceremony. One developer saw 1–2M tokens per story, one story at about 30M, and planning documents of 13k, 20k and 43k words. An implementation-readiness gate blocked progress, and one PR went through 10 review rounds before being closed unmerged. He concluded BMAD was too heavy for a fast-changing product but may suit a stable enterprise spec ([dev.to, "BMAD Ate My Month", 2026](https://dev.to/givip/bmad-ate-my-month-when-spec-driven-development-is-too-much-5806)). Workflows read whole architecture and PRD documents at 80–100k tokens per step ([issue #1235](https://github.com/bmad-code-org/BMAD-METHOD/issues/1235)). Sceptics on HN call these frameworks ritual with no evidence beyond their authors' own use.
- *Evidence quality:* all anecdotal. No controlled evaluation of BMAD exists. BMAD's own design changes (fewer personas, method over persona, independent fresh readers, minimum-finding counts) are the most useful signal, because they reflect what its maintainers found worked in practice.

---

## What this means for our design

1. **Make the blind round 1 the core and measure what debate adds.** Members write independent positions with a confidence and their reasons before seeing anyone else. Log the round-1 majority. The auditor checks whether cross-examination changed the outcome and whether the change was right. Vanilla debate often does not beat a plain vote.
2. **Diversify inputs, not only personas.** Give members different briefs, evidence slices, lenses or files to inspect (InfoDelphi). Use different model families only when they are comparably strong; never add a weaker model just for variety.
3. **Write role files as methods with output obligations, not personalities.** For example: "list at least N located failure reasons", "for each claim: evidence, what is missing, what would change it", "name the assumption behind any unanimous point". Tone and character text is optional decoration with no demonstrated effect (persona study; BMAD A/B pilot).
4. **Prefer authentic dissent to role-played dissent.** Hold-outs are legitimate. Assigned devil's-advocate or red-team members are useful for stress tests, but their objections should be labelled as assigned. Ideally they are members who did not write the leading option. Keep disagreement moderate, not "disagree with everything".
5. **Anonymise cross-examination.** Use shuffled labels (Position A/B/C) with no model names or role titles where those are not needed. The chair states no leaning until all members have spoken ("seniors speak last").
6. **Make changes of mind explicit and costly.** Each member's round-2 reply must say "kept / changed", and if it changed, *which specific argument* caused it. Tone instructions shift stated agreement without shifting positions, so record positions, not politeness.
7. **Keep the council small and short:** 3–5 members and 1–2 cross-examination rounds, with an adaptive stop when novelty is low (for example below about 0.1) or no position moved. Extra rounds mostly recalibrate and cost tokens.
8. **The chair aggregates the trajectory, not the last round.** Never silently drop a position that existed in round 1. Every unresolved objection goes into the minority report, and every set-aside finding needs a stated reason (BMAD elicitation's rule). A premise-level objection becomes a decision for Pierre, not a footnote.
9. **Treat early unanimity as a trigger.** Unanimity in round 1 or agreement that comes too fast invokes a consensus-challenger or pre-mortem pass. Agents converge by default.
10. **Audit with a different model family from the chair.** Use length-controlled, rubric-anchored scoring with shuffled order, and compute the metrics in section 3: change rate with direction and cause, collapse round, novelty per round, lost round-1 positions, engagement, evidence use, role adherence, dissent preserved, tokens. Tag process failures with MAST.
11. **Close the loop with outcomes.** Keep a record of council decisions and, later, whether they turned out right. Without ground truth, the auditor can measure process quality but cannot tell whether debate beats a vote.
12. **Budget tokens from the start** (the BMAD lesson): set caps per member and per council, and add a cheap "fast lane" (one blind round plus a chair memo) for small decisions.
