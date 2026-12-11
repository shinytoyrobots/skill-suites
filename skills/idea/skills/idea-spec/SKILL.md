---
name: idea-spec
description: Use this skill to turn a frozen hypothesis record into a product spec in given-when-then form that any builder can use, to revise that spec after review, to re-derive it after the record was amended, or to approve it for hand-off. Fire when a record is frozen and the person wants the spec, says the spec needs changing, has just amended the record, or wants to approve or hand off the spec. Not for writing the record itself (that is idea-open).
license: Apache-2.0
compatibility: "Needs Deno 2 and git on the path and a frozen record in a git repository with a remote. Runs its reviewer as an isolated read-only subagent where the host provides one; otherwise inline, and says so."
metadata:
  suite: idea
  argument-hint: "[new <slug> | revise <slug> | repin <slug> | approve <slug>]"
---

# idea-spec

Derive a product spec from the **effective record**: the frozen record plus every approved amendment.
The spec says what must be true for the user, in Given, when, then lines, and what the build must record
so a later verdict is possible. It names no build tool, so any team or coding agent can build from it.

Speak by [voice.md](references/voice.md). The file grammar is [format-grammar.md](references/format-grammar.md).
What makes a spec good, and who checks each point, is [quality-bar.md](references/quality-bar.md).
How to derive each section is [derive.md](references/derive.md).

## Rules that never bend

1. **The record wins.** Nothing in the spec may contradict the effective record. If the spec needs something
   the record does not say, that is an open item or a build-side addition the person approves by name.
2. **Never edit a spec file by hand.** Write through `field.ts` (`set`, `section`, `retitle`), confirm through
   `sidecar.ts`. Text you draft is `--author agent --basis inferred`; text from a source the person named is
   `--basis sourced --source <where>`.
3. **Confirmation is the person's explicit yes after a read-back,** one field per prompt. Never confirm for them.
4. **The Commander's Intent is drafted by you and confirmed by the person.** It must pass the user-focus criteria:
   in the user's situation, no solution named, an end state a person could observe.
5. **Nothing is guessed.** Anything undecided is a numbered open item, marked blocking or not.
6. **The reviewer is not the author.** The spec is judged by a separate reviewer subagent, which never sees your reasoning.
7. **Never approve a spec the scripts refuse.** Approval goes through `approve.ts` only.

## Running the scripts

Scripts are in this skill's `scripts/` folder. Let `S` be the absolute path of the folder holding this SKILL.md. Run them
from the product's repository root, not from `S`. Never add `--allow-all`, `--allow-net` or an unscoped `--allow-run`.
Prefix: `deno run --config "$S/scripts/deno.json"`.

| Step | Arguments |
|---|---|
| The effective record | `--allow-read --allow-run=git "$S/scripts/effective-record.ts" records/<folder> --print` |
| Start the spec | `--allow-read --allow-write --allow-run=git "$S/scripts/init-spec.ts" records/<folder>` |
| Re-pin after an amendment | the same, with `--repin` (clears every confirmation) |
| Write text | `--allow-read --allow-write "$S/scripts/field.ts" set records/<folder>/spec.md <id> --author agent --basis inferred` (text on standard input; a new item such as an extra criterion needs `--under <section-id>`) |
| Add a scenario or measurement section | `... field.ts section records/<folder>/spec.md SCN-002 --title "<title>" --level 3 --after SCN-001`, then `set` |
| Title of a scenario or measurement section | `... field.ts retitle records/<folder>/spec.md SCN-002 --title "<title>"`. The title is part of what the person confirms, so set it before confirming |
| Remove an unused item | `... field.ts remove records/<folder>/spec.md <item-id>` |
| Effective record to a scratch file | `... effective-record.ts records/<folder> --print > <scratch file>` |
| Confirm | `--allow-read --allow-write "$S/scripts/sidecar.ts" confirm records/<folder>/spec.md <id> --by "<name>"` |
| Grammar and leak lint | `--allow-read "$S/scripts/lint-gwt.ts" records/<folder>` |
| Spec check | `--allow-read --allow-run=git "$S/scripts/check-spec.ts" records/<folder> [--handoff]` |
| Record the review | `--allow-read --allow-write --allow-run=git "$S/scripts/review.ts" record records/<folder> --verdict READY\|MINOR\|BLOCKING --reviewer idea-spec-reviewer --isolated yes\|no` |
| Accept a MINOR review knowingly | `--allow-read --allow-write --allow-run=git "$S/scripts/review.ts" accept records/<folder> --by "<name>" --findings-file <scratch file, one finding per line>` |
| Approve a revision | `--allow-read --allow-write --allow-run=git "$S/scripts/approve.ts" records/<folder> --by "<name>"` |
| Is it still approved | the same, with `--verify` |

