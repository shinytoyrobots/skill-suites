"""Shared helpers for the ev- scripts: strict JSON IO, schema checks, digests,
statistics and the deterministic grader. Standard library only.

Run the scripts as `python3 -I script.py`; each one adds its own directory to
sys.path before importing this module.
"""
import hashlib
import json
import math
import os
import re
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKIP_DIRS = {".git", "__pycache__", ".DS_Store", "node_modules"}


class EvError(Exception):
    """A contract failure. The message names the file, record and field."""


# ---------- strict JSON ----------
def _no_dupes(pairs):
    seen = {}
    for k, v in pairs:
        if k in seen:
            raise ValueError(f"duplicate key {k!r}")
        seen[k] = v
    return seen


def loads(text, where):
    try:
        return json.loads(text, object_pairs_hook=_no_dupes)
    except ValueError as e:
        raise EvError(f"{where}: {e}")


def read_json(path):
    path = Path(path)
    if not path.is_file():
        raise EvError(f"{path}: file not found")
    return loads(path.read_text(encoding="utf-8"), str(path))


def read_jsonl(path, required=True):
    path = Path(path)
    if not path.is_file():
        if required:
            raise EvError(f"{path}: file not found")
        return []
    rows = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            rows.append((n, loads(line, f"{path}: line {n}")))
    return rows


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def write_atomic(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def write_json(path, obj):
    write_atomic(path, json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=False) + "\n")


def write_jsonl(path, rows):
    write_atomic(path, "".join(json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n" for r in rows))


# ---------- digests ----------
def sha256_bytes(b):
    return "sha256:" + hashlib.sha256(b).hexdigest()


def file_digest(path):
    return sha256_bytes(Path(path).read_bytes())


def tree_digest(root):
    """Digest of a directory: sorted relative paths and file digests."""
    root = Path(root)
    if not root.is_dir():
        raise EvError(f"{root}: directory not found")
    lines = []
    for dp, dns, fns in os.walk(root):
        dns[:] = sorted(d for d in dns if d not in SKIP_DIRS)
        for fn in sorted(fns):
            if fn in SKIP_DIRS:
                continue
            p = Path(dp) / fn
            rel = p.relative_to(root).as_posix()
            lines.append(f"{rel}\0{file_digest(p)}\n")
    return sha256_bytes("".join(sorted(lines)).encode())


# ---------- schema ----------
_SCHEMA = None


def schema():
    global _SCHEMA
    if _SCHEMA is None:
        for cand in (HERE / "ev-schema.json", HERE.parent / "assets" / "ev-schema.json"):
            if cand.is_file():
                _SCHEMA = read_json(cand)
                break
        else:
            raise EvError("ev-schema.json not found beside the scripts or in ../assets")
    return _SCHEMA


_TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


def _check(sch, val, path, defs, errs):
    if "$ref" in sch:
        ref = sch["$ref"]
        name = ref[len("#/$defs/"):] if ref.startswith("#/$defs/") else None
        if name not in defs:
            errs.append(f"{path}: unresolved reference {ref}")
            return
        return _check(defs[name], val, path, defs, errs)
    if "oneOf" in sch:
        hits = 0
        for sub in sch["oneOf"]:
            e = []
            _check(sub, val, path, defs, e)
            hits += not e
        if hits != 1:
            errs.append(f"{path}: value matches {hits} of {len(sch['oneOf'])} allowed forms")
        return
    t = sch.get("type")
    if t is not None:
        ts = t if isinstance(t, list) else [t]
        if not any(_TYPES[x](val) for x in ts):
            errs.append(f"{path}: expected {'|'.join(ts)}, got {type(val).__name__}")
            return
    if "const" in sch and val != sch["const"]:
        if path.endswith("schema_version"):
            errs.append(f"{path}: unsupported schema_version {val!r} (this suite reads {sch['const']!r})")
        else:
            errs.append(f"{path}: must be {sch['const']!r}")
    if "enum" in sch and val not in sch["enum"]:
        errs.append(f"{path}: {val!r} is not one of {sch['enum']}")
    if isinstance(val, str):
        if "pattern" in sch and not re.search(sch["pattern"], val):
            errs.append(f"{path}: {val!r} does not match {sch['pattern']}")
        if "minLength" in sch and len(val) < sch["minLength"]:
            errs.append(f"{path}: shorter than {sch['minLength']}")
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        if "minimum" in sch and val < sch["minimum"]:
            errs.append(f"{path}: {val} is below {sch['minimum']}")
        if "maximum" in sch and val > sch["maximum"]:
            errs.append(f"{path}: {val} is above {sch['maximum']}")
    if isinstance(val, dict):
        for r in sch.get("required", []):
            if r not in val:
                errs.append(f"{path}.{r}: required field missing" if path else f"{r}: required field missing")
        props = sch.get("properties", {})
        extra = sch.get("additionalProperties", True)
        for k, v in val.items():
            sub = f"{path}.{k}" if path else k
            if k in props:
                _check(props[k], v, sub, defs, errs)
            elif extra is False:
                errs.append(f"{sub}: unknown field")
            elif isinstance(extra, dict):
                _check(extra, v, sub, defs, errs)
    if isinstance(val, list):
        if "minItems" in sch and len(val) < sch["minItems"]:
            errs.append(f"{path}: needs at least {sch['minItems']} items")
        if "items" in sch:
            for i, v in enumerate(val):
                _check(sch["items"], v, f"{path}[{i}]", defs, errs)


def check_record(kind, obj, where):
    """Validate obj against $defs/<kind>; raise EvError naming where and the first field."""
    defs = schema()["$defs"]
    if kind not in defs:
        raise EvError(f"{where}: no schema named {kind!r}")
    errs = []
    _check(defs[kind], obj, "", defs, errs)
    if errs:
        raise EvError(f"{where}: " + "; ".join(errs[:6]) + (f" (+{len(errs) - 6} more)" if len(errs) > 6 else ""))
    return obj


def load_jsonl_records(path, kind, required=True):
    out = []
    for n, row in read_jsonl(path, required):
        check_record(kind, row, f"{path}: line {n}")
        out.append(row)
    return out


# ---------- statistics ----------
def _betacf(a, b, x):
    tiny, qab, qap, qam = 1e-300, a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 300):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > tiny else tiny)
        c = 1.0 + aa / c
        c = c if abs(c) > tiny else tiny
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > tiny else tiny)
        c = 1.0 + aa / c
        c = c if abs(c) > tiny else tiny
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-14:
            break
    return h


