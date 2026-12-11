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
HIDDEN = "[\u200b-\u200f\u2060\ufeff\u202a-\u202e\u2066-\u2069]"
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
        lines = m.group(1).splitlines()
        i = 0
        while i < len(lines):
            line = lines[i]
            k, sep, v = line.partition(":")
            i += 1
            if not sep or line.startswith(" "):
                continue
            v = v.strip()
            if re.fullmatch(r"[>|][+-]?", v):  # folded or literal block scalar: the indented lines that follow
                block = []
                while i < len(lines) and (lines[i].startswith(" ") or not lines[i].strip()):
                    block.append(lines[i].strip())
                    i += 1
                v = " ".join(x for x in block if x)
            fm[k.strip()] = v.strip("\"'")
    return fm


def tokens(s):
    return {w for w in re.findall(r"[a-z]{4,}", s.lower())}


def main(argv):
    if len(argv) == 2 and argv[1] in ("-h", "--help"):
        print(__doc__)
        return 0
    if len(argv) != 2 or argv[1].startswith("-"):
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
        try:
            info = ev.read_json(info_p)
            if "tree_digest" not in info:
                raise ev.EvError(f"{info_p}: tree_digest missing")
            actual = ev.tree_digest(fx / "skills")
        except ev.EvError as e:
            add(f"snapshot:{arm['id']}", False, str(e))
            continue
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
        init_dir = td / task["initial_state"] if task.get("initial_state") else None
        for root in secret_roots:
            for p in sorted(root.rglob("*")) if root.is_dir() else []:
                if init_dir is not None and root == secret_roots[1]:
                    same = init_dir / p.relative_to(root)  # an input file the solver leaves unchanged is not an answer
                    if same.is_file() and ev.file_digest(same) == ev.file_digest(p):
                        continue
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
    caps = {}
    if adapter.is_file():
        try:
            caps = ev.read_json(adapter).get("capabilities", {}) or {}
            custom = bool(ev.read_json(adapter).get("load_extraction"))
        except ev.EvError:
            custom = False
    else:
        custom = False
    supported = (backend in ("claude-agent-sdk", "codex") or custom) and caps.get("skill_load_events", True) is not False
    add("telemetry-support", supported or not needs_routing,
        f"backend {backend!r} has skill-load extraction rules" if supported else (f"no usable skill-load extraction for backend {backend!r} and routing is requested" if needs_routing else f"backend {backend!r}: loads will be recorded as unknown"))
    amb = []
    for r in ev.ambient_roots(exp.parent.parent):
        if r.is_dir():
            amb += [x.name for x in r.iterdir() if (x / "SKILL.md").is_file()]
    add("ambient-skills", True, "none visible to the host; the arm catalogs are the effective catalogs" if not amb else
        f"{len(amb)} ambient skills exist on this machine ({', '.join(sorted(amb)[:5])}); the harness must hide them from trials", "ev-build", "info")

    # controls: every deterministic grader on the known-good, failing and alternate states
    for t, task in tasks.items():
        td = exp / "tasks" / t
        dets = [c for c in task["checks"] if c["kind"] == "deterministic"]
        states = [("positive", task["controls"]["positive"])] + [("negative", task["controls"]["negative"])]
        states += [(f"alternate{i + 1}", a) for i, a in enumerate(task["controls"].get("alternates", []))]
        for name, ctl in states:
            rows = []
            for c in dets:
                res, evid = ev.run_deterministic(c["grader"], td / ctl["state_dir"])
                rows.append((c, res, evid))
                controls.append({"task_id": t, "criterion_id": c["id"], "control": name,
                                 "expected": "pass" if ctl["expected"] == "pass" else "any", "observed": res, "evidence": evid})
            req = [(c, r, e) for c, r, e in rows if c["required"]]
            if any(r == "ungradable" for _, r, _ in rows):
                add(f"control:{t}:{name}", False, "; ".join(f"{c['id']}: {e}" for c, r, e in rows if r == "ungradable")[:300], "ev-design")
            elif ctl["expected"] == "pass":
                bad = [c["id"] for c, r, _ in req if r != "pass"]
                if bad:
                    add(f"control:{t}:{name}", False, f"required checks {bad} fail on a state expected to pass", "ev-design")
            elif req and not any(r == "fail" for _, r, _ in req) and not any(c["kind"] == "judge" and c["required"] for c in task["checks"]):
                add(f"control:{t}:{name}", False, "no required deterministic check fails on a state expected to fail", "ev-design")
    ctl_fail = [c for c in checks if c["id"].startswith("control:") and c["outcome"] == "fail"]
    add("controls", not ctl_fail, f"{len(controls)} grader runs on controls behaved as expected" if not ctl_fail else f"{len(ctl_fail)} control state(s) misbehaved; see the control:* checks", "ev-design")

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
                judged = {task.get("rubric_version") for task in tasks.values() if any(c["kind"] == "judge" for c in task["checks"])}
                pilot = all(t.get("evidence_label") == "pilot" for t in spec["tasks"])
                kappa = (rep.get("metrics") or {}).get("kappa")
                if judged - {rep["rubric_version"]}:
                    add("calibration", False, f"calibration is for rubric {rep['rubric_version']!r} but tasks use {sorted(str(x) for x in judged)}; recalibrate after a rubric change", "ev-design")
                elif rep["status"] == "frozen":
                    add("calibration", True, "calibration frozen for the tasks' rubric version", "ev-design")
                elif rep["status"] == "smoke":
                    weak = kappa is None or kappa <= 0 or not (rep.get("samples") or {}).get("validation")
                    add("calibration", False, "smoke calibration (under 30 labels) is not a statistical gate" + (f"; kappa is {kappa}" if weak else ""),
                        "ev-design", "block" if (weak or not pilot) else "warn")
                else:
                    add("calibration", False, f"calibration status {rep['status']!r}", "ev-design")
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
