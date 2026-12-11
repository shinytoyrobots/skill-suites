#!/usr/bin/env python3
"""Deterministic scoring for an ev- run: writes, locks and digests verdict.json.

  python3 -I ev-score.py verdict <experiment-dir> <run-id>      write the locked verdict
  python3 -I ev-score.py verify <experiment-dir> <run-id>       recompute; fail if it differs from verdict.json
  python3 -I ev-score.py sequential <experiment-dir> <run-id>   evaluate the stopping rule at a round boundary

A run whose manifest status is not "complete" gets coverage-report.json and no verdict (exit 3).
Estimates are candidate minus baseline, in percentage points. Stdlib only.
"""
import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402

VALID_FAIL = {"timeout", "budget_exhausted", "tool_loop_cap"}
COUNTED = VALID_FAIL | {"completed"}


class Run:
    def __init__(self, exp, run_id):
        self.exp = Path(exp)
        self.spec, self.warnings = ev.load_spec(exp)
        self.tasks = ev.load_tasks(exp, self.spec)
        self.rec = ev.load_run(exp, run_id, self.spec, self.tasks)
        self.k = self.spec["trials"]["k"]
        self.index = {t["id"]: t for t in self.spec["tasks"]}
        self.trial = {ev.trial_key(r): r for r in self.rec["trials"]}
        self.grades = {}
        for g in self.rec["grades"]:
            self.grades.setdefault((g["task_id"], g["arm_id"], g["repeat"]), []).append(g)
        self.arm = {a["id"]: a for a in self.spec["arms"]}

    def outcome(self, task_id, arm_id, repeat):
        """('pass'|'fail'|'ungradable'|'missing'|<excluded status>, reason)."""
        t = self.trial.get((task_id, arm_id, repeat))
        if t is None:
            return "missing", "no trial recorded"
        if t["status"] in VALID_FAIL:
            return "fail", t["status"]
        if t["status"] != "completed":
            return "excluded", t["status"]
        rows = {g["criterion_id"]: g for g in self.grades.get((task_id, arm_id, repeat), []) if g["category"] == "outcome"}
        need = [c["id"] for c in self.tasks[task_id]["checks"] if c["required"]]
        absent = [c for c in need if c not in rows]
        if absent:
            return "ungradable", f"required check not graded: {absent[0]}"
        if any(rows[c]["result"] == "ungradable" for c in need):
            return "ungradable", "a required check is ungradable"
        return ("pass" if all(rows[c]["result"] == "pass" for c in need) else "fail"), "graded"


def pair_score(p):
    return {"win_candidate": 1, "win_baseline": -1, "tie": 0}.get(p["result"])


def activated(run, arm_id, trial):
    skills = set(run.arm[arm_id].get("skills", []))
    if trial is None or trial["invocations"] is None:
        return None
    return any(i["skill"] in skills for i in trial["invocations"])


def contrast_table(run, c, max_repeat):
    cand, base = c["candidate"], c["baseline"]
    pairs_by_key = {(p["task_id"], p["repeat"]): p for p in run.rec["pairs"] if p["contrast_id"] == c["id"]}
    rows, excl, missing, expected = [], {cand: {}, base: {}}, [], 0
    pooled_c, pooled_b = [], []
    for t in run.spec["tasks"]:
        diffs, cm, bm, act = [], [], [], []
        for r in range(1, max_repeat + 1):
            expected += 1
            if t["kind"] == "pairwise":
                p = pairs_by_key.get((t["id"], r))
                if p is None:
                    missing.append({"task_id": t["id"], "repeat": r, "reason": "no pairwise judgment"})
                    continue
                s = pair_score(p)
                if s is None:
                    missing.append({"task_id": t["id"], "repeat": r, "reason": "abstention"})
                    continue
                diffs.append(s)
                continue
            oc, ob = run.outcome(t["id"], cand, r), run.outcome(t["id"], base, r)
            bad = [(a, o) for a, o in ((cand, oc), (base, ob)) if o[0] not in ("pass", "fail")]
            for a, o in bad:
                key = o[0] if o[0] != "excluded" else o[1]
                excl[a][key] = excl[a].get(key, 0) + 1
            if bad:
                missing.append({"task_id": t["id"], "repeat": r, "reason": "; ".join(f"{a}: {o[1] if o[0] == 'excluded' else o[0]}" for a, o in bad)})
                continue
            cv, bv = oc[0] == "pass", ob[0] == "pass"
            diffs.append(int(cv) - int(bv))
            cm.append(int(cv))
            bm.append(int(bv))
            if activated(run, cand, run.trial[(t["id"], cand, r)]):
                act.append(int(cv) - int(bv))
        if diffs:
            rows.append({"task_id": t["id"], "fixture": t["fixture"], "kind": t["kind"], "diff": ev.mean(diffs), "pairs": len(diffs),
                         "cand_mean": ev.mean(cm) if cm else None, "base_mean": ev.mean(bm) if bm else None,
                         "activated_diff": ev.mean(act) if act else None, "activated_pairs": len(act)})
    return {"rows": rows, "exclusions": excl, "missing": missing, "expected_pairs": expected}


