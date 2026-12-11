# Interview questions

One question per turn. Save the answer verbatim with `field.ts set`, read it back, ask whether it is right,
confirm, then find the next gap. These are prompts for you to ask, not wording to supply. For the learning
sentence, the claim and the kill condition, never offer an example sentence about this person's idea.

## Situation blocks

**Greenfield** (`sit-greenfield`)
- Who is the first person who would use this? Tell me about one real person and the situation they are in.
- What do they do about this today, without your idea? (the alternative)
- Is there a recent time they hit the problem? What happened?

**Feature or change** (`sit-feature`)
- What does the product do today, as the user sees it, in the area you want to change? (target survey: ask
  the person, or read a resource they name)
- What is the number or behavior today, and where was it read? (baseline)
- What do users do now that must not break? (must-keep-working: each one becomes a scenario)

**Pivot** (`sit-pivot`)
- What stays the same? What is retired? What happens to the people using it now?
- Is there an earlier outcome note or record? Where is it?
- What result would tell you the pivot itself was wrong? (a kill condition separate from the main one)

## The record

- **Learning sentence.** "Finish this in your own words: We learned whether ___ because ___." If they
  stall: "What would you want to know a month from now that you do not know today?" Do not draft it.
- **Claim.** "What do you expect to happen? Who does it, what do they do, and by when?"
- **Kill condition.** "What result would tell you this is wrong? Say it so someone else could check it."
- **Rival.** "If the result came out as you hoped, what else could explain it?"
- **Null.** "If your idea made no difference at all, what would you still expect to see?"
- **Measurement rule**, one row per turn: who is counted; what counts as success; how long the window is and
  when it is checked; how the number is calculated; what the least evidence is that you would accept; what
  happens if the data cannot be read; where the data is read and by whom. Draft a row only from things the
  person already said. Ask where they have not.
- **Verdict rule**, one row per turn: "At the check, if you saw ___, what would you call the result?" Cover
  supported, refuted, inconclusive, "the build did not reach the user or did not work", and "the data could
  not be read". Each row names, in backticks, every number it needs (`households-active`). Give each row an
  id `V-01`, `V-02` in order. The person confirms the verdict wording.
- **Manipulation checks.** "How would you know the idea actually reached the user and worked, before reading
  the result?" Each check names the verdict row that applies when it fails.
- **Action per verdict.** "If the result is supported, what will you do? Refuted? Inconclusive? The build did
  not work?" One question per verdict, the person's own words.
- **Scenarios.** "Walk me through what the user sees and does at the moments that matter." Draft each as one
  line, `Given <context>, when <something the user does>, then <something the user can see>.` The person
  confirms each. Keep to what a user can see; leave out how it is built.
- **Predictions.** "State one thing you expect, and where the answer will be read. Then your odds, as a
  percentage, that it comes true. Say the odds before you build." Do not suggest odds.
- **Review date.** "The window ends on ___. Do you want to set a review date, or leave it open?"

## When the person is stuck

Ask a narrower question about a real moment ("last time this happened, what did they do first?"). Offer
kinds of answer ("a number, a behavior, or a time") but never a filled-in sentence for the three fields the
person writes.
