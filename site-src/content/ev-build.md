---
tagline: Snapshots each arm and preflights the harness so unfair or unsafe experiments cannot run.
---
## What it does

It copies each arm's skills into an immutable snapshot with its git commit, dirty flag and content digest, then configures a thin runner adapter for the Claude Agent SDK or Codex, with Inspect AI and Docker when stronger isolation is needed. Preflight blocks leaked answers or secrets, broken graders, drifted inputs, unsupported skill-load telemetry and broken isolation, and lists overlapping or catch-all skill descriptions for inspection. Each failed check is sent back to the stage that owns it.