def pearson(xs, ys):
    if len(xs) < 3:
        return None
    mx, my = ev.mean(xs), ev.mean(ys)
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return None if sx == 0 or sy == 0 else sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy)


def decide(est, alpha_p=None, alpha=0.05):
    if est["ci_low"] is None:
        return "withheld: fewer than two independent units, uncertainty unavailable"
    if alpha_p is not None:
        if alpha_p < alpha:
            return "candidate better" if est["estimate"] > 0 else "baseline better"
        return "statistically indistinguishable (this does not establish equivalence)"
    if est["ci_low"] > 0:
        return "candidate better"
    if est["ci_high"] < 0:
        return "baseline better"
    return "statistically indistinguishable (this does not establish equivalence)"


def arm_metrics(run):
    out = {}
    k = run.k
    for aid, a in run.arm.items():
        per_task, full = [], []
        for t in run.spec["tasks"]:
            if t["kind"] != "outcome":
                continue
            outs = [run.outcome(t["id"], aid, r)[0] for r in range(1, k + 1)]
            usable = [o for o in outs if o in ("pass", "fail")]
            if usable:
                per_task.append(usable.count("pass") / len(usable))
            if len(usable) == k:
                full.append(usable)
        all_trials = [r for r in run.rec["trials"] if r["arm_id"] == aid and r["repeat"] <= k]
        # infrastructure errors and missing outputs say nothing about the arm's usage or routing
        trials = [r for r in all_trials if r["status"] in COUNTED]
        toks = [r["tokens"]["total"] for r in trials if r["tokens"]]
        costs = [r["cost_est"] for r in trials if r["cost_est"] is not None]
        durs = [r["duration_ms"] for r in trials if r["duration_ms"] is not None]
        act_known = [activated(run, aid, r) for r in trials]
        reg = [run.outcome(t["id"], aid, r)[0] for t in run.spec["tasks"] if t["tier"] == "regression" and t["kind"] == "outcome" for r in range(1, k + 1)]
        out[aid] = {
            "k": k, "tasks_scored": len(per_task), "tasks_with_all_k_repeats": len(full),
            "pass_at_1": ev.mean(per_task) if per_task else None,
            "pass_at_k_any": ev.mean([int("pass" in u) for u in full]) if full else None,
            "pass_pow_k_all": ev.mean([int(all(o == "pass" for o in u)) for u in full]) if full else None,
            "regression": {"pass": reg.count("pass"), "fail": reg.count("fail"), "unusable": len(reg) - reg.count("pass") - reg.count("fail")},
            "trials": len(trials), "trials_excluded_from_usage": len(all_trials) - len(trials),
            "tokens_total": sum(toks), "tokens_mean": ev.mean(toks) if toks else None, "tokens_unknown_trials": len(trials) - len(toks),
            "cost_total": sum(r["cost_est"] or 0 for r in all_trials), "cost_unknown_trials": len(trials) - len(costs),
            "duration_ms_mean": ev.mean(durs) if durs else None, "duration_unknown_trials": len(trials) - len(durs),
            "activation": {"trials_with_known_trace": sum(x is not None for x in act_known),
                           "trials_activated": sum(bool(x) for x in act_known),
                           "unknown_trace_trials": sum(x is None for x in act_known)} if a["kind"] != "none" else None,
        }
    return out


