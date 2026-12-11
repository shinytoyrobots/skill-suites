#!/usr/bin/env python3
"""Run bookkeeping for ev-run: what is left to do, atomic trial writes, grading, skill-load extraction.

  python3 -I ev-ledger.py pending <exp> <run-id> [--budget-left N]   matched work still to run, launch order counterbalanced
  python3 -I ev-ledger.py append <exp> <run-id> <trial.json>          validate and atomically add one trial row
  python3 -I ev-ledger.py grade <exp> <run-id> <task-id> <arm-id> <repeat> <workspace>
                                                                      grade a task's deterministic checks; prints grade rows
  python3 -I ev-ledger.py loads <backend> <transcript.jsonl>          extract skill loads, or say the format is unsupported

`append` keeps an earlier infra_error / missing_output / grading_interrupted row for the same trial in
attempts.jsonl (its cost counts toward the budget) and replaces it. Any other existing row is a
duplicate and is refused. Stdlib only.
"""
import contextlib
import hashlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402

RETRYABLE = {"infra_error", "missing_output", "grading_interrupted"}
MAX_ATTEMPTS = 2  # one try and one retry


@contextlib.contextmanager
def locked(run_dir):
    """Serialize read-modify-write cycles on a run's files (concurrent appends must not lose rows)."""
    try:
        import fcntl
    except ImportError:  # no flock on this platform; callers must serialize appends themselves
        yield
        return
    Path(run_dir).mkdir(parents=True, exist_ok=True)
    with open(Path(run_dir) / ".ledger.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def load(exp, run_id):
    spec, _ = ev.load_spec(exp)
    tasks = ev.load_tasks(exp, spec)
    return spec, tasks, ev.load_run(exp, run_id, spec, tasks)


def spent(rec):
    s = sum(r["cost_est"] or 0 for r in rec["trials"])
    s += sum((a.get("cost_est") or 0) for _, a in ev.read_jsonl(rec["dir"] / "attempts.jsonl", required=False))
    return s


def cmd_pending(exp, run_id, budget_left=None):
    spec, tasks, rec = load(exp, run_id)
    have = {ev.trial_key(r): r for r in rec["trials"]}
    arms = [a["id"] for a in spec["arms"]]
    k = ev.allowed_rounds(spec, rec["dir"])
    cap = spec["budgets"]["max_cost"]
    left = cap - spent(rec) if budget_left is None else budget_left
    work = []
    for r in range(1, k + 1):
        for t in spec["tasks"]:
            missing = [a for a in arms if (t["id"], a, r) not in have
                       or (have[(t["id"], a, r)]["status"] in RETRYABLE and have[(t["id"], a, r)].get("attempt", 1) < MAX_ATTEMPTS)]
            if not missing:
                continue
            # counterbalance: rotate the arm order by a hash of (task, repeat)
            rot = int(hashlib.sha256(f"{t['id']}:{r}".encode()).hexdigest(), 16) % len(arms)
            order = arms[rot:] + arms[:rot]
            work.append({"task_id": t["id"], "repeat": r, "arms": [a for a in order if a in missing],
                         "retry": [a for a in missing if (t["id"], a, r) in have]})
    out = {"run_id": run_id, "k": k, "budget_left": left, "stopped_by_budget": left <= 0 and bool(work), "work": [] if left <= 0 else work,
           "remaining_pairs": len(work)}
    print(ev.canonical(out))
    return 0


def cmd_append(exp, run_id, trial_path):
    with locked(Path(exp) / "runs" / run_id):
        return _append(exp, run_id, trial_path)


def _append(exp, run_id, trial_path):
    spec, tasks, rec = load(exp, run_id)
    row = ev.read_json(trial_path)
    ev.check_record("trial", row, str(trial_path))
    if row["run_id"] != run_id:
        raise ev.EvError(f"{trial_path}: run_id {row['run_id']!r} differs from {run_id!r}")
    if row["task_id"] not in tasks or row["arm_id"] not in {a["id"] for a in spec["arms"]}:
        raise ev.EvError(f"{trial_path}: unknown task or arm")
    rows = list(rec["trials"])
    key = ev.trial_key(row)
    old = [r for r in rows if ev.trial_key(r) == key]
    attempts = [a for _, a in ev.read_jsonl(rec["dir"] / "attempts.jsonl", required=False)]
    if old:
        if old[0]["status"] not in RETRYABLE:
            raise ev.EvError(f"{trial_path}: duplicate logical result for {key}; the existing row is final ({old[0]['status']})")
        if old[0].get("attempt", 1) >= MAX_ATTEMPTS:
            raise ev.EvError(f"{trial_path}: {key} already used its one retry (attempt {old[0].get('attempt', 1)}, {old[0]['status']}); it stays excluded")
        attempts.append(old[0])
        rows = [r for r in rows if ev.trial_key(r) != key]
        row["attempt"] = old[0].get("attempt", 1) + 1
    else:
        row.setdefault("attempt", 1)
    rows.append(row)
    rows.sort(key=lambda r: (r["repeat"], r["task_id"], r["arm_id"]))
    ev.write_jsonl(rec["dir"] / "trials.jsonl", rows)
    if attempts:
        ev.write_jsonl(rec["dir"] / "attempts.jsonl", attempts)
    print(f"recorded {key} (attempt {row['attempt']})")
    return 0


def cmd_grade(exp, run_id, task_id, arm_id, repeat, workspace):
    spec, tasks, rec = load(exp, run_id)
    task = tasks.get(task_id)
    if task is None:
        raise ev.EvError(f"unknown task {task_id!r}")
    rows = []
    for c in task["checks"]:
        if c["kind"] != "deterministic":
            continue
        result, evidence = ev.run_deterministic(c["grader"], workspace)
        rows.append({"schema_version": "1", "run_id": run_id, "task_id": task_id, "arm_id": arm_id, "repeat": int(repeat),
                     "criterion_id": c["id"], "rubric_version": task.get("rubric_version", "r1"), "category": "outcome",
                     "required": c["required"], "result": result, "evidence": evidence})
    for r in rows:
        print(ev.canonical(r))
    return 0


def cmd_loads(backend, path):
    events = []
    for _, e in ev.read_jsonl(path):
        events.append(e)
    loads, why = ev.extract_loads(backend, events)
    print(ev.canonical({"backend": backend, "supported": loads is not None, "loads": loads, "reason": why}))
    return 0 if loads is not None else 4


def main(argv):
    try:
        c = argv[1] if len(argv) > 1 else ""
        if c == "pending" and len(argv) in (4, 6):
            return cmd_pending(argv[2], argv[3], float(argv[5]) if len(argv) == 6 and argv[4] == "--budget-left" else None)
        if c == "append" and len(argv) == 5:
            return cmd_append(*argv[2:5])
        if c == "grade" and len(argv) == 8:
            return cmd_grade(*argv[2:8])
        if c == "loads" and len(argv) == 4:
            return cmd_loads(argv[2], argv[3])
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
