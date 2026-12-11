## Where it came from

The ev suite follows how agent and language-model evaluations are run, applied to skills. It starts from a task set with known answers and executable checks wherever possible. Before any model is trusted as a grader, a human labels sample outputs and the grader is measured against them with precision, recall, F1 and Cohen's kappa.

Candidate and baseline run on matched tasks and repeats in fresh workspaces. The estimate is the per-task mean difference. When tasks share a fixture, the standard error is cluster-robust (the CR1 correction), so related tasks don't count as independent evidence. Several contrasts are adjusted with Holm-Bonferroni to limit false positives. Normalized change is Marx and Cummings' lift over the room left to improve. The optional sequential policy adds matched rounds until a Normal-Inverse-Gamma posterior on the task-mean difference is precise enough or a ceiling is hit.

Open-ended comparisons use pairwise judging in both orders with the arm mapping withheld, and a position reversal counts as a tie. Runs go through Promptfoo, with Inspect AI and Docker for stronger isolation. Pass at one, pass at k and pass to the k keep a single lucky run from standing in for reliability. Routing is scored apart from outcome: intended hit, forbidden sibling load, correct silence and handoffs. A correct answer from the wrong skill stays visible.