def routing(run):
    out = {}
    k = run.k
    for aid in run.arm:
        m = {"trials_with_expectations": 0, "unknown_trace": 0, "expected_trigger_cases": 0, "intended_hit": 0, "no_load_on_expected": 0,
             "wrong_skill_on_expected": 0, "forbidden_sibling_load": 0, "forbidden_denominator": 0, "silence_cases": 0, "correct_silence": 0,
             "capture_by_broad_skill": 0, "handoffs": {}, "multi_step_cases": 0, "multi_step_end_to_end_success": 0}
        for t in run.spec["tasks"]:
            exp = run.tasks[t["id"]].get("routing", {}).get(aid)
            if exp is None:
                continue
            for r in range(1, k + 1):
                tr = run.trial.get((t["id"], aid, r))
                if tr is None or tr["status"] not in ("completed",) + tuple(VALID_FAIL):
                    continue
                m["trials_with_expectations"] += 1
                if tr["invocations"] is None:
                    m["unknown_trace"] += 1
                    continue
                seq = [i["skill"] for i in sorted(tr["invocations"], key=lambda i: i.get("order", 0))]
                loaded = set(seq)
                want = set(exp.get("expected_skills", []))
                forb = set(exp.get("forbidden_skills", []))
                if exp.get("expect_silence"):
                    m["silence_cases"] += 1
                    m["correct_silence"] += not loaded
                elif want:
                    m["expected_trigger_cases"] += 1
                    if loaded & want:
                        m["intended_hit"] += 1
                    elif not loaded:
                        m["no_load_on_expected"] += 1
                    else:
                        m["wrong_skill_on_expected"] += 1
                if forb:
                    m["forbidden_denominator"] += 1
                    hit = bool(loaded & forb)
                    m["forbidden_sibling_load"] += hit
                    if hit and t["category"] in ("sibling_near_miss", "zero_trigger"):
                        m["capture_by_broad_skill"] += 1
                ok_all = True
                for a, b in exp.get("handoffs", []):
                    key = f"{a}->{b}"
                    d = m["handoffs"].setdefault(key, {"success": 0, "denominator": 0})
                    d["denominator"] += 1
                    good = a in seq and b in seq and seq.index(a) < len(seq) - 1 - seq[::-1].index(b)
                    d["success"] += good
                    ok_all &= good
                if exp.get("handoffs"):
                    m["multi_step_cases"] += 1
                    m["multi_step_end_to_end_success"] += bool(ok_all and run.outcome(t["id"], aid, r)[0] == "pass")
        out[aid] = m
    return out if any(v["trials_with_expectations"] for v in out.values()) else None


def pareto(arms):
    dims = {"pass_at_1": 1, "tokens_mean": -1, "duration_ms_mean": -1}
    names = list(arms)

    def vec(a):
        v = [arms[a][d] for d in dims]
        return None if any(x is None for x in v) else [x * s for x, s in zip(v, dims.values())]

    vecs = {a: vec(a) for a in names}
    front, dominated = [], {}
    for a in names:
        if vecs[a] is None:
            continue
        dom = [b for b in names if b != a and vecs[b] is not None and all(x >= y for x, y in zip(vecs[b], vecs[a])) and any(x > y for x, y in zip(vecs[b], vecs[a]))]
        if dom:
            dominated[a] = dom
        else:
            front.append(a)
    return {"dimensions": list(dims), "frontier": front, "dominated_by": dominated,
            "excluded_for_unknown_values": [a for a in names if vecs[a] is None]}


