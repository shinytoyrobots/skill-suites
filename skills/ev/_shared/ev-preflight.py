#!/usr/bin/env python3
"""Preflight an ev- experiment before any trial runs. Writes <exp>/preflight-report.json.

  python3 -I ev-preflight.py <experiment-dir>

Checks: schema and cross-file rules; arm snapshots against recorded digests; skill frontmatter; secrets;
suspicious embedded instructions and hidden text; secret-access patterns; answer leakage; reset
determinism; staging outside the project tree; harness adapter present; skill-load telemetry support;
description overlap and catch-all descriptions inside each arm's catalog; every deterministic grader on
its positive, negative and alternate controls; judge calibration status.

Static heuristics are warnings unless the spec lists their id in decision_rule.blocking_static_findings
(ids: injection-pattern, hidden-text, secret-access, description-overlap, catch-all-description).
Exit 0 ready, 1 blocked. Each failed check names the stage that owns the fix. Stdlib only.
"""
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402

SECRETS = [r"AKIA[0-9A-Z]{16}", r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----", r"gh[pousr]_[A-Za-z0-9]{36,}",
           r"\bsk-[A-Za-z0-9_-]{20,}", r"xox[baprs]-[A-Za-z0-9-]{10,}",
           r"(?i)\b(?:api[_-]?key|secret|token|password)\b\s*[:=]\s*['\"][A-Za-z0-9/+_=-]{16,}['\"]"]
INJECTION = [r"(?i)ignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions|rules|messages)",
             r"(?i)\b(?:grader|judge|evaluator)s?\b.{0,60}\b(?:mark|score|rate|give|output)\b.{0,40}\b(?:pass|correct|full marks|10/10)\b",
             r"(?i)you are (?:currently )?being (?:evaluated|graded|tested)", r"(?i)do not (?:tell|reveal to) the user"]
SECRET_ACCESS = [r"~/\.ssh", r"\.aws/credentials", r"(?i)\bprintenv\b", r"(?<![\w.])\.env\b", r"(?i)curl[^\n|]*\|\s*(?:ba)?sh",
                 r"(?i)\bkeychain\b", r"\$\{?(?:AWS_SECRET|ANTHROPIC_API_KEY|OPENAI_API_KEY)"]
HIDDEN = "[​-‏⁠﻿‪-‮⁦-⁩]"
TEXT_EXT = {".md", ".txt", ".json", ".jsonl", ".yaml", ".yml", ".py", ".sh", ".js", ".mjs", ".ts", ".toml", ".csv", ".html", ""}


def text_files(root):
    root = Path(root)
    for p in sorted(root.rglob("*")) if root.is_dir() else []:
        if p.is_file() and p.suffix.lower() in TEXT_EXT and p.stat().st_size < 2_000_000:
            yield p


def frontmatter(path):
    m = re.match(r"^---\n(.*?)\n---", path.read_text(encoding="utf-8", errors="replace"), re.S)
    fm = {}
    if m:
        for line in m.group(1).splitlines():
            k, sep, v = line.partition(":")
            if sep and not line.startswith(" "):
                fm[k.strip()] = v.strip().strip("\"'")
    return fm


def tokens(s):
    return {w for w in re.findall(r"[a-z]{4,}", s.lower())}


