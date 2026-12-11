# Comparing and explaining

## Order of work

1. `ev-validate.py run <exp> <run-id>`; stop on any error.
2. `ev-score.py verdict <exp> <run-id>` writes, locks and digests `verdict.json` from the normalized records. **Do this before opening any candidate skill body or any identifiable trace.** A partial run gets `coverage-report.json` and no verdict.
3. `ev-score.py verify` proves the verdict reproduces from the records. Run it again before delivering the report.
4. Only then read traces and candidate bodies for diagnosis.

## What the numbers mean

Estimates are candidate minus baseline in percentage points, with a paired standard error, 95% interval, number of independent units and the correlation of arm-level task means.

- **Binary-success tasks**: each task's mean difference in success across matched repeats, averaged over tasks. Independent tasks: SE is the sample SD of task differences over sqrt(N), t interval with df = N - 1. Shared fixtures: CR1 cluster-robust SE with fixture as the cluster, df = G - 1; G < 10 is flagged. Repeats never add independent units.
- **Pairwise-only tasks**: each matched pair scores +1 (candidate win), -1 (baseline win) or 0 (tie or reversal); abstentions leave the denominator and are reported. Same task-mean estimator.
- Fewer than two independent units: uncertainty is unavailable and **no winner is declared**.
- An interval containing zero is "statistically indistinguishable". It does not establish equivalence.
- Several contrasts: one primary, plus Holm-Bonferroni across secondaries (`primary_plus_holm`), or Holm across all (`holm_all`). The verdict holds raw and adjusted p-values and the decision under each.
- Exclusions (infrastructure errors, missing output, ungradable) leave the pair out; counts by arm and reason sit next to the estimate so lopsided missingness is visible.
- Sequential policy: the conventional scorecard uses the fixed initial rounds (k = 2); adaptive evidence (Normal-Inverse-Gamma posterior, half-width, rounds, stopping log) is reported separately.

## Decision views to put in the report

| View | Must show |
|---|---|
| All modes | `pass@1`, `pass@k` (any success) and `pass^k` (all successes) at the stated k; for pairwise tasks net win rate with win, loss, tie and abstention counts. Activation, tokens, estimated cost and latency beside quality, with unknowns counted |
| Skill vs none | Absolute lift and normalized change (lift over 1 minus baseline for positive lift, lift over baseline for negative; undefined at a zero denominator). Every eligible task stays in the primary estimate; activation is a separate breakout. Flag flat or negative lift with more than 20% token inflation |
| Skill vs skill | Matched wins, losses, ties, abstentions; swapped-order agreement and first-position preference; regression-case results; cost against quality; Pareto dominance (at least as good on every declared dimension, better on one) |
| Suite vs suite | Shared domain outcomes plus each arm's routing counts: intended hit, forbidden sibling load, no load on expected-trigger cases, correct silence, capture by broad skills, handoffs per expected transition, end-to-end multi-step success. Give counts with denominators and missing trace coverage. Show the frontier on quality, tokens and latency |

A correct outcome with the wrong skill loaded passes outcome checks and appears in the routing table. A richer catalog earns no outcome credit for invoking more skills.

## Diagnosis

- Link every explanation to specific trial IDs (`task / arm / repeat`). Label each as **observed** (visible in the trace or output) or **hypothesis** (a guess about cause).
- Review `review_flags` in the verdict: always-pass checks, zero-pass tasks, high-variance cases.
- If a suspected interaction needs confirming, recommend a matched leave-one-out or length-neutral ablation. Do not run one here.
- Grader or rubric problems become a recommendation for a new spec revision. Candidate changes start a **new experiment**; do not edit the candidate or the frozen inputs to reproduce a better result.

## Report

`comparison-report.md` in the run directory states: the question, the evidence label and task count, frozen input digests and the verdict digest; per-contrast estimates, intervals, adjustments and decisions; coverage and exclusions; the views above; findings tied to trial IDs; limitations (power at this N, single model, judge calibration status, missing traces). Report a loss or an inconclusive result exactly as plainly as a win.