def review_flags(run):
    flags = []
    k = run.k
    crit = {}
    for g in run.rec["grades"]:
        if g["category"] == "outcome" and g["repeat"] <= k:
            crit.setdefault((g["task_id"], g["criterion_id"]), []).append(g["result"])
    for (tid, cid), res in sorted(crit.items()):
        usable = [x for x in res if x != "ungradable"]
        if len(usable) >= 4 and all(x == "pass" for x in usable):
            flags.append({"kind": "always_pass", "task_id": tid, "criterion_id": cid, "evidence": f"passed {len(usable)} of {len(usable)} graded trials across arms"})
    for t in run.spec["tasks"]:
        if t["kind"] != "outcome":
            continue
        allo = []
        for aid in run.arm:
            o = [run.outcome(t["id"], aid, r)[0] for r in range(1, k + 1)]
            allo += o
            u = [x == "pass" for x in o if x in ("pass", "fail")]
            if len(u) >= 2 and 0 < sum(u) < len(u):
                flags.append({"kind": "high_variance", "task_id": t["id"], "arm_id": aid, "evidence": f"{sum(u)} of {len(u)} repeats passed"})
        u = [x for x in allo if x in ("pass", "fail")]
        if u and "pass" not in u:
            flags.append({"kind": "zero_pass", "task_id": t["id"], "evidence": f"no arm passed in {len(u)} usable trials"})
    return flags


def spent(run):
    total = sum(r["cost_est"] or 0 for r in run.rec["trials"])
    retry = 0.0
    for _, a in ev.read_jsonl(run.rec["dir"] / "attempts.jsonl", required=False):
        retry += a.get("cost_est") or 0
    return total + retry, retry


def nig_posterior(diffs, prior):
    n = len(diffs)
    if n == 0:
        return None
    dbar = ev.mean(diffs)
    ss = sum((d - dbar) ** 2 for d in diffs)
    k0, m0, a0, b0 = prior["kappa0"], prior["mu0"], prior["alpha0"], prior["beta0"]
    kn = k0 + n
    mn = (k0 * m0 + n * dbar) / kn
    an = a0 + n / 2
    bn = b0 + 0.5 * ss + k0 * n * (dbar - m0) ** 2 / (2 * kn)
    scale = math.sqrt(bn / (an * kn))
    hw = ev.t_ppf(0.975, 2 * an) * scale
    return {"rounds_tasks": n, "posterior_mean": mn, "halfwidth_95": hw, "ci_low": mn - hw, "ci_high": mn + hw, "alpha_n": an, "beta_n": bn, "kappa_n": kn}


def complete_rounds(run, c):
    """Matched rounds with a recorded result for every task: both arms' trials, and for a pairwise task the judgment."""
    pairs = {(p["task_id"], p["repeat"]) for p in run.rec["pairs"] if p["contrast_id"] == c["id"]}
    n = 0
    for r in range(1, run.spec["trials"]["sequential"]["max_rounds"] + 1):
        ok = all((t["id"], r) in pairs if t["kind"] == "pairwise"
                 else bool(run.trial.get((t["id"], c["candidate"], r)) and run.trial.get((t["id"], c["baseline"], r)))
                 for t in run.spec["tasks"])
        if not ok:
            break
        n = r
    return n


def primary_contrast(run):
    return next(c for c in run.spec["contrasts"] if c["role"] == "primary")