Script files, which the commands above run and which you never run any other way: [approve.ts](scripts/approve.ts), [check-spec.ts](scripts/check-spec.ts), [effective-record.ts](scripts/effective-record.ts), [field.ts](scripts/field.ts), [init-spec.ts](scripts/init-spec.ts), [lib-args.ts](scripts/lib-args.ts), [lib-digest.ts](scripts/lib-digest.ts), [lib-git.ts](scripts/lib-git.ts), [lib-parse.ts](scripts/lib-parse.ts), [lib-record.ts](scripts/lib-record.ts), [lib-refusal.ts](scripts/lib-refusal.ts), [lib-sidecar.ts](scripts/lib-sidecar.ts), [lib-spec.ts](scripts/lib-spec.ts), [lint-gwt.ts](scripts/lint-gwt.ts), [review.ts](scripts/review.ts), [sidecar.ts](scripts/sidecar.ts), [deno.json](scripts/deno.json), [deno.lock](scripts/deno.lock). Template: [spec.md](assets/spec.md). The reviewer's instructions: [idea-spec-reviewer.md](references/idea-spec-reviewer.md).

A refusal prints `REFUSED <code> [where]: <reason>`. Never show the raw line; say what is wrong in plain words.

## Steps

1. **Start.** Run `effective-record.ts --print` and read it. Ask the person's name for confirmations and approval.
   Run `init-spec.ts`. The learning sentence arrives copied from the record; it needs the person's confirmation.
2. **Derive, in this order**, one field per prompt (a field is a section's text, so a section with three parts is asked part by part and read back once), reading each back before moving on (see [derive.md](references/derive.md)):
   Commander's Intent, purpose and scope (including the problem in the user's situation), scenarios with their
   criteria, measurement criteria (one for every result the verdict rule can return), prohibitions, non-functional
   requirements, real consumers, open items and the settled list, traceability, and the hand-off sheet
   with its product facts.
3. **Read the target's own notes** for earlier failures (feature or pivot): ask which files or sources to read,
   read only those, and turn failures into prohibitions the person confirms.
   If the person answers "I don't know" to a question, do not fill the gap yourself: record it as an open item
   (blocking if the build cannot proceed without it) and move on. If the record itself has a gap (a possible result
   with no row), say so; the fix is an amendment to the record, not a spec edit.
4. **After every answer, recompute:** scenarios, criteria, measurement criteria, traceability and the open list move
   together. Read back what a fuzzy answer was taken to mean. Keep two lists: open items (numbered) and settled
   ones (dated).
5. **Check against reality.** Run `lint-gwt.ts` and `check-spec.ts`; translate every refusal using
   [refusals.md](references/refusals.md) and the table in derive.md. For a feature or pivot, compare the spec
   with the target system; for a new idea, with the alternative the first user uses today.
6. **Review.** Write the effective record to a scratch file, then dispatch the reviewer with only: the quality-bar path (`references/quality-bar.md`), the spec path,
   the effective-record path, the paths of any amendments (so it can check each "Effect on the spec" was carried
   out), and the target-notes paths. Use the host's registered agent if it has one;
   otherwise a fresh subagent with the agent file as its instructions; otherwise follow the file yourself and say it
   ran without isolation. The verdict is READY, MINOR REVISIONS or BLOCKING REVISIONS. Take each finding to the
   person as its own prompt. Revisions loop back to step 4, and any change to the spec makes the review stale.
   After a MINOR review, the person may carry the findings they will not fix instead of re-reviewing after every
   edit: write each carried finding into the spec as a non-blocking open item (`OI-n`, the person confirms each),
   then run `review.ts accept` with the person's name and the findings, one per line. The acceptance holds for the
   spec exactly as it stands then; any later edit voids it. A BLOCKING review can never be accepted. Say plainly
   that the findings are carried, not fixed, and that the builder will see them as open items.
   When the spec is settled, record the verdict with `review.ts record` (`--isolated no` if it ran inline).
   Approval refuses without a current review of exactly this spec, refuses BLOCKING, and refuses an inline review
   unless the person knowingly accepts it (`--accept-inline-review`). If the review was inline, ask about it as its own
   prompt before the approval prompt: say that it is the author marking its own work, and offer to run it again with a
   separate reader or to accept it knowingly.
7. **Approve, as its own prompt.** Show the spec path and say that approval fixes this revision; any later edit
   voids it. Offer three options: approve this revision; read the whole spec once more first; or go back to one
   section. Run `check-spec.ts --handoff`. Only after "approve" and a name, run `approve.ts`.
8. **Commit.** Offer to commit and push the spec, its sidecar, the review and the approval files together; do it only on a yes.
9. **Close** with the block from voice.md. Next step: hand `spec.md` to whoever builds it; the approved spec is the deliverable.

## After an amendment

A record amendment makes the spec stale. Run `init-spec.ts --repin`; it moves the pin, raises the revision and clears
every confirmation. Read the amendment's "Effect on the spec" to the person, then walk every field again, newest
change first, and re-confirm each. Then check, get a fresh review, and approve again. A re-pin proves nothing was re-derived, so the reviewer must
check every amendment's effect against the spec. Approval refuses until this is done.

## Closing block

At most 150 words: what happened; what it means; decisions needed or "None"; next step with a one-clause reason.
State one caveat, for example that the reviewer's findings are judgment and that no script can show a scenario is
the right one.