def _betai(a, b, x):
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    if x < (a + 1) / (a + b + 2):
        return bt * _betacf(a, b, x) / a
    return 1 - bt * _betacf(b, a, 1 - x) / b


def t_cdf(t, df):
    x = df / (df + t * t)
    p = 0.5 * _betai(df / 2.0, 0.5, x)
    return 1 - p if t > 0 else p


def t_ppf(q, df):
    lo, hi = -1e6, 1e6
    for _ in range(200):
        mid = (lo + hi) / 2
        if t_cdf(mid, df) < q:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def t_two_sided_p(t, df):
    return min(1.0, 2 * (1 - t_cdf(abs(t), df)))


def mean(xs):
    return sum(xs) / len(xs)


def sample_sd(xs):
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def paired_estimate(diffs, clusters=None, alpha=0.05):
    """diffs: list of task-level differences. clusters: parallel list of fixture ids or None.

    Independent units: SE = sd / sqrt(N), df = N-1. Shared fixtures: CR1 cluster-robust SE with
    G clusters, df = G-1. Fewer than two independent units: uncertainty unavailable.
    """
    n = len(diffs)
    out = {"n_tasks": n, "estimate": mean(diffs) if n else None, "se": None, "df": None,
           "ci_low": None, "ci_high": None, "p": None, "independent_units": None,
           "method": None, "flags": []}
    if n == 0:
        out["flags"].append("no included tasks")
        return out
    d_bar = mean(diffs)
    clustered = clusters is not None and len(set(clusters)) < n
    if clustered:
        groups = {}
        for d, g in zip(diffs, clusters):
            groups.setdefault(g, []).append(d)
        G = len(groups)
        out["independent_units"] = G
        out["method"] = "CR1 cluster-robust (fixture)"
        if G < 2:
            out["flags"].append("fewer than two independent units; uncertainty unavailable")
            return out
        if G < 10:
            out["flags"].append(f"small cluster count (G={G} < 10)")
        ss = sum((sum(d - d_bar for d in ds)) ** 2 for ds in groups.values())
        se = math.sqrt(G / (G - 1) * ss / (n * n))
        df = G - 1
    else:
        out["independent_units"] = n
        out["method"] = "independent tasks (t interval)"
        if n < 2:
            out["flags"].append("fewer than two independent units; uncertainty unavailable")
            return out
        se = sample_sd(diffs) / math.sqrt(n)
        df = n - 1
    out["se"], out["df"] = se, df
    if se == 0:
        out["ci_low"] = out["ci_high"] = d_bar
        out["p"] = 1.0 if d_bar == 0 else 0.0
        out["flags"].append("zero variance across tasks")
        return out
    tq = t_ppf(1 - alpha / 2, df)
    out["ci_low"], out["ci_high"] = d_bar - tq * se, d_bar + tq * se
    out["p"] = t_two_sided_p(d_bar / se, df)
    return out