def build_verdict(run):
    spec, k = run.spec, run.k
    alpha = spec["decision_rule"]["alpha"]
    infl_flag = spec["decision_rule"].get("inflation_flag", 0.2)
    arms = arm_metrics(run)
    contrasts, pvals = [], {}
    for c in spec["contrasts"]:
        tab = contrast_table(run, c, k)
        diffs = [r["diff"] for r in tab["rows"]]
        est = ev.paired_estimate(diffs, [r["fixture"] for r in tab["rows"]], alpha)
        cm = [r["cand_mean"] for r in tab["rows"] if r["cand_mean"] is not None]
        bm = [r["base_mean"] for r in tab["rows"] if r["base_mean"] is not None]
        lift_base = ev.mean(bm) if bm else None
        lift_cand = ev.mean(cm) if cm else None
        norm = ev.normalized_change(lift_base, lift_cand) if lift_base is not None and lift_cand is not None and len(cm) == len(tab["rows"]) else None
        wins = sum(1 for r in tab["rows"] if r["diff"] > 0)
        losses = sum(1 for r in tab["rows"] if r["diff"] < 0)
        pw = [p for p in run.rec["pairs"] if p["contrast_id"] == c["id"] and p["repeat"] <= k]
        pw_info = None
        if pw:
            counts = {"win_candidate": 0, "win_baseline": 0, "tie": 0, "abstain": 0}
            for p in pw:
                counts[p["result"]] += 1
            den = counts["win_candidate"] + counts["win_baseline"] + counts["tie"]
            verd = [o["verdict"] for p in pw for o in (p["order1"], p["order2"]) if o["verdict"] != "abstain"]
            pw_info = {**counts, "net_win_rate": (counts["win_candidate"] - counts["win_baseline"]) / den if den else None,
                       "swapped_order_agreement": (lambda d: sum(p.get("reason") in ("agree", "explicit_tie") for p in d) / len(d) if d else None)([p for p in pw if p.get("reason") != "abstention"]),
                       "position_reversals": sum(p.get("reason") == "position_reversal" for p in pw),
                       "first_position_preference": verd.count("first") / len(verd) if verd else None}
        ca, ba = arms[c["candidate"]], arms[c["baseline"]]
        infl = None
        if ca["tokens_mean"] and ba["tokens_mean"]:
            infl = ca["tokens_mean"] / ba["tokens_mean"] - 1
        flat = est["ci_low"] is None or est["estimate"] <= 0 or (est["ci_low"] <= 0 <= est["ci_high"])
        act_rows = [r for r in tab["rows"] if r["activated_diff"] is not None]
        item = {
            "id": c["id"], "candidate": c["candidate"], "baseline": c["baseline"], "role": c["role"], "kind": c["kind"],
            "estimate_pp": None if est["estimate"] is None else 100 * est["estimate"],
            "se_pp": None if est["se"] is None else 100 * est["se"],
            "confidence_level": 1 - alpha,
            "ci_pp": None if est["ci_low"] is None else [100 * est["ci_low"], 100 * est["ci_high"]],
            "df": est["df"], "p_raw": est["p"], "p_adjusted": est["p"], "method": est["method"], "independent_units": est["independent_units"],
            "n_tasks_included": est["n_tasks"], "flags": est["flags"],
            "arm_task_mean_correlation": pearson([r["cand_mean"] for r in tab["rows"] if r["cand_mean"] is not None], [r["base_mean"] for r in tab["rows"] if r["base_mean"] is not None]),
            "normalized_change": norm, "matched_task_wins": wins, "matched_task_losses": losses, "matched_task_ties": len(tab["rows"]) - wins - losses,
            "pairwise": pw_info, "token_inflation": infl,
            "flat_or_negative_with_inflation": bool(c["kind"] == "skill_vs_none" and flat and infl is not None and infl > infl_flag),
            "activation_breakout": {"tasks": len(act_rows), "estimate_pp": 100 * ev.mean([r["activated_diff"] for r in act_rows]) if act_rows else None,
                                    "note": "descriptive; the primary estimate keeps every eligible task"} if c["kind"] == "skill_vs_none" else None,
            "decision_raw": decide(est, None, alpha), "decision": None,
            "coverage": {"expected_pairs": tab["expected_pairs"], "included_pairs": sum(r["pairs"] for r in tab["rows"]),
                         "missing_pairs": tab["missing"], "exclusions_by_arm": tab["exclusions"]},
            "per_task": tab["rows"],
        }
        contrasts.append(item)
        if est["p"] is not None:
            pvals[c["id"]] = est["p"]
    mult = spec["multiplicity"]
    if mult == "holm_all":
        group = pvals
    elif mult == "primary_plus_holm":
        group = {k_: v for k_, v in pvals.items() if next(c for c in spec["contrasts"] if c["id"] == k_)["role"] == "secondary"}
    else:
        group = {}
    adj = ev.holm_adjust(group) if group else {}
    for it in contrasts:
        if it["id"] in adj:
            it["p_adjusted"] = adj[it["id"]]
        est_stub = {"ci_low": None if it["ci_pp"] is None else 1, "estimate": it["estimate_pp"] or 0}
        it["decision"] = it["decision_raw"] if mult == "none" or it["id"] not in adj else decide(est_stub, it["p_adjusted"], alpha)
    rt = routing(run)
    covered = sum(len(it["coverage"]["missing_pairs"]) for it in contrasts)
    verdict = {
        "schema_version": "1", "run_id": run.rec["manifest"]["run_id"], "locked": True,
        "mode": spec["mode"], "k": k, "alpha": alpha, "multiplicity": mult,
        "run_status": run.rec["manifest"]["status"],
        "input_digests": input_digests(run),
        "contrasts": contrasts, "arms": arms, "routing": rt,
        "pareto": pareto(arms),
        "coverage": {"missing_pair_count": covered, "tasks": len(spec["tasks"]),
                     "evidence_labels": sorted({t.get("evidence_label", "unlabeled") for t in spec["tasks"]})},
        "review_flags": review_flags(run),
        "notes": ["An interval containing zero is 'statistically indistinguishable', not equivalence."],
    }
    if spec["trials"]["policy"] == "sequential":
        c = primary_contrast(run)
        rounds = complete_rounds(run, c)
        tab = contrast_table(run, c, max(rounds, 1))
        verdict["adaptive_evidence"] = {
            "reported_separately_from_scorecard": True, "scorecard_k": k, "rounds_completed": rounds,
            "posterior": nig_posterior([r["diff"] for r in tab["rows"]], spec["trials"]["sequential"]["prior"]),
            "stopping_log": [r for _, r in ev.read_jsonl(run.rec["dir"] / "stopping-log.jsonl", required=False)],
        }
    spent_total, retry = spent(run)
    verdict["budget"] = {"spent": spent_total, "retry_spent": retry, "cap": spec["budgets"]["max_cost"], "currency": spec["budgets"]["currency"]}
    body = dict(verdict)
    verdict["verdict_digest"] = ev.sha256_bytes(ev.canonical(body).encode())
    return verdict


