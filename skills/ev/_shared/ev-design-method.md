# Designing the test

The deliverable is a frozen spec, task set, controls, grading rules and comparison plan. Nothing here inspects how a candidate skill is written until the outcome definition is frozen.

## 1. Find out what exists

Ask for: the workflow being evaluated, the candidate skill or suites, any traces or failures, a dataset or completed run, and which question is being asked.

| Question | Mode | Arms |
|---|---|---|
| Does installing this skill help? | `skill_vs_none` | `none` (no candidate skills) and the skill |
| Should version B replace version A? | `skill_vs_skill` | two pinned revisions |
| Which suite handles our workload better? | `suite_vs_suite` | two catalogs |

A person arriving with an existing dataset or traces enters here and skips collection. Label the evidence honestly (`evidence_label` on each task): `real` (drawn from real work), `examples` (hand-written), `pilot` (fewer than 20 tasks).

## 2. Tasks

1. Target 20 to 50 representative tasks from real work. Record the **first upstream failure** in each trace, group recurring failures and show counts. Name missing coverage. Fewer than 20 is a pilot; say so in the spec and the report.
2. Define answers, reference solutions and checks from the user's intent, domain evidence and the observable end state, written **without reading any candidate skill body**. Freeze this outcome definition first.
3. Separate `dev` from `holdout` by shared source or fixture (`fixture` ids never straddle splits; the validator enforces it). Mark `capability` and `regression` independently of split. Revise criteria on dev only. The final holdout stays out of calibration.
4. Cover explicit requests, implicit triggers, contextual cases and negative scope boundaries. In suite mode add, per skill, positive triggers; hard sibling near-misses with expected and forbidden loads; zero-trigger controls where silence is correct; and multi-step tasks with observable intermediate handoffs. Map each domain step to each arm's acceptable skill sets (`routing` in `task.json`).

## 3. Checks and grading rules

- Prefer executable checks on files, state or structured results (`deterministic` graders: `file_exists`, `file_absent`, `file_contains`, `file_not_contains`, `json_equals`, `all`, `any`; see `assets/task.template.json`).
- For judgment, write one yes/no `question` per criterion with its `evidence` inlined. Declare which checks are `required`; success is the AND of the required checks. A required check that is `ungradable` makes the trial `ungradable`, which is neither pass nor fail.
- Selection, following, composition and reflection are **diagnostic** observations, graded separately and never part of success.
- Every deterministic grader needs a known-good state (`controls.positive`), a deliberately failing state (`controls.negative`) and, where valid alternate solutions exist, `controls.alternates` with the expected result. Keep `reference/` and graders out of anything a solver sees.
- Pairwise-only tasks (open-ended, head-to-head) set `kind: "pairwise"` and carry judge checks only.

## 4. Judge calibration

Needed only when a model grades. Deterministic-only: set `judge.calibration` to `inapplicable`.

1. A human labels 40 to 50 development outputs (pass or fail). Keep at least 20 to 30 stratified pass and fail examples in the validation fold. About 20 labels is a smoke calibration, not a statistical gate.
2. Tune the rubric on the tune fold; measure precision, recall, F1 and Cohen's kappa on the validation fold with `ev-calibrate.py <labels.jsonl> <rubric-version> <exp>`. It writes `calibration-report.json` with sample sizes, disagreements and undefined metrics, and sets `frozen` only when the spec thresholds are met. Otherwise revise the rubric and repeat.
3. With no historical outputs, run the **two-pass loop**: draft tasks here, hand to ev-build, run a dev-only unlabeled pilot in ev-run, return here to label, tune, validate and freeze the rubric, then run the benchmark. Freeze one side while revising the other so skill tuning and grader tuning stay attributable.

## 5. The spec

Fill `assets/eval-spec.template.json`:

- `arms`: one per condition, each with a pinned `revision` (source, and git SHA and tree digest where known; ev-build fills the digest from the snapshot).
- `contrasts`: each names candidate, baseline and role. The positive direction is always candidate minus baseline. For several contrasts set `multiplicity` to `primary_plus_holm` (one primary, Holm across secondaries) or `holm_all`.
- `trials`: fixed `k` of 3 (up to 5), or `sequential` (two initial matched rounds, then full rounds up to a ceiling of 4 to 6) with the Normal-Inverse-Gamma prior, posterior half-width threshold, round ceiling and spending cap written **before** any run.
- `model`, `budgets`, `judge`, `decision_rule` (`alpha`, `inflation_flag`, which static findings block).

At N = 20 tasks only large lifts (about 25 to 35 percentage points) are detectable; write that in the plan so a null result is read correctly.

Run `ev-validate.py spec <exp>`. Hand off to ev-build with the validated spec; do not run anything here.
