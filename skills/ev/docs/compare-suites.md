# How to compare skill suites against each other and against no skill

This guide shows you how to test two or more suites on the same workload, with a no-skill control, using the four `ev-` skills. You end with a locked verdict. The report shows which suite produced better outcomes. It also shows whether each suite loaded the right skills to get there.

It builds on [Run your first evaluation](../README.md#run-your-first-evaluation). Read that first if you haven't run an `ev-` experiment before. This guide covers only what changes for suites.

## Before you start

- The four `ev-` skills installed, and each suite's skill directories on disk. A suite here means the skills you would install together, and you pass each skill directory separately.
- 20 to 50 tasks from real work, plus the suite-specific tasks in step 1. Fewer than 20 counts as a pilot.
- An agent backend that reports which skills loaded: the Claude Agent SDK or Codex. Routing results depend on it. Codex doesn't extract explicit skill invocations yet, so those loads can come back as unknown. Backend setup is outside this suite; use the tools' own documentation.
- A spending cap. Trials cost real money.

The three-arm layout (two suites plus `none`) passes the validator, but the suite's tests cover only a two-suite comparison. Treat the first three-arm run as a pilot of the method.

## 1. Design the test with `ev-design`

Ask `ev-design` to compare your suites. It asks what decision the result feeds. Answer with something like "choose between suite A and suite B for report writing". That sets the mode to `suite_vs_suite`.

Declare one arm per suite and one for the control. In `eval-spec.json`:

```json
"mode": "suite_vs_suite",
"arms": [
  {"id": "none", "kind": "none", "revision": {"source": "none"}},
  {"id": "s1", "kind": "suite", "skills": ["report-writer"],
   "revision": {"source": "./suite-one", "git_sha": null, "dirty": null, "tree_digest": null}},
  {"id": "s2", "kind": "suite", "skills": ["extract", "write"],
   "revision": {"source": "./suite-two", "git_sha": null, "dirty": null, "tree_digest": null}}
],
"contrasts": [
  {"id": "s1-vs-s2", "candidate": "s1", "baseline": "s2",
   "positive_direction": "candidate_minus_baseline", "role": "primary", "kind": "suite_vs_suite"},
  {"id": "s1-vs-none", "candidate": "s1", "baseline": "none",
   "positive_direction": "candidate_minus_baseline", "role": "secondary", "kind": "suite_vs_suite"},
  {"id": "s2-vs-none", "candidate": "s2", "baseline": "none",
   "positive_direction": "candidate_minus_baseline", "role": "secondary", "kind": "suite_vs_suite"}
],
"multiplicity": "primary_plus_holm"
```

The template's defaults don't fit this layout:

- Set `kind` to `suite_vs_suite` on every contrast, including the ones against `none`. A contrast whose kind differs from the spec's `mode` is rejected.
- Change `multiplicity` from `none`. With more than one contrast, the validator stops with "more than one contrast needs 'primary_plus_holm' or 'holm_all'". `primary_plus_holm` needs exactly one `primary` contrast.
- List each skill under `skills` by its directory name. A `none` arm has no `skills`.
- Rename the task template's `routing.candidate` key to your arm ids. A routing key that isn't an arm id is an error.
- Set `budgets.max_cost` to more than 0 and keep `trials` as `fixed` with `k` of 3.
- Delete the task template's `reads-as-traceable` judge check, as in the first-evaluation guide.

### Write tasks that can test routing

Outcome checks are shared across arms and never mention a skill. Add tasks that test which skills load. Set each task's `category`:

- `explicit` or `implicit`: requests that should trigger each suite's skills.
- `sibling_near_miss`: a request that sounds like one skill but belongs to another. For example, "extract the totals into a table" is close to report writing but is an extraction job.
- `zero_trigger`: an unrelated request where no skill should load.
- `multi_step`: a task that needs skills in sequence.

Without sibling near-miss or zero-trigger tasks, the validator warns: "suite mode without sibling near-miss or zero-trigger tasks cannot test routing".

Then add a `routing` block to each task, keyed by arm id. Forbidden loads and handoffs are scored separately, so put them on different tasks. Don't forbid a skill that the same task expects in a handoff.

On a sibling near-miss task, say which skill is wanted and which is forbidden. Here `s2` should use its extraction skill and not its writing skill:

```json
"routing": {
  "s2": {
    "expected_skills": ["extract"],
    "forbidden_skills": ["write"],
    "expect_silence": false
  }
}
```

On a multi-step task, expect both skills and add the handoff, which checks that `extract` loads before `write`:

```json
"routing": {
  "s2": {
    "expected_skills": ["extract", "write"],
    "forbidden_skills": [],
    "expect_silence": false,
    "handoffs": [["extract", "write"]]
  }
}
```

Names in `expected_skills` and `forbidden_skills` must match the skill directory names in the arm's `skills` list. An arm without an entry isn't scored on routing. Leave `none` without routing entries: it has no skills to load, and this suite's documentation doesn't describe routing for it. Read the control's outcome numbers only.

The [worked suite comparison](../_shared/ev-worked-example.md) explains how one correct report can fail routing.

You are done when `ev-validate.py spec` exits 0 and `ev-design` says "design complete; the next stage is ev-build". Read each warning. A task count under 20 and missing tree digests are expected here; `ev-build` pins the digests.

## 2. Build and preflight with `ev-build`

`ev-build` snapshots each suite arm from the skill directories you give it. There's no whole-suite snapshot, so each skill directory is passed separately. The command looks like this, run with `scripts/` resolved to the `ev-build` skill's directory and `<project>` as your project root:

```sh
python3 -I scripts/ev-stage.py snapshot <project>/.ev/<experiment> s2 <project>/suite-two/skills/extract <project>/suite-two/skills/write
```

Each directory must hold a `SKILL.md` and no symlinks. The `none` arm gets no snapshot. Two source directories with the same name inside one arm are an error.

Check three things before you accept the preflight:

- **Ambient skills.** Run `ev-stage.py ambient` and confirm the adapter hides every skill from your own installation. An ambient skill that loads during a trial shows up as an unexpected load in every arm, including `none`.
- **Skill-load telemetry.** If any task has routing and the backend can't report loads, the `telemetry-support` check blocks. Switch backends or drop the routing expectations. Don't treat unknown loads as zero.
- **Description warnings.** Preflight warns when two skill descriptions in one arm share many terms (`description-overlap`) or a description reads as a catch-all (`catch-all-description`). It compares skills inside each arm, never across suites. To make either warning block, list its id under `decision_rule.blocking_static_findings` in the spec, which is a spec revision from `ev-design`.

You are done when `preflight-report.json` says `ready` and `ev-build` says "build complete; the next stage is ev-run".

## 3. Run the trials with `ev-run`

Every arm runs every task and repeat, including `none`. Trials are tasks × arms × `k`: 20 tasks, 3 arms and `k` of 3 is 180 runs. Arm order is rotated per task and repeat so no suite always goes first. Confirm the count and your cap when `ev-run` asks.

Pairwise judging is optional here. Use it only for open-ended tasks that no executable check can grade.

You are done when `ev-run` says "run complete; the next stage is ev-compare".

## 4. Read the verdict with `ev-compare`

`ev-compare` locks `verdict.json` first, then writes `comparison-report.md`. Read it in this order:

1. **Shared outcomes.** Pass rates per arm, then each contrast's lift in percentage points with its interval. With several contrasts, the report shows raw and Holm-adjusted results. Use the adjusted decision. "Statistically indistinguishable" doesn't mean equivalent.
2. **Routing counts per arm, with denominators.** These are intended hits, forbidden sibling loads, correct silence, and handoffs per expected transition. Check the unknown-trace count first. Trials with no usable trace are counted as unknown, not as zero loads.
3. **The frontier.** Quality, tokens and latency together. An arm with unknown token or latency data is left off the frontier, not ranked.

Two patterns to expect:

- A suite can pass an outcome check while the wrong skill loaded. The routing table shows that error. Outcome lift alone would hide it.
- A suite doesn't earn outcome credit for invoking more skills.

The `none` arm is your anchor. If a suite doesn't beat `none` on outcomes, its extra skills aren't helping on this workload, whatever the routing counts say. The report labels each explanation observed or hypothesis and links it to a trial as `task / arm / repeat`.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "more than one contrast needs 'primary_plus_holm' or 'holm_all'" | The spec still has `multiplicity: none`. | Set it to `primary_plus_holm` and mark exactly one contrast `primary`. |
| Validator warning about sibling near-miss or zero-trigger tasks | No task can test routing. | Add tasks with those categories. |
| `telemetry-support` blocks | The backend can't report skill loads. | Use the Claude Agent SDK or Codex, or remove routing expectations. |
| Many `unknown_trace` trials | The transcript format wasn't recognized. | Check the extraction with `ev-ledger.py loads <backend> <transcript.jsonl>` before rerunning. |
| An arm is missing from the frontier | Its token or latency usage is unknown. | Record usage through the adapter, or read quality alone. |
| `verdict` exits with 3 | The run isn't complete. | Go back to `ev-run` and finish it. |

## Related

- [Run your first evaluation](../README.md#run-your-first-evaluation)
- [Worked suite comparison](../_shared/ev-worked-example.md)
- [Experiment contracts](../_shared/ev-contracts.md)
- [Backends, adapters and isolation](../_shared/ev-backends.md)