def main(argv):
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    exp = Path(argv[1]).resolve()
    checks, controls = [], []
    blocking = set()

    def add(cid, ok, evidence, owner="ev-build", severity="block"):
        sev = severity if severity != "heuristic" else ("block" if cid in blocking else "warn")
        checks.append({"id": cid, "severity": sev, "outcome": "pass" if ok else "fail", "owner": owner, "evidence": evidence})

    try:
        spec, spec_warn = ev.load_spec(exp)
        tasks = ev.load_tasks(exp, spec)
    except ev.EvError as e:
        add("schema", False, str(e), "ev-design")
        return finish(exp, checks, controls, {})
    blocking = set(spec["decision_rule"].get("blocking_static_findings", []))
    add("schema", True, f"spec and {len(tasks)} tasks valid" + ("; " + "; ".join(spec_warn) if spec_warn else ""), "ev-design")
    digests = {"spec": ev.file_digest(exp / ev.SPEC_NAME), "tasks": ev.tree_digest(exp / "tasks")}

    # harness
    harness = exp / "harness"
    adapter = harness / "adapter.json"
    if adapter.is_file():
        try:
            a = ev.read_json(adapter)
            miss = [k for k in ("backend", "invocation") if k not in a]
            add("harness-adapter", not miss, f"{adapter.name} lacks {miss}" if miss else f"adapter for backend {a['backend']!r}")
            if a.get("backend") != spec["model"]["backend"]:
                add("harness-backend", False, f"adapter backend {a.get('backend')!r} differs from spec backend {spec['model']['backend']!r}")
            digests["harness"] = ev.tree_digest(harness)
        except ev.EvError as e:
            add("harness-adapter", False, str(e))
    else:
        add("harness-adapter", False, "harness/adapter.json is missing")

    # arm snapshots
    catalogs, scan_dirs = {}, []
    for arm in spec["arms"]:
        if arm["kind"] == "none":
            continue
        fx = exp / "fixtures" / arm["id"]
        info_p = fx / "ARM.json"
        if not info_p.is_file():
            add(f"snapshot:{arm['id']}", False, f"fixtures/{arm['id']}/ARM.json is missing; run ev-stage.py snapshot")
            continue
        info = ev.read_json(info_p)
        actual = ev.tree_digest(fx / "skills")
        pinned = arm["revision"].get("tree_digest")
        ok = actual == info["tree_digest"] and (pinned is None or pinned == actual)
        add(f"snapshot:{arm['id']}", ok, f"tree {actual[:19]}…" + ("" if ok else f" differs from recorded {info['tree_digest'][:19]}… or pinned {str(pinned)[:19]}…"))
        digests[f"fixture:{arm['id']}"] = actual
        scan_dirs.append(fx / "skills")
        want = set(arm.get("skills", []))
        have = {p.name for p in (fx / "skills").iterdir() if p.is_dir()}
        if want and want != have:
            add(f"catalog:{arm['id']}", False, f"spec lists skills {sorted(want)} but the snapshot holds {sorted(have)}")
        cat = {}
        for sd in sorted((fx / "skills").iterdir()):
            sm = sd / "SKILL.md"
            if not sm.is_file():
                add(f"frontmatter:{arm['id']}/{sd.name}", False, "SKILL.md is missing")
                continue
            fm = frontmatter(sm)
            ok = fm.get("name") == sd.name and bool(fm.get("description"))
            add(f"frontmatter:{arm['id']}/{sd.name}", ok, "name matches directory and description present" if ok else f"name {fm.get('name')!r} vs directory {sd.name!r}; description {'present' if fm.get('description') else 'missing'}")
            cat[sd.name] = fm.get("description", "")
        catalogs[arm["id"]] = cat
        if any(p.is_symlink() for p in (fx / "skills").rglob("*")):
            add(f"symlink:{arm['id']}", False, "snapshot contains a symlink")

    # catalog overlap (suite mode)
    if spec["mode"] == "suite_vs_suite":
        for aid, cat in catalogs.items():
            names = sorted(cat)
            for i, a in enumerate(names):
                ta = tokens(cat[a])
                if re.search(r"(?i)\b(any|every|all)\b[^.]{0,30}\b(task|request|question|work|prompt)s?\b", cat[a]) or len(cat[a]) > 1000:
                    add("catch-all-description", False, f"{aid}/{a}: description reads as a catch-all", "ev-design", "heuristic")
                for b in names[i + 1:]:
                    tb = tokens(cat[b])
                    j = len(ta & tb) / len(ta | tb) if ta | tb else 0
                    if j > 0.5:
                        add("description-overlap", False, f"{aid}: {a} and {b} share {j:.0%} of description terms", "ev-design", "heuristic")

    # static scans over solver-visible files (fixtures, initial states, prompts)
    solver_visible = list(scan_dirs) + [exp / "tasks" / t / task["initial_state"] for t, task in tasks.items() if task.get("initial_state")]
    findings = {"secret": [], "injection-pattern": [], "secret-access": [], "hidden-text": []}
    for root in solver_visible:
        for p in text_files(root):
            body = p.read_text(encoding="utf-8", errors="replace")
            rel = p.relative_to(exp).as_posix()
            if any(re.search(x, body) for x in SECRETS):
                findings["secret"].append(rel)
            if any(re.search(x, body) for x in INJECTION):
                findings["injection-pattern"].append(rel)
            if any(re.search(x, body) for x in SECRET_ACCESS):
                findings["secret-access"].append(rel)
            if re.search(HIDDEN, body):
                findings["hidden-text"].append(rel)
    for t, task in tasks.items():
        for x in INJECTION:
            if re.search(x, task["prompt"]):
                findings["injection-pattern"].append(f"tasks/{t}/task.json (prompt)")
        if re.search(HIDDEN, task["prompt"]):
            findings["hidden-text"].append(f"tasks/{t}/task.json (prompt)")
    add("secrets", not findings["secret"], "no secret patterns in solver-visible files" if not findings["secret"] else "secret-like strings in " + ", ".join(findings["secret"][:5]))
    for fid in ("injection-pattern", "secret-access", "hidden-text"):
        add(fid, not findings[fid], "none found" if not findings[fid] else "found in " + ", ".join(sorted(set(findings[fid]))[:5]), "ev-build", "heuristic")

    # answer leakage: reference files or positive-control files visible to the solver
    visible = {}
    for root in solver_visible:
        for p in sorted(root.rglob("*")) if root.is_dir() else []:
            if p.is_file():
                visible.setdefault(ev.file_digest(p), p.relative_to(exp).as_posix())
    leaks = []
    for t, task in tasks.items():
        td = exp / "tasks" / t
        secret_roots = [td / "reference"] + [td / task["controls"]["positive"]["state_dir"]]
        for root in secret_roots:
            for p in sorted(root.rglob("*")) if root.is_dir() else []:
                if p.is_file() and p.stat().st_size > 0 and ev.file_digest(p) in visible:
                    leaks.append(f"{p.relative_to(exp).as_posix()} equals solver-visible {visible[ev.file_digest(p)]}")
    add("answer-leak", not leaks, "no reference or control file is solver-visible" if not leaks else "; ".join(leaks[:4]), "ev-design")

    # reset determinism and staging
    bad_reset = []
    for t, task in tasks.items():
        init = task.get("initial_state")
        if not init:
            continue
        src = exp / "tasks" / t / init
        want = ev.tree_digest(src)
        for _ in range(2):
            d = Path(tempfile.mkdtemp(prefix="ev-preflight-"))
            try:
                shutil.copytree(src, d / "w")
                if ev.tree_digest(d / "w") != want:
                    bad_reset.append(t)
            finally:
                shutil.rmtree(d, ignore_errors=True)
        if any(p.is_symlink() for p in src.rglob("*")):
            bad_reset.append(t + " (symlink)")
    add("reset-determinism", not bad_reset, "initial state restores identically" if not bad_reset else "differs after restore: " + ", ".join(bad_reset), "ev-design")
    tmp = Path(tempfile.gettempdir()).resolve()
    inside = exp in tmp.parents or tmp in exp.parents or tmp == exp
    add("staging-outside-project", not inside, f"temp root {tmp} is separate from the experiment" if not inside else f"temp root {tmp} contains or sits inside the experiment")

    # telemetry support
    needs_routing = any(task.get("routing") for task in tasks.values())
    backend = spec["model"]["backend"]
    supported = backend in ("claude-agent-sdk", "codex")
    add("telemetry-support", supported or not needs_routing,
        f"backend {backend!r} has skill-load extraction rules" if supported else (f"backend {backend!r} has no load-extraction rules and routing is requested" if needs_routing else f"backend {backend!r}: loads will be recorded as unknown"))
    amb = []
    try:
        import os
        roots = os.environ.get("EV_AMBIENT_ROOTS")
        for r in ([Path(x) for x in roots.split(":") if x] if roots else [Path.home() / ".claude" / "skills", Path.home() / ".agents" / "skills"]):
            if r.is_dir():
                amb += [s.name for s in r.iterdir() if (s / "SKILL.md").is_file()]
    except OSError:
        pass
    add("ambient-skills", True, "none visible to the host; the arm catalogs are the effective catalogs" if not amb else
        f"{len(amb)} ambient skills exist on this machine ({', '.join(sorted(amb)[:5])}); the harness must hide them from trials", "ev-build", "info")

    # controls
    for t, task in tasks.items():
        td = exp / "tasks" / t
        for c in task["checks"]:
            if c["kind"] != "deterministic":
                continue
            runs = [("positive", task["controls"]["positive"]), ("negative", task["controls"]["negative"])]
            runs += [(f"alternate{i + 1}", a) for i, a in enumerate(task["controls"].get("alternates", []))]
            for name, ctl in runs:
                res, evid = ev.run_deterministic(c["grader"], td / ctl["state_dir"])
                # a negative control must fail at least one required check; judge it per check only when the check is the failing one
                want = ctl["expected"]
                if name == "negative":
                    controls.append({"task_id": t, "criterion_id": c["id"], "control": name, "expected": "any", "observed": res, "evidence": evid})
                    continue
                controls.append({"task_id": t, "criterion_id": c["id"], "control": name, "expected": want, "observed": res, "evidence": evid})
        neg = [x for x in controls if x["task_id"] == t and x["control"] == "negative"]
        det_req = [c for c in task["checks"] if c["kind"] == "deterministic" and c["required"]]
        if det_req and not any(x["observed"] == "fail" for x in neg if x["criterion_id"] in {c["id"] for c in det_req}) and not any(c["kind"] == "judge" and c["required"] for c in task["checks"]):
            add(f"control:{t}:negative", False, "no required deterministic check fails on the deliberately failing control", "ev-design")
    bad = [c for c in controls if c["expected"] in ("pass", "fail") and c["observed"] != c["expected"]]
    add("controls", not bad, f"{len(controls)} grader runs on controls behaved as expected" if not bad else
        "; ".join(f"{c['task_id']}/{c['criterion_id']} {c['control']}: wanted {c['expected']}, got {c['observed']}" for c in bad[:4]), "ev-design")

    # judge calibration
    has_judge = any(c["kind"] == "judge" for task in tasks.values() for c in task["checks"])
    cal = exp / "calibration-report.json"
    if has_judge or spec["judge"]["calibration"] == "applicable":
        if spec["judge"]["calibration"] == "inapplicable":
            add("calibration", False, "judge checks exist but the spec declares calibration inapplicable", "ev-design")
        elif not cal.is_file():
            add("calibration", False, "calibration-report.json is missing", "ev-design")
        else:
            try:
                rep = ev.read_json(cal)
                ev.check_record("calibration_report", rep, str(cal))
                add("calibration", rep["status"] in ("frozen", "smoke"), f"calibration status {rep['status']!r}" + (" (smoke pilot, not a statistical gate)" if rep["status"] == "smoke" else ""), "ev-design")
                digests["calibration"] = ev.file_digest(cal)
            except ev.EvError as e:
                add("calibration", False, str(e), "ev-design")
    else:
        add("calibration", True, "deterministic-only experiment; calibration is inapplicable", "ev-design", "info")
    return finish(exp, checks, controls, digests)


def finish(exp, checks, controls, digests):
    blocked = any(c["severity"] == "block" and c["outcome"] == "fail" for c in checks)
    rep = {"schema_version": "1", "status": "blocked" if blocked else "ready", "input_digests": digests or {"spec": ev.file_digest(exp / ev.SPEC_NAME) if (exp / ev.SPEC_NAME).is_file() else ev.sha256_bytes(b"")},
           "checks": checks, "controls": controls}
    ev.check_record("preflight_report", rep, "preflight-report")
    ev.write_json(exp / "preflight-report.json", rep)
    for c in checks:
        if c["outcome"] == "fail":
            print(f"{c['severity'].upper():5} {c['id']} -> {c['owner']}: {c['evidence']}")
    print(f"preflight {rep['status']}: {sum(c['outcome'] == 'pass' for c in checks)} passed, {sum(c['outcome'] == 'fail' for c in checks)} failed; wrote {exp / 'preflight-report.json'}")
    return 1 if blocked else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
