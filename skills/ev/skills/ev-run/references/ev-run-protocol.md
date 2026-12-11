# Executing and grading

Preconditions: `preflight-report.json` says `ready`, and its input digests match the files now. Otherwise stop and send the user to ev-build.

## Manifest

Write `runs/<run-id>/manifest.json` before the first trial: digests of spec, tasks, harness, grader and each candidate (git SHA, dirty flag, tree digest from `fixtures/<arm>/ARM.json`), backend and model versions, settings, seeds if supported, status `running`. Compute the digests with the same rules the validator uses (`ev-validate.py run` checks them). A frozen input change means a new run id.

## Executing

- Matched arms run on the same task and repeat in fresh workspaces, concurrently within budget. `ev-ledger.py pending <exp> <run-id>` lists what is left and rotates arm order by task and repeat to counterbalance launch order.
- Fixed policy: `k` paired trials per task (3 by default). Sequential policy: two initial matched rounds across all tasks, then `ev-score.py sequential <exp> <run-id>` at each round boundary; add one full matched round only when it says `continue`: `ev-ledger.py pending` schedules round 3 and beyond only after a logged `continue` for the round before it, up to the spec ceiling. Every call logs a stopping decision.
- Write each finished attempt with `ev-ledger.py append` (atomic). A trial that finished with a timeout, token-budget exhaustion or tool-loop cap is a **valid failure** (`timeout`, `budget_exhausted`, `tool_loop_cap`) and scores 0. HTTP failures, rate limits, harness crashes (`infra_error`), missing output (`missing_output`) and interrupted grading (`grading_interrupted`) are **not** task failures: retry them once under the same manifest (a second failure stays excluded, and `ev-ledger.py` refuses a third attempt); concurrent `append` calls are serialized by a lock file in the run directory; the earlier attempt moves to `attempts.jsonl` with its cost.
- Stop launching when `pending` reports `stopped_by_budget` or a limit is reached. Set the manifest status to `partial` and report missing partners and reasons. A partial run yields a coverage report only.
- Write `telemetry.json`: coverage (expected, recorded, missing, by reason), budget spent including retries and judge calls, per-arm totals with unknown usage counted separately.

## Grading

1. **Outcomes first.** Deterministic checks: `ev-ledger.py grade <exp> <run-id> <task> <arm> <repeat> <output-dir>` prints grade rows; append them to `grades.jsonl`. Judge checks: one yes/no question with inlined evidence, in a context that holds no skill bodies, arm names or traces. A grader that cannot decide records `ungradable` with evidence.
2. **Diagnostics** (selection, following, composition, reflection) go in as separate rows with `required: false`.
3. **Pairwise** for open-ended head-to-head tasks: `ev-blind.py prepare <exp> <run-id> <contrast-id> <staging>` writes two judge inputs per pair, one per order, with anonymized outputs; give a judge only the staging directory. Collect `{pair_id, order, verdict: A|B|tie|abstain}` lines and run `ev-blind.py reconcile`. A position reversal is a tie; explicit ties stay ties; abstentions are counted separately. For three arms run every declared contrast (all three pairs when a full ranking is declared).
4. **Grader feedback**: write `eval-feedback.json` with evidence for trivial passes, unverifiable claims, valid alternatives rejected and failures the rubric missed. Freeze the grades for the run. Proposed corrections belong to a new spec revision.

When the run is finished, set the manifest status to `complete`, validate with `ev-validate.py run`, and stop. Do not state which arm won; that is ev-compare's job after the verdict is locked.