def input_digests(run):
    rd, exp = run.rec["dir"], run.exp
    d = {"spec": ev.file_digest(exp / ev.SPEC_NAME), "manifest": ev.file_digest(rd / "manifest.json"),
         "tasks": ev.tree_digest(exp / "tasks"), "grader": ev.grader_digest(run.tasks),
         "trials": ev.file_digest(rd / "trials.jsonl")}
    for name in ("grades", "pairwise-blind"):
        p = rd / f"{name}.jsonl"
        d[name] = ev.file_digest(p) if p.is_file() else ev.sha256_bytes(b"")
    return d


def coverage_report(run):
    spec = run.spec
    k = ev.allowed_rounds(spec, run.rec["dir"])
    expected = len(spec["tasks"]) * len(spec["arms"]) * k
    have = [r for r in run.rec["trials"] if r["repeat"] <= k]
    by = {}
    for r in have:
        if r["status"] in ("infra_error", "missing_output", "grading_interrupted"):
            by[r["status"]] = by.get(r["status"], 0) + 1
    missing = []
    for t in spec["tasks"]:
        for a in run.arm:
            for r in range(1, k + 1):
                if (t["id"], a, r) not in run.trial:
                    missing.append({"task_id": t["id"], "arm_id": a, "repeat": r})
    s, retry = spent(run)
    return {"schema_version": "1", "run_id": run.rec["manifest"]["run_id"], "run_status": run.rec["manifest"]["status"],
            "expected_trials": expected, "recorded_trials": len(have), "missing_trials": len(missing),
            "excluded_by_reason": by, "missing": missing, "spent": s, "retry_spent": retry, "cap": spec["budgets"]["max_cost"],
            "note": "A partial run produces this coverage report only. It cannot become a completed benchmark."}


