# Quality bar for a product spec

Thirteen criteria. The spec skill checks a draft against them before the person signs off. Each is marked who checks it:

- **Scripted:** a script in the suite's scripts decides, and can fail the spec.
- **Reviewer judgment:** the read-only reviewer agent (`idea-spec-reviewer`) decides and reports READY, MINOR REVISIONS or BLOCKING REVISIONS. A judgment is not proof.
- **Both:** the script covers the mechanical part, the reviewer covers the rest. The split is stated.

Criteria 1-8 are about integrity. Criteria 9-13 are about user focus; the working hunch that they produce better products is untested.

## Integrity

| # | Criterion | Checked by | Script covers | Reviewer covers |
|---|---|---|---|---|
| 1 | **Every scenario is testable.** Each acceptance criterion has a pass condition someone could check. No "works well" or "user-friendly". | Both | `lint-gwt.ts`: one-sentence Given, when, then (hard wrapping allowed); banned vague terms | Whether the pass condition is actually checkable |
| 2 | **Every number the verdict needs can be produced.** User goal, then observable signal, then what is recorded, where, when read and by whom. | Both | `check-spec.ts`: every verdict outcome cites a measurement criterion; every quantity in the verdict rows is recorded; each measurement criterion has trigger, response measure, serves, storage, read window and reader | **Measurement sufficiency:** could the person resolving the verdict compute every outcome from the recorded data alone? (A failure rate needs failures and attempts, not only successes.) |
| 3 | **Nothing is guessed.** Anything undecided is a numbered open item, blocking or not. A blocking item stops hand-off. | Scripted | `check-spec.ts`: no blocking open item at hand-off; no blank (`<<fill:`) left | |
| 4 | **Nothing is silently added.** Every scenario, criterion, measurement criterion, prohibition and non-functional requirement traces to the record, or is marked as a build-side addition with who approved it. | Both | `check-spec.ts`: every `SCN`, `AC`, `MC`, `PRH` and `NFR` has a traceability row, and build-side rows name an approver | Whether the named record source really supports the item |
| 5 | **It agrees with the real system.** Checked against the target (feature, pivot) or the stated alternative (greenfield) for contradictions. | Reviewer judgment | | Reads the target and flags conflicts |
| 6 | **Each derived requirement says why, with an example,** so a reviewer can confirm it without asking. | Reviewer judgment | | |
| 7 | **Prohibitions and non-goals are explicit,** including words or patterns the target's users have stalled on before. | Reviewer judgment | | Whether prior failures in the target's notes are covered |
| 8 | **It reads cold.** A non-technical reader can tell whether their problem would be solved; a person or agent who has seen nothing else can build from it. | Reviewer judgment | | Cold read by an agent given only the spec |

## User focus

| # | Criterion | Checked by | Script covers | Reviewer covers |
|---|---|---|---|---|
| 9 | **The problem is stated in the user's situation.** One specific story of why the status quo fails, not a description of a feature. | Reviewer judgment | `check-spec.ts` confirms the section is present and not blank | Whether it is a story and not a feature |
| 10 | **Not a solution in disguise.** For the problem and each scenario ask: is there more than one way to address this? If not, rewrite it. | Reviewer judgment | | The "more than one way?" test |
| 11 | **No internal implementation leak.** Would this wording need to change if the internal implementation did? User-visible technology that is part of the user's task (a web address, a feed, a login) is allowed. Internal choices (a table, a queue, a library) are not. | Both | `lint-gwt.ts`: deny-list of internal-implementation words | The "would the wording change?" test for what the list misses |
| 12 | **Success is user behavior, with a threshold set before the build.** Observable by the user or about the user's behavior, and technology-agnostic. System-internal numbers go to the build plan. | Reviewer judgment | | |
| 13 | **Every scenario serves the outcome.** Anything that supports no named outcome is cut or marked build-side. | Both | `check-spec.ts`: every scenario has a `Serves:` line naming a Commander's Intent key task, or says `Serves: build-side` and has a build-side traceability row with an approver | Whether the named link is real |

## Not required

A named persona. The situation in the Given carries the context.

## Reading the result

A pass on every scripted criterion means the spec is well-formed. It does not mean the spec is good. Reviewer judgments lower the chance of a defect; they do not remove it. Print results with that reading attached (see `voice.md`).
