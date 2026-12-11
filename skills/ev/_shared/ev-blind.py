#!/usr/bin/env python3
"""Dual-order blind pairwise judging with the arm mapping kept out of judge inputs.

  python3 -I ev-blind.py prepare <exp> <run-id> <contrast-id> <staging-dir>
      For each task of kind "pairwise" and each repeat where both trials completed, write two judge
      input files per pair (one per order) into <staging-dir>/judge-inputs/. Outputs are labeled
      "Output A" and "Output B". The mapping is written to <run>/.private/blind-map.json, which is never
      copied into the staging directory. Scans every input for arm ids, skill names and the run path
      and fails if any appear.
  python3 -I ev-blind.py reconcile <exp> <run-id> <judgments.jsonl>
      judgments.jsonl lines: {"pair_id", "order": 1|2, "verdict": "A"|"B"|"tie"|"abstain"}. Maps each
      back to arms, reconciles, and writes <run>/pairwise-blind.jsonl. A position reversal (the same
      slot wins in both orders) is a tie; an explicit tie stays a tie; an abstention in either order
      is an abstention.

Stdlib only.
"""
import hashlib
import json
import re
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402


def read_output(run_dir, ref):
    p = (run_dir / ref).resolve()
    if run_dir.resolve() not in p.parents:
        raise ev.EvError(f"output_ref {ref!r} leaves the run directory")
    if p.is_file():
        return p.read_text(encoding="utf-8", errors="replace")
    if p.is_dir():
        parts = []
        for f in sorted(x for x in p.rglob("*") if x.is_file()):
            parts.append(f"--- {f.relative_to(p).as_posix()} ---\n" + f.read_text(encoding="utf-8", errors="replace"))
        return "\n".join(parts)
    raise ev.EvError(f"output_ref {ref!r} not found")


def prepare(exp, run_id, contrast_id, staging):
    spec, _ = ev.load_spec(exp)
    tasks = ev.load_tasks(exp, spec)
    rec = ev.load_run(exp, run_id, spec, tasks)
    c = next((x for x in spec["contrasts"] if x["id"] == contrast_id), None)
    if c is None:
        raise ev.EvError(f"unknown contrast {contrast_id!r}")
    rd = rec["dir"]
    by = {ev.trial_key(r): r for r in rec["trials"]}
    st, rdr = Path(staging).resolve(), rd.resolve()
    if st == rdr or rdr in st.parents or st in rdr.parents:
        raise ev.EvError("staging directory must be separate from the run directory")
    out_dir = Path(staging) / "judge-inputs"
    map_path = rd / ".private" / "blind-map.json"
    mapping = ev.read_json(map_path) if map_path.is_file() else {}  # merge: other contrasts keep their mappings
    texts, names = [], set()
    for a in spec["arms"]:
        names |= set(a.get("skills", []))
        if a["kind"] != "none" and len(a["id"]) >= 4:  # the baseline id ("none") and short ids are ordinary words
            names.add(a["id"])
    for t in spec["tasks"]:
        if t["kind"] != "pairwise":
            continue
        task = tasks[t["id"]]
        for r in range(1, ev.allowed_rounds(spec, rd) + 1):
            tc, tb = by.get((t["id"], c["candidate"], r)), by.get((t["id"], c["baseline"], r))
            if not tc or not tb or tc["status"] != "completed" or tb["status"] != "completed":
                continue
            pair_id = hashlib.sha256(f"{run_id}:{contrast_id}:{t['id']}:{r}".encode()).hexdigest()[:16]
            texts_pair = {c["candidate"]: read_output(rd, tc["output_ref"]), c["baseline"]: read_output(rd, tb["output_ref"])}
            if pair_id not in mapping:  # random IDs: nothing about them can be derived from the pair id
                mapping[pair_id] = {"task_id": t["id"], "repeat": r, "contrast_id": contrast_id, "candidate": c["candidate"], "baseline": c["baseline"],
                                    "opaque": {c["candidate"]: secrets.token_hex(5), c["baseline"]: secrets.token_hex(5)}}
            criteria = [{"id": x["id"], "question": x.get("question"), "evidence": x.get("evidence", [])} for x in task["checks"] if x["kind"] == "judge"]
            for order, (first, second) in ((1, (c["candidate"], c["baseline"])), (2, (c["baseline"], c["candidate"]))):
                doc = {"pair_id": pair_id, "order": order, "task_prompt": task["prompt"], "criteria": criteria,
                       "output_a": {"id": mapping[pair_id]["opaque"][first], "text": texts_pair[first]},
                       "output_b": {"id": mapping[pair_id]["opaque"][second], "text": texts_pair[second]},
                       "instructions": "Judge only against the criteria. Answer A, B, tie or abstain."}
                texts.append((f"{pair_id}-order{order}.json", json.dumps(doc, indent=2)))
    for name, body in texts:
        for s in names:
            if re.search(rf"(?<![A-Za-z0-9_-]){re.escape(s)}(?![A-Za-z0-9_-])", body, re.I):
                raise ev.EvError(f"judge input {name} reveals {s!r} (an arm id or skill name); anonymize the output or exclude this pair")
        if str(rd) in body:
            raise ev.EvError(f"judge input {name} contains the run path")
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, body in texts:
        (out_dir / name).write_text(body, encoding="utf-8")
    ev.write_json(map_path, mapping)
    print(f"wrote {len(texts)} judge inputs for {len(mapping)} pairs to {out_dir}; mapping is in {rd / '.private'}")
    return 0