def holm_adjust(pvals):
    """pvals: {key: p}. Returns {key: adjusted p} (Holm-Bonferroni, monotone, capped at 1)."""
    order = sorted(pvals, key=lambda k: pvals[k])
    m = len(order)
    adj, running = {}, 0.0
    for i, k in enumerate(order):
        running = max(running, (m - i) * pvals[k])
        adj[k] = min(1.0, running)
    return adj


def normalized_change(base, cand):
    """Marx-Cummings: lift/(1-base) for positive lift, lift/base for negative; None if undefined."""
    lift = cand - base
    if lift == 0:
        return 0.0
    denom = (1 - base) if lift > 0 else base
    return None if denom == 0 else lift / denom


def cohen_kappa(pairs):
    """pairs: list of (label_a, label_b) booleans. None when chance agreement is 1."""
    n = len(pairs)
    if n == 0:
        return None
    po = sum(a == b for a, b in pairs) / n
    pa = sum(a for a, _ in pairs) / n
    pb = sum(b for _, b in pairs) / n
    pe = pa * pb + (1 - pa) * (1 - pb)
    return None if pe == 1 else (po - pe) / (1 - pe)


# ---------- deterministic grader ----------
def _safe_join(base, rel):
    p = (Path(base) / rel).resolve()
    if Path(base).resolve() not in p.parents and p != Path(base).resolve():
        raise EvError(f"path {rel!r} escapes the workspace")
    return p


