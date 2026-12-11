# Deriving each section from the effective record

Draft, read back, confirm. Never invent what the record does not support; ask, or open an item.

| Section | Draw from | Rule |
|---|---|---|
| Commander's Intent (`CI`) | learning sentence, claim, first user, alternative | Purpose: why it matters to the user. Key tasks: two or three numbered conditions, written `(1) ... (2) ...`. End state: what is true for the user, as a changed condition. Last line: prioritize the purpose over any method. No solution named. |
| Problem story (`purpose-scope`) | situation block (first user, alternative, recent example) | One specific story of why the status quo fails. Not a feature description. |
| In and out of scope | record, person | Ask; do not guess. |
| Scenarios (`SCN`, `SCN/AC`) | record scenarios (all situations), plus the must-keep-working list (feature) or migration list (pivot). Ask once whether anything in scope has no scenario | One sentence each: `Given <context>, when <something a person does>, then <something a person can see>.` A user-visible technology (a web address, a feed, a login) may appear; internal choices (a table, a queue) may not. Each scenario has `Serves: CI key task <n>` or `Serves: build-side`. Ask whether there is more than one way to do this; if they cannot say, keep the line and flag it for the reviewer. If it names the only way, it is a solution; rewrite it. |
| Measurement criteria (`MC`) | verdict rule rows and their backticked quantities | One for every result the verdict rule can return, including "data could not be read" and "build did not work". Goal in plain words, then the signal, then what is recorded (quantity names in backticks), trigger, a response measure that can pass or fail in a test, which result rows it serves, baseline, the done gate, where stored, read window, reader. No developer or tester appears as an actor. The record of "data could not be read" must live somewhere that stays readable when the main data is not (a separate log kept by the reader), or the criterion is circular. Read window is per criterion, not one for all. |
| Prohibitions (`PRH`) | the target's notes of earlier failures, the person | Things that must never happen, stated by what a user or owner could observe. |
| Non-functional (`NFR`) | the person | A precise target, or "Not applicable: <reason>". |
| Real consumers | the person | Who or what touches the result outside the build. |
| Open items (`OI`) | everything undecided | `- OI-01: [blocking] text`. A blocking item stops hand-off. |
| Traceability | each item | Names a record field and id (`record scenarios S-1`, `record verdict-rule V-03`) or `build-side` with the approver and the date of the approval (today, not an earlier date). |
| Hand-off sheet | the person | Target repo, deploy branch, new or existing, stack, and the product facts: how reversible, roughly how many users, whether sensitive data is handled. No factory vocabulary. |

The settled list holds decisions the person stated, each dated. A template item you do not need is removed with `field.ts remove`.

A section that does not apply says `Not applicable: <reason>`; it is never deleted.

## Refusals specific to the spec

| Code | Say |
|---|---|
| `verdict-uncovered` | A possible result of the record has nothing in the spec that would record the data to decide it. Add a measurement criterion for it. |
| `quantity-not-recorded` | A result needs a number that no measurement criterion records. Add it to the right criterion. |
| `trace-missing`, `trace-no-source`, `trace-unknown-source` | An item has no recorded source, or cites something the record does not have. Name the record field or mark it build-side with an approver. |
| `build-side-no-approver` | A build-side item needs the approver's name and date. |
| `serves-missing`, `serves-unknown-task` | A scenario does not say which key task it serves. |
| `pin-stale` | An amendment was approved after this spec was built. Re-pin and re-confirm every field. |
| `remote-tag-not-fetched`, `tag-not-published`, `tag-diverged` | This checkout and the remote disagree about the record's saved versions. Fetch, then try again. |
| `review-missing` | Nobody has independently reviewed this version of the spec yet. Run the reviewer, then record its verdict. |
| `review-blocking` | The review found problems that must be fixed. Take each to the person. |
| `review-stale` | The spec or record changed after the review. Review again, or, if it was a MINOR review, the person can knowingly accept its findings for the spec as it now stands. |
| `accept-not-minor` | Only a MINOR review can be accepted. A blocking review must be revised; a READY one needs no acceptance. |
| `findings-required` | Name the findings that are being carried, one per line. |
| `review-minor-unaccepted` | The review found minor revisions that were neither fixed nor knowingly accepted. Fix them and review again, or the person accepts the findings for the spec as it stands (`review.ts accept`). |
| `review-not-isolated` | The review was done by the same assistant that wrote the spec. Say so plainly, and approve only if the person knowingly accepts it. |
| `blocking-open-item` | An open question must be settled before hand-off. |
| `record-amended` | The record gained an amendment (or a new freeze) after this spec was approved, so the approval is obsolete. Re-derive the spec, review it and approve it again. |
| `spec-changed-since-approval` | The spec changed after it was approved. Check it again and re-approve. |
| `grammar`, `vague-term`, `internal-term`, `system-actor`, `system-state-outcome`, `ears-shall`, `not-one-sentence` | A scenario line breaks the one-sentence form, uses a word that cannot be tested, names an internal part, or describes the system instead of what a person sees. Read it back and ask for a rewrite. |