def reconcile(exp, run_id, judgments):
    spec, _ = ev.load_spec(exp)
    tasks = ev.load_tasks(exp, spec)
    rec = ev.load_run(exp, run_id, spec, tasks)
    rd = rec["dir"]
    mapping = ev.read_json(rd / ".private" / "blind-map.json")
    got = {}
    for n, j in ev.read_jsonl(judgments):
        if j.get("pair_id") not in mapping or j.get("order") not in (1, 2) or j.get("verdict") not in ("A", "B", "tie", "abstain"):
            raise ev.EvError(f"{judgments}: line {n}: expected pair_id, order 1|2 and verdict A|B|tie|abstain")
        if (j["pair_id"], j["order"]) in got:
            raise ev.EvError(f"{judgments}: line {n}: duplicate judgment for pair {j['pair_id']} order {j['order']}")
        got[(j["pair_id"], j["order"])] = j["verdict"]
    rows = [r for _, r in ev.read_jsonl(rd / "pairwise-blind.jsonl", required=False)]
    done = {(r["contrast_id"], r["task_id"], r["repeat"]) for r in rows}
    skipped = []
    for pid, m in mapping.items():
        v1, v2 = got.get((pid, 1)), got.get((pid, 2))
        if v1 is None or v2 is None:
            skipped.append(pid)
            continue
        if (m["contrast_id"], m["task_id"], m["repeat"]) in done:
            raise ev.EvError(f"pair {pid} is already reconciled in pairwise-blind.jsonl")
        o1 = {"first": m["candidate"], "second": m["baseline"]}
        o2 = {"first": m["baseline"], "second": m["candidate"]}
        for o, v in ((o1, v1), (o2, v2)):
            o["verdict"] = {"A": "first", "B": "second"}.get(v, v)
        winner = []
        for o in (o1, o2):
            winner.append(o[o["verdict"]] if o["verdict"] in ("first", "second") else o["verdict"])
        if "abstain" in winner:
            res, why = "abstain", "abstention"
        elif "tie" in winner:
            res, why = "tie", "explicit_tie"
        elif winner[0] == winner[1]:
            res, why = ("win_candidate" if winner[0] == m["candidate"] else "win_baseline"), "agree"
        else:
            res, why = "tie", "position_reversal"
        rows.append({"schema_version": "1", "run_id": run_id, "pair_id": pid, "task_id": m["task_id"], "repeat": m["repeat"],
                     "contrast_id": m["contrast_id"], "candidate_arm": m["candidate"], "baseline_arm": m["baseline"],
                     "order1": o1, "order2": o2, "result": res, "reason": why})
    ev.write_jsonl(rd / "pairwise-blind.jsonl", rows)
    print(f"reconciled {len(rows)} pairs; {len(skipped)} pairs still lack a judgment in one order")
    return 0


def main(argv):
    try:
        if len(argv) == 6 and argv[1] == "prepare":
            return prepare(*argv[2:6])
        if len(argv) == 5 and argv[1] == "reconcile":
            return reconcile(*argv[2:5])
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
