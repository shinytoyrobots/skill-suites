# ev — evaluating skills and skill suites

"Does installing this skill help?" is easy to ask and easy to answer badly: a handful of prompts, a judgment call on the outputs, and a lift that is mostly noise. The `ev-` suite runs an evaluation as four stages that hand files to each other, so a maintainer can ask whether a skill helps, whether version B should replace A, or which suite handles a workload better, and get a reproducible answer: outcome lift with uncertainty, evidence that the skill actually loaded, and what it cost.

The suite has four skills, one per stage. Each installs on its own and can start from files someone else made, such as an existing dataset or a finished run. There is no router skill; the host picks one from the descriptions.

| Skill | Does |
|---|---|
| `ev-design` | Turns a workflow, failure traces or competing skills into a frozen test: tasks, controls, grading rules, a calibrated judge when one is needed, and preregistered contrasts. Stops at a validated spec. |
| `ev-build` | Snapshots each arm's skills, configures an isolated runner adapter and runs a preflight that blocks leaked answers, broken graders, drifted inputs and unsupported telemetry. |
| `ev-run` | Executes matched trials, resumes interrupted ones within a budget, grades outcomes, and collects blind two-order pairwise judgments. Stops before saying who won. |
| `ev-compare` | Locks a verdict from the normalized records with a script, then writes a report whose diagnoses are tied to observed trials. A changed candidate starts a new experiment. |

## What it measures

Success is scored on the end state with checks written without reading the candidate. Which skill loaded is recorded separately, so a correct answer from the wrong skill passes the outcome check and shows up in the routing table. Estimates are candidate minus baseline over matched repeats, with paired standard errors, cluster-robust errors when tasks share a fixture, Holm adjustment across several contrasts, and no winner named when there are fewer than two independent units.

## Where it writes

- Everything for one experiment goes in `./.ev/<experiment>/` in the project, or the directory you name. That holds the spec, tasks, arm snapshots, harness, preflight report, and each run under `runs/<run-id>/`.
- Trial workspaces are temporary directories outside the project tree, removed when a trial ends.
- Nothing is written to your home directory, and there is no environment variable to set.

## What it needs from the host

Project file read and write, a shell, and `python3` (standard library only; the scripts run as `python3 -I`). Running trials also needs the agent backend under test, such as the Claude Agent SDK or Codex, with Promptfoo or Inspect AI with Docker behind the adapter. A human must label outputs when a model grader is used. Trials can cost real money; the spec sets a cap and `ev-run` confirms it before starting.

The suite's own scripts make no network calls. A trial's backend can, if the spec allows it; the adapter file records that.

## Install

As a plugin, all four skills at once:

```sh
claude plugin marketplace add shinytoyrobots/skill-suites
claude plugin install skill-suites-ev@skill-suites
```

Or any skill on its own:

```sh
npx skills add shinytoyrobots/skill-suites --skill ev-design --skill ev-build --skill ev-run --skill ev-compare
```

## Not included

An automated pruning skill (`ev-ablate`) is deferred until mature skills or larger suites justify it. Until then `ev-compare` recommends a matched leave-one-out or length-neutral ablation and any change to a candidate comes back through the four stages as a new experiment.
