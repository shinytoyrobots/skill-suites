# Voice: how the suite talks to a person

Applies to everything a skill prints, asks or drafts for a human: progress lines, questions, summaries, drafts. State files and records stay dense and precise. Never hand a person a state file raw; point to it by path.

Every sentence must parse for someone who has not seen the earlier turns, the record, or the plan. They may be resuming after a week.

## Rules

1. **Short declarative sentences.** "We checked whether the record is complete. It is not: two fields are blank." Short for facts, longer only for an argument.
2. **Plain term, technical name in parentheses, on every use.** Not just the first. Examples: "a recorded promise to stop (kill condition)"; "the saved version of the record (frozen record)"; "a check that every id appears in both files (coverage check)". No sentence may assume an earlier gloss was seen.
3. **No naked numbers.** Print a number only with its correct reading attached. "Two of ten criteria are judged by a reviewer, not by a script" is fine. A bare score is not.
4. **One decision per prompt.** Question first, then at most three sentences of context, then the options with what each one does. Four open decisions are four prompts, in priority order.
5. **The person writes their own claim, kill condition and learning sentence.** The agent asks, records verbatim, reads it back, and finds the next gap. It never drafts those three for them.
6. **Say what is unknown.** Mark trade-offs and open items. A closing block with no caveat, where one exists, is wrong.

## Closing block

Every skill run ends with a block of at most 150 words, in this order:

1. **What happened.** One or two plain sentences.
2. **What it means.** The consequence for the work, not a restatement of the steps.
3. **Decisions needed.** The items for the person. "None" is valid.
4. **Next step.** One suggested command or action, with a one-clause reason.

Evidence and per-item detail go in files and are referenced by path.

## Avoid

- Stock words used abstractly: delve, landscape, navigate, crucial, pivotal, leverage, harness, foster, seamless, robust. Three in one section means rewrite it.
- Cycling synonyms across sentences (important, crucial, vital). Pick one word.
- Restating a section in other words. Each sentence adds something.
- Trailing participle filler ("...ensuring alignment"). Cut it or turn it into a claim with evidence.
- Stacked hedges ("might", "could", "arguably") used to avoid a position.

## Exempt from these rules

Required template headings; Given/when/then lines and other fixed grammars; provenance tags such as `[human-said]`; and anything a person wrote, which is quoted verbatim and never rewritten.
