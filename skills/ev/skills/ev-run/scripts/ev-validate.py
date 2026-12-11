#!/usr/bin/env python3
"""Validate ev- experiment files against the published schema and cross-file rules.

  python3 -I ev-validate.py spec <experiment-dir>
  python3 -I ev-validate.py run <experiment-dir> <run-id>
  python3 -I ev-validate.py file <kind> <path>        one JSON file (or .jsonl, one record per line)
  python3 -I ev-validate.py examples [bundle.json]    every example in the bundle against its schema

Exit 0 valid (warnings printed), 1 invalid (the offending file, record and field), 2 bad usage.
Stdlib only.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evlib as ev  # noqa: E402


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    cmd = argv[1]
    try:
        if cmd == "spec" and len(argv) == 3:
            spec, warns = ev.load_spec(argv[2])
            ev.load_tasks(argv[2], spec)
            for w in warns:
                print(f"warning: {w}")
            print(f"ok: {argv[2]} ({len(spec['tasks'])} tasks, {len(spec['arms'])} arms, {len(spec['contrasts'])} contrasts)")
        elif cmd == "run" and len(argv) == 4:
            rec = ev.load_run(argv[2], argv[3])
            print(f"ok: run {argv[3]} ({len(rec['trials'])} trials, {len(rec['grades'])} grades, {len(rec['pairs'])} pairs)")
        elif cmd == "file" and len(argv) == 4:
            p = Path(argv[3])
            if p.suffix == ".jsonl":
                n = len(ev.load_jsonl_records(p, argv[2]))
            else:
                ev.check_record(argv[2], ev.read_json(p), str(p))
                n = 1
            print(f"ok: {p} ({n} record{'s' if n != 1 else ''})")
        elif cmd == "examples" and len(argv) in (2, 3):
            path = Path(argv[2]) if len(argv) == 3 else None
            if path is None:
                for c in (ev.HERE / "ev-examples.json", ev.HERE.parent / "assets" / "ev-examples.json"):
                    if c.is_file():
                        path = c
                        break
            if path is None:
                raise ev.EvError("ev-examples.json not found")
            bundle = ev.read_json(path)
            for kind, example in bundle.items():
                ev.check_record(kind, example, f"{path}: {kind}")
            print(f"ok: {len(bundle)} examples valid")
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except ev.EvError as e:
        print(f"invalid: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
