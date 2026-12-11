# Backends, adapters and isolation

## Adapter boundary

Every backend sits behind three operations. The suite scripts never call a backend directly.

1. **prepare**: build a clean trial. Create a fresh workspace with `ev-stage.py workspace <exp> <task-id>` (outside the project tree and `./.ev/`), install only the arm's snapshot from `fixtures/<arm>/skills/` into the host's skill location for that trial, hide ambient user and project skills, and hold model, temperature, tools, permissions, budgets and host instructions constant. The installed skill set is the only experimental variable.
2. **execute**: run the task prompt with the timeout and token and tool-call budgets from the spec. Preserve production sampling settings.
3. **export**: write one normalized `trial.json` (see `ev-examples.json`) plus the output directory and transcript, then `ev-ledger.py append`. Record usage that is unavailable as `null`, never `0`.

`harness/adapter.json` records `backend`, `version`, `invocation` (argv template) and dependency versions. Build a thin **Promptfoo** adapter first (`assets/promptfooconfig.template.yaml`) for isolated Claude Agent SDK and Codex skill configurations. Add an **Inspect AI / Docker** adapter only for experiments that need multi-step state checks or stronger isolation. Keep Promptfoo, Inspect AI and Docker behind this boundary so the contract files do not change.

## Skill-load extraction

`ev-ledger.py loads <backend> <transcript.jsonl>` extracts loads in order, or reports that the format is unsupported (exit 4, `loads: null`). **Unknown is not zero.** An unrecognized format records `invocations: null`; an observed trace with no loads records `[]`.

| Backend | Counts as a load | Notes |
|---|---|---|
| `claude-agent-sdk` | A `Skill` tool call (`skill` or `command` input), or a `Read` of a path ending `SKILL.md` | Ambient skills must be hidden or they appear as loads |
| `codex` | A command or file read that touches a path ending `SKILL.md` | Explicit invocations are not extracted yet; a transcript that only has them records loads as unknown. Extend the rules for the installed version |
| `inspect-ai`, `other` | None built in | Write a rule and a test before measuring routing, or block the measurement |

Record in `preflight-report.json` which capabilities each backend supports. When a requested measurement (activation, routing, handoffs) needs evidence the backend cannot give, **block** it and say which; do not report zero loads.

## Isolation checks

- Catalog: the effective catalog is the arm's skills only. `ev-stage.py ambient` lists skills a host would also load.
- Workspace: contains the task's initial state and nothing from `./.ev/`, graders, reference answers or sibling arms. Restore initial state for every repeat; clean up on failure.
- Snapshot: a flat copy (no symlinks) with a recorded content digest. A dirty local candidate is allowed and recorded as dirty.
- Network: a trial may use the network only if the spec's tools allow it; record that in the adapter file.
