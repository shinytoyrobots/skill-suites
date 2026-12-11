# ev — evaluating skills and skill suites

"Does installing this skill help?" is easy to ask and easy to answer badly: a handful of prompts, a judgment call on the outputs, and a lift that is mostly noise. The `ev-` suite runs an evaluation as four stages that hand files to each other. A maintainer can ask whether a skill helps, whether version B should replace A, or which suite handles a workload better. The answer is reproducible: outcome lift with uncertainty, evidence that the skill actually loaded, and what it cost.

The suite has four skills, one per stage. Each installs on its own and can start from files someone else made, such as an existing dataset or a finished run. There is no router skill; the host picks one from the descriptions.

| Skill | Does |
|---|---|
| `ev-design` | Turns a workflow, failure traces or competing skills into a frozen test: tasks, controls, grading rules, a calibrated judge when one is needed, and preregistered contrasts. Stops at a validated spec. |
| `ev-build` | Snapshots each arm's skills, configures an isolated runner adapter and runs a preflight that blocks leaked answers, broken graders, drifted inputs and unsupported telemetry. |
| `ev-run` | Executes matched trials, resumes interrupted ones within a budget, grades outcomes, and collects blind two-order pairwise judgments. Stops before saying who won. |
| `ev-compare` | Locks a verdict from the normalized records with a script, then writes a report whose diagnoses are tied to observed trials. A changed candidate starts a new experiment. |

## What it measures

Success is scored on the end state with checks written without reading the candidate. Which skill loaded is recorded separately, so a correct answer from the wrong skill passes the outcome check and shows up in the routing table. Estimates are candidate minus baseline over matched repeats. Standard errors are paired, and cluster-robust when tasks share a fixture. Several contrasts get a Holm adjustment. No winner is named when there are fewer than two independent units.

## Terms

| Term | Meaning |
|---|---|
| Arm | One condition in the test: the candidate skill, or `none` for no skill. |
| Contrast | A preregistered comparison of two arms, always candidate minus baseline. |
| Preregistered, frozen | Written down before any trial runs. Changing it later means a new spec revision. |
| Lift | The candidate's pass rate minus the baseline's, in percentage points. |
| Independent unit | A task, or a group of tasks that share a fixture. Uncertainty is computed over these, not over repeats. |
| Repeat, `k` | How many times each arm runs each task. The default is 3. |
| `pass@k`, `pass^k` | `pass@k`: at least one of `k` runs succeeds. `pass^k`: all `k` runs succeed. |
| Activation | Whether the skill actually loaded during a trial. |
| Routing | Which skills loaded, scored apart from the outcome. Used for suites. |
| Sibling near-miss | A task that sounds like it belongs to one skill but belongs to its neighbor. |

## Run your first evaluation

This walks through the most common case: does one skill help compared with no skill, graded by executable checks. Version A against B and model graders use the same four stages. To compare suites, with a no-skill control, follow [how to compare skill suites](docs/compare-suites.md).

Before you start, have these ready:

- The four `ev-` skills installed, and the path to the skill you want to test.
- 20 to 50 tasks drawn from real work. You write each task's prompt and its pass or fail checks. Fewer than 20 counts as a pilot, and the report says so.
- The agent backend you will test against, with Promptfoo set up behind it. This suite doesn't install or configure them; use their own documentation.
- A spending cap. Trials cost real money.

### 1. Design the test with `ev-design`

Ask your host to use `ev-design` to test whether your skill helps. It interviews you about the tasks and writes each one to `./.ev/<experiment>/tasks/<id>/task.json`, with a passing and a deliberately failing control state. It doesn't open the skill under test until you confirm the outcome definition. After you confirm, that definition is frozen.

Three template details trip up first runs:

- Set `budgets.max_cost` to more than 0 in `eval-spec.json`. A cap of 0 is spent before the first trial, so nothing launches.
- Keep `trials` as `fixed` with `k` of 3.
- Delete the template's `reads-as-traceable` judge check from each task. A judge check with `judge.calibration` set to `inapplicable` blocks preflight.

