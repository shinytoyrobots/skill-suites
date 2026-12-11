"""Builds a miniature ev- experiment on disk for the tests."""
import copy
import json
import os
import subprocess
import sys
from pathlib import Path

SHARED = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SHARED))
import evlib as ev  # noqa: E402


def run(script, *args, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run([sys.executable, "-I", str(SHARED / script), *map(str, args)], capture_output=True, text=True, env=e)
    return r.returncode, r.stdout, r.stderr


def base_spec(n_tasks=4, k=3, mode="skill_vs_none", arms=None, contrasts=None, fixtures=None, multiplicity="none"):
    arms = arms or [
        {"id": "none", "kind": "none", "revision": {"source": "none"}},
        {"id": "cand", "kind": "skill", "skills": ["report-writer"], "revision": {"source": "./cand", "git_sha": None, "dirty": None, "tree_digest": None}},
    ]
    contrasts = contrasts or [{"id": "cand-vs-none", "candidate": "cand", "baseline": "none", "positive_direction": "candidate_minus_baseline", "role": "primary", "kind": mode}]
    tasks = []
    for i in range(1, n_tasks + 1):
        tasks.append({"id": f"t{i}", "split": "dev" if i <= n_tasks // 2 else "holdout",
                      "fixture": (fixtures or {}).get(i, f"f{i}"), "kind": "outcome", "tier": "regression" if i == 1 else "capability", "category": "explicit"})
    return {"schema_version": "1", "experiment": "mini", "experiment_version": "1", "mode": mode, "arms": arms, "contrasts": contrasts,
            "multiplicity": multiplicity, "tasks": tasks,
            "model": {"backend": "claude-agent-sdk", "model": "m", "settings": {}},
            "budgets": {"max_cost": 10, "currency": "USD", "timeout_ms": 1000},
            "trials": {"policy": "fixed", "k": k}, "judge": {"calibration": "inapplicable"}, "decision_rule": {"alpha": 0.05, "inflation_flag": 0.2}}


def task_doc(tid, routing=None, judge=False):
    t = {"schema_version": "1", "id": tid, "prompt": f"Write report.md for {tid}.", "initial_state": "initial", "rubric_version": "r1",
         "checks": [{"id": "has-ok", "kind": "deterministic", "required": True, "grader": {"type": "file_contains", "path": "report.md", "pattern": "^OK$"}}],
         "controls": {"positive": {"state_dir": "controls/good", "expected": "pass"}, "negative": {"state_dir": "controls/bad", "expected": "fail"}}}
    if routing:
        t["routing"] = routing
    return t


def make_experiment(root, spec=None, routing=None, pairwise_tasks=()):
    root = Path(root)
    spec = spec or base_spec()
    for t in spec["tasks"]:
        if t["id"] in pairwise_tasks:
            t["kind"] = "pairwise"
    root.mkdir(parents=True, exist_ok=True)
    ev.write_json(root / "eval-spec.json", spec)
    for t in spec["tasks"]:
        td = root / "tasks" / t["id"]
        (td / "initial").mkdir(parents=True)
        (td / "initial" / "docs.txt").write_text("alpha\nbeta\n")
        (td / "controls" / "good").mkdir(parents=True)
        (td / "controls" / "good" / "report.md").write_text("OK\n")
        (td / "controls" / "bad").mkdir(parents=True)
        (td / "controls" / "bad" / "report.md").write_text("nope\n")
        doc = task_doc(t["id"], (routing or {}).get(t["id"]))
        if t["kind"] == "pairwise":
            doc["checks"] = [{"id": "better", "kind": "judge", "required": True, "question": "Is the report traceable?", "evidence": ["docs.txt"]}]
        ev.write_json(td / "task.json", doc)
    (root / "harness").mkdir()
    ev.write_json(root / "harness" / "adapter.json", {"backend": spec["model"]["backend"], "invocation": ["adapter", "run"]})
    for a in spec["arms"]:
        if a["kind"] != "none":
            sk = root / "src" / a["id"] / "report-writer"
            sk.mkdir(parents=True, exist_ok=True)
            (sk / "SKILL.md").write_text("---\nname: report-writer\ndescription: Writes a report from supplied documents.\n---\nBody.\n")
            rc, out, err = run("ev-stage.py", "snapshot", root, a["id"], sk)
            assert rc == 0, err
    return root, spec


def make_run(root, spec, outcomes, run_id="run1", status="complete", tokens=None, trial_status=None, invocations=None, extra_trials=None):
    """outcomes: {(task, arm, repeat): True|False|None}. None = no trial row.
    trial_status: {(task, arm, repeat): status}. Grades are written for completed trials."""
    root = Path(root)
    tasks = ev.load_tasks(root, spec)
    rd = root / "runs" / run_id
    rd.mkdir(parents=True, exist_ok=True)
    cands = {}
    for a in spec["arms"]:
        if a["kind"] != "none":
            info = ev.read_json(root / "fixtures" / a["id"] / "ARM.json")
            cands[a["id"]] = {"git_sha": info["git_sha"], "dirty": info["dirty"], "tree_digest": info["tree_digest"]}
    man = {"schema_version": "1", "run_id": run_id, "experiment": spec["experiment"], "status": status,
           "digests": {"spec": ev.file_digest(root / "eval-spec.json"), "tasks": ev.tree_digest(root / "tasks"),
                       "harness": ev.tree_digest(root / "harness"), "grader": ev.grader_digest(tasks), "candidates": cands},
           "backend": {"name": "claude-agent-sdk", "version": "1"}, "settings": {}}
    ev.write_json(rd / "manifest.json", man)
    trials, grades = [], []
    for (t, a, r), ok in sorted(outcomes.items()):
        if ok is None:
            continue
        st = (trial_status or {}).get((t, a, r), "completed")
        tok = (tokens or {}).get(a)
        trials.append({"schema_version": "1", "run_id": run_id, "task_id": t, "arm_id": a, "repeat": r, "attempt": 1, "status": st,
                       "output_ref": f"outputs/{t}.{a}.{r}", "transcript_ref": None,
                       "invocations": (invocations or {}).get((t, a, r)), "tokens": {"total": tok} if tok is not None else None,
                       "duration_ms": 1000, "cost_est": 0.1, "currency": "USD"})
        if st == "completed" and any(c["id"] == "has-ok" for c in tasks[t]["checks"]):
            grades.append({"schema_version": "1", "run_id": run_id, "task_id": t, "arm_id": a, "repeat": r, "criterion_id": "has-ok",
                           "rubric_version": "r1", "category": "outcome", "required": True, "result": "pass" if ok is True else ("ungradable" if ok == "ungradable" else "fail"),
                           "evidence": "checked report.md"})
    for x in extra_trials or []:
        trials.append(x)
    ev.write_jsonl(rd / "trials.jsonl", trials)
    ev.write_jsonl(rd / "grades.jsonl", grades)
    return rd


def full(spec, f, k=3):
    """Build an outcomes dict from f(task, arm, repeat) -> bool."""
    return {(t["id"], a["id"], r): f(t["id"], a["id"], r) for t in spec["tasks"] for a in spec["arms"] for r in range(1, k + 1)}
