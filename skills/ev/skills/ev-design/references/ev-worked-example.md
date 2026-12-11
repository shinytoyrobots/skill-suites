# Worked suite comparison

Suppose suite S1 has one report-writing skill and suite S2 has separate extraction and writing skills. Give both the same documents and ask for a report with totals traceable to those documents.

- **Outcome** (shared): the totals and citations are scored against the same references with executable checks. Nothing in them mentions a skill.
- **Routing annotation** (per arm, in `routing` of `task.json`): S1 accepts `report-writer` loaded; S2 accepts an extraction skill followed by a writing skill (`handoffs: [["extract", "write"]]`).
- **Sibling near-miss**: "extract the totals into a table". Expected: S2's extraction skill; forbidden: any report-writing skill. In S1 neither is wanted, so it records what S1's broad skill does with it.
- **Zero-trigger control**: an unrelated request where `expect_silence` is true.

A report that is correct while the wrong skill loaded passes the outcome check, and the routing table shows the error. S2 does not earn extra outcome points for invoking more skills. The verdict reports outcome lift, then each arm's intended-hit, forbidden-load, correct-silence and handoff counts, with denominators.