def same_value(a, b):
    """Equality that does not treat True as 1 or False as 0, recursively."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same_value(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same_value(x, y) for x, y in zip(a, b))
    return a == b


_NEEDS = {"file_exists": ["path"], "file_absent": ["path"], "file_contains": ["path", "pattern"],
          "file_not_contains": ["path", "pattern"], "json_equals": ["path", "value"], "all": ["graders"], "any": ["graders"]}


def run_deterministic(grader, workspace):
    """Evaluate one deterministic grader against a workspace directory.

    Returns (result, evidence). Types: file_exists, file_absent, file_contains (regex),
    file_not_contains (regex), json_equals ({path, pointer, value}), all and any (lists of graders).

    A problem with the solver's output (missing file, malformed JSON, absent key) is `fail`.
    A problem with the grader itself (unknown type, missing field, invalid regex, a path that
    escapes the workspace) is `ungradable`.
    """
    t = grader.get("type")
    if t not in _NEEDS:
        return "ungradable", f"unknown grader type {t!r}"
    missing = [k for k in _NEEDS[t] if k not in grader]
    if missing:
        return "ungradable", f"grader {t} lacks {missing}"
    if "pattern" in grader:
        try:
            rx = re.compile(grader["pattern"], re.M)
        except (re.error, TypeError) as e:
            return "ungradable", f"invalid regular expression in grader: {e}"
    if t in ("all", "any"):
        subs = [run_deterministic(g, workspace) for g in grader["graders"]]
        if any(r == "ungradable" for r, _ in subs):
            return "ungradable", "; ".join(e for _, e in subs)
        ok = all(r == "pass" for r, _ in subs) if t == "all" else any(r == "pass" for r, _ in subs)
        return ("pass" if ok else "fail"), "; ".join(e for _, e in subs)
    try:
        p = _safe_join(workspace, grader["path"])
    except EvError as e:
        return "ungradable", str(e)
    if t == "file_exists":
        ok = p.is_file()
        return ("pass" if ok else "fail"), f"{grader['path']} {'exists' if ok else 'is missing'}"
    if t == "file_absent":
        ok = not p.exists()
        return ("pass" if ok else "fail"), f"{grader['path']} {'is absent' if ok else 'is present'}"
    if not p.is_file():
        return "fail", f"{grader['path']} is missing"
    if t in ("file_contains", "file_not_contains"):
        hit = rx.search(p.read_text(encoding="utf-8", errors="replace")) is not None
        ok = hit if t == "file_contains" else not hit
        return ("pass" if ok else "fail"), f"/{grader['pattern']}/ {'found' if hit else 'not found'} in {grader['path']}"
    # json_equals
    try:
        cur = loads(p.read_text(encoding="utf-8"), str(p))
    except (EvError, UnicodeDecodeError) as e:
        return "fail", f"{grader['path']} is not valid JSON: {e}"
    try:
        for part in [x for x in grader.get("pointer", "").split("/") if x]:
            cur = cur[int(part)] if isinstance(cur, list) else cur[part]
    except (KeyError, IndexError, ValueError, TypeError):
        return "fail", f"{grader['path']} has nothing at pointer {grader.get('pointer', '')!r}"
    ok = same_value(cur, grader["value"])
    return ("pass" if ok else "fail"), f"{grader['path']}#{grader.get('pointer', '')} is {cur!r}, wanted {grader['value']!r}"


# ---------- skill-load extraction ----------
def extract_loads(backend, events):
    """events: list of parsed transcript objects. Returns (loads|None, reason).

    None means the format was not recognized, which is different from an observed zero loads.
    """
    loads_, recognized = [], False

    def skill_from_path(p):
        parts = Path(p).parts
        return parts[-2] if len(parts) >= 2 and parts[-1] == "SKILL.md" else None

    if backend == "claude-agent-sdk":
        for ev in events:
            msg = ev.get("message", ev) if isinstance(ev, dict) else {}
            content = msg.get("content") if isinstance(msg, dict) else None
            if not isinstance(content, list):
                continue
            for b in content:
                if isinstance(b, dict) and b.get("type") in ("tool_use", "text", "tool_result"):
                    recognized = True
                if isinstance(b, dict) and b.get("type") == "tool_use":
                    inp = b.get("input") or {}
                    if b.get("name") == "Skill":
                        name = inp.get("skill") or inp.get("command")
                        if name:
                            loads_.append({"skill": name.split(":")[-1], "kind": "tool_call"})
                    elif b.get("name") == "Read" and skill_from_path(inp.get("file_path") or ""):
                        loads_.append({"skill": skill_from_path(inp["file_path"]), "kind": "file_read"})
    elif backend == "codex":
        for ev in events:
            if not isinstance(ev, dict):
                continue
            item = ev.get("item", ev)
            if isinstance(item, dict) and item.get("type") in ("command_execution", "agent_message", "reasoning"):
                recognized = True
            cmd = item.get("command") if isinstance(item, dict) else None
            if isinstance(cmd, list):
                cmd = " ".join(map(str, cmd))
            if isinstance(cmd, str):
                for m in re.finditer(r"([\w./~-]+)/SKILL\.md", cmd):
                    loads_.append({"skill": Path(m.group(1)).name, "kind": "file_read"})
    else:
        return None, f"no extraction rules for backend {backend!r}"
    if not recognized:
        return None, "transcript format not recognized; skill loads are unknown, not zero"
    for i, l in enumerate(loads_, 1):
        l["order"] = i
    return loads_, "ok"


# ---------- experiment layout and cross-file validation ----------
SPEC_NAME = "eval-spec.json"


def trial_key(r):
    return (r["task_id"], r["arm_id"], r["repeat"])


def grader_digest(tasks):
    items = [{"id": t["id"], "rubric_version": t.get("rubric_version", ""), "checks": t["checks"]}
             for t in sorted(tasks.values(), key=lambda x: x["id"])]
    return sha256_bytes(canonical(items).encode())


def validate_spec_semantics(spec):
    """Returns warnings. Raises EvError on the first contradiction."""
    w = []
    where = SPEC_NAME
    arm_ids = [a["id"] for a in spec["arms"]]
    if len(set(arm_ids)) != len(arm_ids):
        raise EvError(f"{where}: arms: duplicate arm id")
    tids = [t["id"] for t in spec["tasks"]]
    if len(set(tids)) != len(tids):
        dup = sorted({x for x in tids if tids.count(x) > 1})
        raise EvError(f"{where}: tasks: duplicate task id {dup}")
    cids = [c["id"] for c in spec["contrasts"]]
    if len(set(cids)) != len(cids):
        raise EvError(f"{where}: contrasts: duplicate contrast id")
    for c in spec["contrasts"]:
        for side in ("candidate", "baseline"):
            if c[side] not in arm_ids:
                raise EvError(f"{where}: contrasts.{c['id']}.{side}: unknown arm {c[side]!r}")
        if c["candidate"] == c["baseline"]:
            raise EvError(f"{where}: contrasts.{c['id']}: candidate and baseline are the same arm")
        if c["kind"] != spec["mode"]:
            raise EvError(f"{where}: contrasts.{c['id']}.kind {c['kind']!r} differs from mode {spec['mode']!r}")
    for a in spec["arms"]:
        if a["kind"] != "none" and not a.get("skills"):
            raise EvError(f"{where}: arms.{a['id']}.skills: required (and non-empty) for an arm of kind {a['kind']!r}")
        if a["kind"] == "none" and a.get("skills"):
            raise EvError(f"{where}: arms.{a['id']}.skills: an arm of kind 'none' installs no skills")
        if a["kind"] != "none" and a["revision"].get("tree_digest") is None:
            w.append(f"arm {a['id']}: revision has no tree_digest yet (ev-build pins it)")
    if spec["mode"] == "skill_vs_none" and not any(a["kind"] == "none" for a in spec["arms"]):
        raise EvError(f"{where}: arms: skill_vs_none needs an arm of kind 'none'")
    primaries = [c for c in spec["contrasts"] if c["role"] == "primary"]
    if len(spec["contrasts"]) > 1:
        if spec["multiplicity"] == "none":
            raise EvError(f"{where}: multiplicity: more than one contrast needs 'primary_plus_holm' or 'holm_all'")
        if spec["multiplicity"] == "primary_plus_holm" and len(primaries) != 1:
            raise EvError(f"{where}: contrasts: primary_plus_holm needs exactly one primary contrast, found {len(primaries)}")
    elif len(primaries) != 1:
        raise EvError(f"{where}: contrasts: the single contrast must have role 'primary'")
    splits = {t["split"] for t in spec["tasks"]}
    if splits != {"dev", "holdout"}:
        raise EvError(f"{where}: tasks.split: needs both dev and holdout tasks, found {sorted(splits)}")
    by_fix = {}
    for t in spec["tasks"]:
        by_fix.setdefault(t["fixture"], set()).add(t["split"])
    for f, s in by_fix.items():
        if len(s) > 1:
            raise EvError(f"{where}: tasks.fixture: fixture {f!r} appears in both dev and holdout")
    n = len(spec["tasks"])
    if n < 20:
        w.append(f"{n} tasks is below the 20-50 target; label the evidence as a pilot")
    if spec["trials"]["policy"] == "sequential" and "sequential" not in spec["trials"]:
        raise EvError(f"{where}: trials.sequential: required when policy is 'sequential'")
    if spec["trials"]["policy"] == "sequential" and spec["trials"]["k"] != 2:
        raise EvError(f"{where}: trials.k: a sequential policy starts with k = 2 initial rounds")
    if spec["judge"]["calibration"] == "applicable" and "thresholds" not in spec["judge"]:
        raise EvError(f"{where}: judge.thresholds: required when calibration is applicable")
    if spec["mode"] == "suite_vs_suite" and not any(t["category"] in ("sibling_near_miss", "zero_trigger") for t in spec["tasks"]):
        w.append("suite mode without sibling near-miss or zero-trigger tasks cannot test routing")
    return w


def allowed_rounds(spec, run_dir):
    """Matched rounds that may be scheduled now. Fixed: k. Sequential: the initial k = 2 rounds, plus
    one more after each logged `continue` decision, up to the ceiling."""
    k = spec["trials"]["k"]
    if spec["trials"]["policy"] != "sequential":
        return k
    cap = spec["trials"]["sequential"]["max_rounds"]
    best = k
    for _, e in read_jsonl(Path(run_dir) / "stopping-log.jsonl", required=False):
        if str(e.get("decision", "")).startswith("continue"):
            best = max(best, int(e["round"]) + 1)
    return min(best, cap)


def ambient_roots(project=None):
    """Directories a host would also load skills from. EV_AMBIENT_ROOTS (colon-separated) overrides."""
    roots = os.environ.get("EV_AMBIENT_ROOTS")
    if roots:
        return [Path(x) for x in roots.split(":") if x]
    home, proj = Path.home(), Path(project or ".").resolve()
    return [b / n / "skills" for b in (home, proj) for n in (".claude", ".agents", ".codex")]


def load_spec(exp):
    spec = read_json(Path(exp) / SPEC_NAME)
    check_record("spec", spec, str(Path(exp) / SPEC_NAME))
    return spec, validate_spec_semantics(spec)


def load_tasks(exp, spec):
    tasks = {}
    for t in spec["tasks"]:
        p = Path(exp) / "tasks" / t["id"] / "task.json"
        task = read_json(p)
        check_record("task", task, str(p))
        if task["id"] != t["id"]:
            raise EvError(f"{p}: id {task['id']!r} differs from index entry {t['id']!r}")
        ids = [c["id"] for c in task["checks"]]
        if len(set(ids)) != len(ids):
            raise EvError(f"{p}: checks: duplicate check id")
        if t["kind"] == "outcome" and not any(c["required"] for c in task["checks"]):
            raise EvError(f"{p}: checks: an outcome task needs at least one required check")
        for c in task["checks"]:
            if c["kind"] == "deterministic" and "grader" not in c:
                raise EvError(f"{p}: checks.{c['id']}.grader: required for a deterministic check")
            if c["kind"] == "judge" and not (c.get("question") and c.get("evidence")):
                raise EvError(f"{p}: checks.{c['id']}: a judge check needs one question and its inlined evidence")
        arm_ids = {a["id"] for a in spec["arms"]}
        for arm in task.get("routing", {}):
            if arm not in arm_ids:
                raise EvError(f"{p}: routing.{arm}: unknown arm")
        dirs = [(f"controls.{n}.state_dir", task["controls"][n]["state_dir"]) for n in ("positive", "negative")]
        dirs += [(f"controls.alternates[{i}].state_dir", a["state_dir"]) for i, a in enumerate(task["controls"].get("alternates", []))]
        if task.get("initial_state"):
            dirs.append(("initial_state", task["initial_state"]))
        for field, rel in dirs:
            d = (p.parent / rel).resolve()
            if p.parent.resolve() not in d.parents:
                raise EvError(f"{p}: {field}: {rel!r} must stay inside tasks/{t['id']}/")
            if not d.is_dir():
                raise EvError(f"{p}: {field}: directory {rel!r} not found")
        tasks[t["id"]] = task
    return tasks


def load_run(exp, run_id, spec=None, tasks=None, check_digests=True):
    """Validate a run directory against the spec. Returns a dict of loaded records."""
    exp = Path(exp)
    if spec is None:
        spec, _ = load_spec(exp)
    if tasks is None:
        tasks = load_tasks(exp, spec)
    rd = exp / "runs" / run_id
    mpath = rd / "manifest.json"
    man = read_json(mpath)
    check_record("run_manifest", man, str(mpath))
    if man["run_id"] != run_id:
        raise EvError(f"{mpath}: run_id {man['run_id']!r} differs from directory {run_id!r}")
    if man["experiment"] != spec["experiment"]:
        raise EvError(f"{mpath}: experiment {man['experiment']!r} differs from spec {spec['experiment']!r}")
    if check_digests:
        d = man["digests"]
        want = {"spec": file_digest(exp / SPEC_NAME), "tasks": tree_digest(exp / "tasks"), "grader": grader_digest(tasks)}
        if (exp / "harness").is_dir():
            want["harness"] = tree_digest(exp / "harness")
        for k, v in want.items():
            if d[k] != v:
                raise EvError(f"{mpath}: digests.{k}: manifest has {d[k]} but the files hash to {v}; a frozen input changed, start a new run id")
        want_arms = {a["id"] for a in spec["arms"] if a["kind"] != "none"}
        if set(d["candidates"]) != want_arms:
            raise EvError(f"{mpath}: digests.candidates: arms {sorted(d['candidates'])} differ from spec arms {sorted(want_arms)}")
        for arm, c in d["candidates"].items():
            fx = exp / "fixtures" / arm / "skills"
            if fx.is_dir() and tree_digest(fx) != c["tree_digest"]:
                raise EvError(f"{mpath}: digests.candidates.{arm}.tree_digest: fixtures/{arm} no longer matches the recorded snapshot")
    arm_ids = {a["id"] for a in spec["arms"]}
    trials = []
    seen = {}
    for n, r in read_jsonl(rd / "trials.jsonl"):
        where = f"{rd / 'trials.jsonl'}: line {n}"
        check_record("trial", r, where)
        if r["run_id"] != run_id:
            raise EvError(f"{where}: run_id {r['run_id']!r} differs from {run_id!r}")
        if r["task_id"] not in tasks:
            raise EvError(f"{where}: task_id: unknown task {r['task_id']!r}")
        if r["arm_id"] not in arm_ids:
            raise EvError(f"{where}: arm_id: unknown arm {r['arm_id']!r}")
        k = trial_key(r)
        if k in seen:
            raise EvError(f"{where}: duplicate logical result for {k}; first at line {seen[k]}")
        seen[k] = n
        trials.append(r)
    tkeys = {trial_key(r) for r in trials}
    grades, gseen = [], {}
    for n, g in read_jsonl(rd / "grades.jsonl", required=False):
        where = f"{rd / 'grades.jsonl'}: line {n}"
        check_record("grade", g, where)
        if g["run_id"] != run_id:
            raise EvError(f"{where}: run_id {g['run_id']!r} differs from {run_id!r}")
        if g["task_id"] not in tasks:
            raise EvError(f"{where}: task_id: unknown task {g['task_id']!r}")
        if (g["task_id"], g["arm_id"], g["repeat"]) not in tkeys:
            raise EvError(f"{where}: no trial for task {g['task_id']!r}, arm {g['arm_id']!r}, repeat {g['repeat']}")
        ids = {c["id"] for c in tasks[g["task_id"]]["checks"]}
        if g["category"] == "outcome" and g["criterion_id"] not in ids:
            raise EvError(f"{where}: criterion_id: {g['criterion_id']!r} is not a check of task {g['task_id']!r}")
        gk = (g["task_id"], g["arm_id"], g["repeat"], g["criterion_id"], g["rubric_version"])
        if gk in gseen:
            raise EvError(f"{where}: duplicate grade for {gk}; first at line {gseen[gk]}")
        gseen[gk] = n
        grades.append(g)
    pairs, pseen = [], {}
    contrasts = {c["id"]: c for c in spec["contrasts"]}
    for n, p in read_jsonl(rd / "pairwise-blind.jsonl", required=False):
        where = f"{rd / 'pairwise-blind.jsonl'}: line {n}"
        check_record("pairwise", p, where)
        c = contrasts.get(p["contrast_id"])
        if c is None:
            raise EvError(f"{where}: contrast_id: unknown contrast {p['contrast_id']!r}")
        if (p["candidate_arm"], p["baseline_arm"]) != (c["candidate"], c["baseline"]):
            raise EvError(f"{where}: candidate_arm/baseline_arm do not match contrast {c['id']!r}")
        if p["task_id"] not in tasks:
            raise EvError(f"{where}: task_id: unknown task {p['task_id']!r}")
        if p["run_id"] != run_id:
            raise EvError(f"{where}: run_id {p['run_id']!r} differs from {run_id!r}")
        for arm in (p["candidate_arm"], p["baseline_arm"]):
            if (p["task_id"], arm, p["repeat"]) not in tkeys:
                raise EvError(f"{where}: no trial for task {p['task_id']!r}, arm {arm!r}, repeat {p['repeat']}")
        pk = (p["contrast_id"], p["task_id"], p["repeat"])
        if pk in pseen:
            raise EvError(f"{where}: duplicate pair for {pk}; first at line {pseen[pk]}")
        pseen[pk] = n
        pairs.append(p)
    return {"dir": rd, "manifest": man, "trials": trials, "grades": grades, "pairs": pairs}