def cmd_verdict(exp, run_id):
    run = Run(exp, run_id)
    rd = run.rec["dir"]
    if run.rec["manifest"]["status"] != "complete":
        ev.write_json(rd / "coverage-report.json", coverage_report(run))
        print(f"run status is {run.rec['manifest']['status']!r}: wrote {rd / 'coverage-report.json'}; no verdict")
        return 3
    if (rd / "verdict.json").exists():
        print(f"{rd / 'verdict.json'} is locked and already exists; use verify, or start a new run id", file=sys.stderr)
        return 1
    v = build_verdict(run)
    ev.check_record("verdict", v, "verdict")
    ev.write_json(rd / "verdict.json", v)
    print(f"locked {rd / 'verdict.json'} ({v['verdict_digest']})")
    for c in v["contrasts"]:
        print(f"  {c['id']}: {c['estimate_pp'] if c['estimate_pp'] is None else round(c['estimate_pp'], 1)} pp, {c['decision']}")
    return 0


def cmd_verify(exp, run_id):
    run = Run(exp, run_id)
    p = run.rec["dir"] / "verdict.json"
    saved = ev.read_json(p)
    ev.check_record("verdict", saved, str(p))
    fresh = build_verdict(run)
    body = {k: v for k, v in saved.items() if k != "verdict_digest"}
    if ev.sha256_bytes(ev.canonical(body).encode()) != saved["verdict_digest"]:
        print(f"{p}: verdict_digest does not match its contents; the file was edited", file=sys.stderr)
        return 1
    if ev.canonical(fresh) != ev.canonical(saved):
        keys = [k for k in fresh if ev.canonical(fresh[k]) != ev.canonical(saved.get(k))]
        print(f"{p}: recomputation differs in {keys}; an input changed after locking", file=sys.stderr)
        return 1
    print("verdict reproduces from the normalized records")
    return 0


def cmd_sequential(exp, run_id):
    run = Run(exp, run_id)
    pol = run.spec["trials"]
    if pol["policy"] != "sequential":
        print("spec policy is fixed; nothing to evaluate", file=sys.stderr)
        return 2
    seq = pol["sequential"]
    c = primary_contrast(run)
    rounds = complete_rounds(run, c)
    if rounds < 2:
        print("fewer than two complete matched rounds; run both initial rounds first", file=sys.stderr)
        return 2
    tab = contrast_table(run, c, rounds)
    post = nig_posterior([r["diff"] for r in tab["rows"]], seq["prior"])
    if post is None:
        print("no usable matched pairs in the completed rounds (every trial failed grading or was excluded); nothing to evaluate", file=sys.stderr)
        return 2
    s, _ = spent(run)
    if post["halfwidth_95"] <= seq["precision_halfwidth"]:
        decision = "stop: precision reached"
    elif rounds >= seq["max_rounds"]:
        decision = "stop: round ceiling reached"
    elif s >= seq["spend_cap"]:
        decision = "stop: spending cap reached"
    else:
        decision = "continue: add one full matched round"
    entry = {"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "round": rounds, "decision": decision,
             "halfwidth_95": post["halfwidth_95"], "threshold": seq["precision_halfwidth"], "spent": s, "spend_cap": seq["spend_cap"]}
    log = run.rec["dir"] / "stopping-log.jsonl"
    rows = [r for _, r in ev.read_jsonl(log, required=False)] + [entry]
    ev.write_jsonl(log, rows)
    print(f"round {rounds}: {decision} (half-width {post['halfwidth_95'] * 100:.1f} pp, threshold {seq['precision_halfwidth'] * 100:.1f} pp)")
    return 0 if decision.startswith("continue") else 10


def main(argv):
    if len(argv) != 4 or argv[1] not in ("verdict", "verify", "sequential"):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        return {"verdict": cmd_verdict, "verify": cmd_verify, "sequential": cmd_sequential}[argv[1]](argv[2], argv[3])
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
