# ev- experiment contracts

Four skills exchange files. Nothing else connects them, so each skill can be installed alone and each stage can start from files someone else made. All paths are relative to the experiment directory, `./.ev/<experiment>/` by default (the user may name another; never write evaluation state outside it).

## Files and owners

| Producer | File | Holds |
|---|---|---|
| ev-design | `eval-spec.json` | Schema and experiment version, mode, arms with pinned revisions, preregistered contrasts, multiplicity policy, task index and split, fixture clusters, model and settings, budgets, trial and stopping policy, judge calibration thresholds, decision rule |
| ev-design | `tasks/<id>/task.json` and its `initial/`, `controls/`, `reference/` | Prompt, initial state, evidence, checks, positive and negative controls, per-arm routing expectations |
| ev-design | `calibration-report.json` | Labels, split, metrics, disagreements, rubric version, freeze status |
| ev-build | `fixtures/<arm>/skills/`, `fixtures/<arm>/ARM.json` | Immutable snapshot of the arm's skill tree; git SHA, dirty flag, content tree digest |
| ev-build | `harness/adapter.json` and adapter files | Backend, invocation, dependency versions |
| ev-build | `preflight-report.json` | Ready or blocked, per-check severity, owner and evidence, control results, input digests |
| ev-run | `runs/<run-id>/manifest.json` | Digests of spec, tasks, harness, grader and every candidate; backend and model versions; settings; status |
| ev-run | `runs/<run-id>/trials.jsonl`, `attempts.jsonl` | One final row per logical trial; failed attempts kept with their cost |
| ev-run | `runs/<run-id>/grades.jsonl`, `pairwise-blind.jsonl`, `telemetry.json`, `eval-feedback.json` | Criterion-level observations, both ordered judgments per pair, coverage and budget, questionable checks |
| ev-compare | `runs/<run-id>/verdict.json`, `comparison-report.md` | Locked numbers and the explanation tied to trial IDs |

Experiment files hold no secrets and no personal state. Reference answers and graders live under `tasks/<id>/reference/` and the `grader` blocks of `task.json`; a solver never gets either. The skills in this suite ship empty templates and synthetic examples only.

## Keys and digests

- Logical trial key: `(run_id, task_id, arm_id, repeat)`. Grades add `criterion_id` and `rubric_version`. A blind pair joins two completed trials on task and repeat through opaque output IDs; the mapping sits in `runs/<run-id>/.private/blind-map.json`, never in judge inputs.
- Digests are `sha256:` over file bytes; a directory digest hashes the sorted relative paths and file digests. `grader` digests the checks and rubric versions of all tasks.
- A change to any frozen input needs a **new run id**. Old runs stay so verdicts can be reproduced.

## Validation

Scripts run as `python3 -I scripts/<name>.py` (stdlib only). Each skill's `scripts/` holds the schema `ev-schema.json` (one `$defs` file, schema version `"1"`) beside the code, and `assets/ev-examples.json` holds one valid example of every record type.

- `ev-validate.py spec <exp>` checks the spec, every task and the cross-file rules.
- `ev-validate.py run <exp> <run-id>` checks the manifest digests against the files, then every trial, grade and pair.
- `ev-validate.py file <kind> <path>` checks one file (`telemetry`, `eval_feedback`, `calibration_report`, `preflight_report`, `verdict`, and so on).

Validate on write and on read. A failure names the file, the line (record) and the field: unsupported `schema_version`, duplicate JSON key, unknown field, an unknown task in a grade, a digest mismatch, a duplicate logical result, an unresolved `$ref`. Fix the producer's file; never edit a record to make a check pass.

## Spec format

The spec is JSON (`eval-spec.json`), not YAML, so the stdlib parser reads it with no subset rules. `assets/eval-spec.template.json` is the empty template.

## Where each problem goes back

| Found by | Problem | Returns to |
|---|---|---|
| ev-build preflight | Broken grader, answer leak, control that behaves wrongly, uncalibrated judge, task that cannot be solved | ev-design |
| ev-build preflight | Snapshot drift, missing adapter, unsupported telemetry, isolation failure | ev-build |
| ev-run | A task that cannot run as specified | ev-design (through ev-build if the harness is at fault) |
| ev-compare | Defects in a candidate skill | The maintainer. A changed candidate is a **new experiment** |
| ev-compare | Grader or rubric problems seen in the data | A new spec revision from ev-design, never a patch to this run |
