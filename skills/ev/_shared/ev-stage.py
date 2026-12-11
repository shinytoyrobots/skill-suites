#!/usr/bin/env python3
"""Arm snapshots and isolated trial workspaces.

  python3 -I ev-stage.py snapshot <exp> <arm-id> <skills-dir>...
      Copy each skill directory (one holding a SKILL.md) into <exp>/fixtures/<arm-id>/skills/, record the
      source git commit and whether the working tree was dirty, and write fixtures/<arm-id>/ARM.json with
      the content tree digest. Re-running replaces the snapshot.
  python3 -I ev-stage.py workspace <exp> <task-id>
      Copy the task's initial state into a fresh temp directory outside the experiment and the project
      tree, and print its path. Solvers get only this directory.
  python3 -I ev-stage.py cleanup <workspace>
      Remove a workspace made by `workspace` (refuses any other directory).
  python3 -I ev-stage.py ambient [project-dir]
      List skill directories a host would also load (user and project install roots), because the
      effective catalog must be only the arm's skills. EV_AMBIENT_ROOTS (colon-separated) overrides.

Stdlib only.
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402

MARK = ".ev-workspace"


def git(args, cwd):
    try:
        r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, timeout=30)
        return r.stdout.strip() if r.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def snapshot(exp, arm_id, sources):
    spec, _ = ev.load_spec(exp)
    arm = next((a for a in spec["arms"] if a["id"] == arm_id), None)
    if arm is None:
        raise ev.EvError(f"unknown arm {arm_id!r}")
    dest = Path(exp) / "fixtures" / arm_id
    if dest.exists():
        shutil.rmtree(dest)
    (dest / "skills").mkdir(parents=True)
    shas, dirty = set(), False
    for s in sources:
        s = Path(s).resolve()
        if not (s / "SKILL.md").is_file():
            raise ev.EvError(f"{s}: not a skill directory (no SKILL.md)")
        if any(p.is_symlink() for p in s.rglob("*")):
            raise ev.EvError(f"{s}: contains a symlink; snapshots are flat copies")
        shutil.copytree(s, dest / "skills" / s.name, ignore=shutil.ignore_patterns(".git", "__pycache__", ".DS_Store"))
        sha = git(["rev-parse", "HEAD"], s)
        shas.add(sha)
        st = git(["status", "--porcelain", "--", str(s)], s)
        dirty = dirty or bool(st)
    sha = shas.pop() if len(shas) == 1 else None
    info = {"arm_id": arm_id, "git_sha": sha, "dirty": dirty if sha is not None or dirty else None,
            "skills": sorted(p.name for p in (dest / "skills").iterdir())}
    info["tree_digest"] = ev.tree_digest(dest / "skills")
    ev.write_json(dest / "ARM.json", info)
    print(ev.canonical({"arm_id": arm_id, "git_sha": info["git_sha"], "dirty": info["dirty"], "tree_digest": info["tree_digest"], "skills": info["skills"]}))
    return 0


def workspace(exp, task_id):
    exp = Path(exp).resolve()
    spec, _ = ev.load_spec(exp)
    tasks = ev.load_tasks(exp, spec)
    task = tasks.get(task_id)
    if task is None:
        raise ev.EvError(f"unknown task {task_id!r}")
    tmp = Path(tempfile.mkdtemp(prefix="ev-ws-")).resolve()
    if exp in tmp.parents or tmp in exp.parents or ".ev" in tmp.parts:
        shutil.rmtree(tmp, ignore_errors=True)
        raise ev.EvError(f"temp directory {tmp} is inside the experiment or project tree; set TMPDIR elsewhere")
    init = task.get("initial_state")
    if init:
        src = exp / "tasks" / task_id / init
        if not src.is_dir():
            raise ev.EvError(f"{src}: initial_state directory not found")
        shutil.copytree(src, tmp, dirs_exist_ok=True)
    (tmp / MARK).write_text(task_id + "\n")
    print(tmp)
    return 0


def cleanup(path):
    p = Path(path)
    if not (p / MARK).is_file() or not p.name.startswith("ev-ws-"):
        raise ev.EvError(f"{p}: not a workspace made by this script; refusing to delete")
    shutil.rmtree(p)
    print(f"removed {p}")
    return 0


def ambient(project=None):
    roots = os.environ.get("EV_AMBIENT_ROOTS")
    if roots:
        cands = [Path(x) for x in roots.split(":") if x]
    else:
        home = Path.home()
        proj = Path(project or ".").resolve()
        cands = [home / ".claude" / "skills", home / ".agents" / "skills", home / ".codex" / "skills",
                 proj / ".claude" / "skills", proj / ".agents" / "skills", proj / ".codex" / "skills"]
    found = []
    for c in cands:
        if c.is_dir():
            for s in sorted(c.iterdir()):
                if (s / "SKILL.md").is_file():
                    found.append(str(s))
    print(ev.canonical({"ambient_skills": found, "count": len(found)}))
    return 0 if not found else 5


def main(argv):
    try:
        c = argv[1] if len(argv) > 1 else ""
        if c == "snapshot" and len(argv) >= 5:
            return snapshot(argv[2], argv[3], argv[4:])
        if c == "workspace" and len(argv) == 4:
            return workspace(argv[2], argv[3])
        if c == "cleanup" and len(argv) == 3:
            return cleanup(argv[2])
        if c == "ambient" and len(argv) in (2, 3):
            return ambient(argv[2] if len(argv) == 3 else None)
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
