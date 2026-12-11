#!/usr/bin/env python3
"""Measure a model grader against human labels and write calibration-report.json.

  python3 -I ev-calibrate.py <labels.jsonl> <rubric-version> <experiment-dir> [--smoke]

labels.jsonl lines: {"output": id, "fold": "tune"|"validation", "human": "pass"|"fail", "judge": "pass"|"fail"}.
Tune on the tune fold; the validation fold is where precision, recall, F1 and Cohen's kappa are measured
(positive class = pass). The report is "frozen" only when the spec's thresholds are met on at least
min_validation_labels validation labels with both classes present; fewer than 30 labels in total is
labeled "smoke" and is not a statistical gate. Undefined metrics are listed, never replaced by zero.
Exit 0 frozen or smoke, 1 revising. Stdlib only.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402


def main(argv):
    smoke_flag = "--smoke" in argv
    argv = [a for a in argv if a != "--smoke"]
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    labels_p, rubric, exp = argv[1], argv[2], Path(argv[3])
    try:
        spec, _ = ev.load_spec(exp)
        rows = [r for _, r in ev.read_jsonl(labels_p)]
        for i, r in enumerate(rows, 1):
            if r.get("fold") not in ("tune", "validation") or r.get("human") not in ("pass", "fail") or r.get("judge") not in ("pass", "fail"):
                raise ev.EvError(f"{labels_p}: line {i}: needs fold tune|validation and human, judge pass|fail")
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1
    if spec["judge"]["calibration"] == "inapplicable":
        rep = {"schema_version": "1", "rubric_version": rubric, "applicable": False, "status": "inapplicable"}
        ev.write_json(exp / "calibration-report.json", rep)
        print("calibration is inapplicable for this experiment")
        return 0
    th = spec["judge"].get("thresholds", {})
    tune = [r for r in rows if r["fold"] == "tune"]
    val = [r for r in rows if r["fold"] == "validation"]
    tp = sum(r["human"] == "pass" and r["judge"] == "pass" for r in val)
    fp = sum(r["human"] == "fail" and r["judge"] == "pass" for r in val)
    fn = sum(r["human"] == "pass" and r["judge"] == "fail" for r in val)
    undefined, m = [], {}
    m["precision"] = tp / (tp + fp) if tp + fp else None
    m["recall"] = tp / (tp + fn) if tp + fn else None
    if m["precision"] is None:
        undefined.append("precision")
    if m["recall"] is None:
        undefined.append("recall")
    if m["precision"] is not None and m["recall"] is not None:
        m["f1"] = 2 * m["precision"] * m["recall"] / (m["precision"] + m["recall"]) if m["precision"] + m["recall"] else 0.0
    else:
        m["f1"] = None
    if m["f1"] is None:
        undefined.append("f1")
    m["kappa"] = ev.cohen_kappa([(r["human"] == "pass", r["judge"] == "pass") for r in val])
    if m["kappa"] is None:
        undefined.append("kappa")
    vp = sum(r["human"] == "pass" for r in val)
    vf = len(val) - vp
    total = len(rows)
    smoke = smoke_flag or total < 30
    need = th.get("min_validation_labels", 20)
    meets = (m["kappa"] is not None and m["f1"] is not None and m["kappa"] >= th.get("min_kappa", 0.7) and m["f1"] >= th.get("min_f1", 0.85)
             and len(val) >= need and vp > 0 and vf > 0)
    status = "smoke" if smoke else ("frozen" if meets else "revising")
    rep = {"schema_version": "1", "rubric_version": rubric, "applicable": True, "status": status,
           "samples": {"tune": len(tune), "validation": len(val), "validation_pass": vp, "validation_fail": vf},
           "metrics": m, "undefined_metrics": undefined, "thresholds": th,
           "disagreements": [{"output": r["output"], "human": r["human"], "judge": r["judge"]} for r in val if r["human"] != r["judge"]]}
    ev.check_record("calibration_report", rep, "calibration-report")
    ev.write_json(exp / "calibration-report.json", rep)
    print(f"calibration {status}: kappa={m['kappa']}, f1={m['f1']} on {len(val)} validation labels ({len(tune)} tune)")
    if status == "smoke":
        print("warning: smoke calibration is not a statistical gate; ev-build treats weak smoke results as blocking", file=sys.stderr)
    return 1 if status == "revising" else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