You are done when `ev-validate.py spec` exits 0 and `ev-design` says "design complete; the next stage is ev-build".

### 2. Build and preflight with `ev-build`

Ask for `ev-build` on the experiment directory. It snapshots your skill into `fixtures/candidate/`, configures the runner adapter in `harness/`, and runs a preflight. You are done when `preflight-report.json` says `ready`.

If it says `blocked`, each failed check names the stage that owns the fix. A broken grader or an answer leak goes back to `ev-design`; a missing adapter stays here. Don't loosen a grader to pass. Rerun the preflight after any change, because its results go stale.

### 3. Run the trials with `ev-run`

Ask for `ev-run`. Before it launches, it shows the trial count (tasks × arms × `k`; 30 tasks, 2 arms and `k` of 3 is 180 runs), your cap and the backend, and waits for you to confirm. If a run is interrupted, ask `ev-run` to resume it. Finished trials are not repeated. A budget stop leaves a `partial` run.

You are done when `ev-run` says "run complete; the next stage is ev-compare". It doesn't say which arm won.

### 4. Read the verdict with `ev-compare`

Ask for `ev-compare` on the run. A script locks `verdict.json` before anyone reads a trace, then the skill writes `comparison-report.md` in the run directory. The report gives the lift in percentage points with its interval, the number of independent units, and cost beside quality. Findings link to specific trials and are marked observed or hypothesis.

The decision text means what it says:

- `candidate better` or `baseline better`: the interval excludes zero.
- `statistically indistinguishable (this does not establish equivalence)`: the interval includes zero. It does not mean the skill does nothing.
- `withheld`: fewer than two independent units, so no winner is named.

If the run was `partial`, `ev-compare` writes a coverage report and no verdict. Go back to `ev-run` and finish it.

## What it costs and what it can detect

- **Money:** every arm runs every task `k` times, and failed attempts that were retried count against the cap.
- **Detectable lift:** at 20 tasks, only lifts of about 25 to 35 percentage points show up. Smaller real effects usually read as indistinguishable. More tasks narrow the interval.
- **Human time:** writing tasks and checks is most of the effort. A model grader adds 40 to 50 hand-labeled outputs for calibration, so start with executable checks.

## Where it writes

- Everything for one experiment goes in `./.ev/<experiment>/` in the project, or the directory you name. That holds the spec, tasks, arm snapshots, harness, preflight report, and each run under `runs/<run-id>/`. Add `.ev/` to `.gitignore` if you don't want experiments committed.
- Trial workspaces are temporary directories outside the project tree, removed when a trial ends.
- Nothing is written to your home directory, and there is no environment variable to set.

## What the host needs

Project file read and write, a shell, and `python3` (standard library only; the scripts run as `python3 -I`). Running trials also needs the agent backend under test, such as the Claude Agent SDK or Codex, with Promptfoo or Inspect AI with Docker behind the adapter. A human must label outputs when a model grader is used. Trials can cost real money; the spec sets a cap and `ev-run` confirms it before starting.

The suite's own scripts make no network calls. A trial's backend can, if the spec allows it; the adapter file records that.

## Install

As a plugin, all four skills at once:

```sh
claude plugin marketplace add shinytoyrobots/skill-suites
claude plugin install skill-suites-ev@skill-suites

grok plugin install shinytoyrobots/skill-suites#skills/ev
```

As individual skills, with any Agent Skills host:

```sh
npx skills add shinytoyrobots/skill-suites --skill ev-design --skill ev-build \
  --skill ev-run --skill ev-compare
```

Each skill installs on its own and carries the scripts and reference files it needs.

## Not included

An automated pruning skill (`ev-ablate`) is deferred until mature skills or larger suites justify it. Until then `ev-compare` recommends a matched leave-one-out or length-neutral ablation, and any change to a candidate comes back through the four stages as a new experiment.

This suite was written for this repository, not ported. [How the ev suite was derived](_shared/DERIVATION.md) records its design choices and how to run its tests.

## License

Apache-2.0. See [LICENSE](https://github.com/shinytoyrobots/skill-suites/blob/main/LICENSE).
