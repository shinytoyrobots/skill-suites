# Derivation: ev

Written for this repository from a research brief on designing, implementing and executing evaluations of AI skills and skill suites, and the build specification that followed it. Nothing was ported from another skill library. Edited here from now on.

## What the suite takes from the brief

- **Four stages, four skills, no router.** Design, build, run and compare each own files the next stage reads. The host routes by description. A shared plan file or routing skill would add a fifth thing to keep in step.
- **Outcome before routing.** Success is scored on the end state with checks written without reading the candidate. Which skill loaded is a separate annotation, so a correct answer from the wrong skill is visible instead of hidden.
- **Matched trials and honest uncertainty.** Candidate and baseline run the same task and repeat; the estimator is the per-task mean difference, with cluster-robust standard errors when tasks share a fixture, Holm adjustment across several contrasts, and a refusal to name a winner with fewer than two independent units.
- **Judges are measured before they are trusted.** Calibration against human labels (precision, recall, F1, Cohen's kappa) gates a model grader; pairwise judging runs in both orders with the arm mapping withheld, and a position reversal is a tie.
- **Lock, then explain.** The verdict is computed by a script and digested before anyone reads a candidate body or identifiable trace.

## Deliberate choices in this repository

- **Spec format**: `eval-spec.json`, not YAML, so stdlib `json` reads it with no subset to document.
- **Deterministic work in scripts**: contract validation, preflight, statistics, stopping rules, blind-pair preparation and the ledger are `python3 -I` stdlib-only scripts under `_shared/`, vendored into each skill that runs them. `evlib.py` and `ev-schema.json` travel with every script. The agent authors tasks and rubrics and writes the post-verdict diagnosis.
- **One schema file** with a `$defs` entry per record type and `assets/ev-examples.json` with one valid example of each. The scripts carry a small checker for the schema keywords they use and refuse anything it cannot resolve.
- **Backends behind an adapter boundary.** Promptfoo first; Inspect AI with Docker when multi-step state or stronger isolation is needed. Skill-load extraction rules per backend are code (`evlib.extract_loads`) with tests; an unsupported format yields "unknown", never zero.
- **Project-local state**: everything lives in `./.ev/<experiment>/`. No home-directory state, no network calls from the suite's own scripts.
- **Not shipped**: an `ev-ablate` skill for automated pruning (structure-aware Shapley valuation, length-neutral controls, held-out trigger optimization). It waits for mature skills or larger suites; a candidate revision would re-enter through the four stages under frozen criteria.

## Tests

`_shared/tests/test_ev.py` (run `python3 -I skills/ev/_shared/tests/test_ev.py`) builds a miniature experiment and checks the contracts, the statistics against hand-computed values, preflight blocking, resume and budget behavior, blind judging and calibration. It is not installed with any skill.
