# Format grammar

How records, specs, amendments and their sidecars are laid out so scripts can read them and a person can read them cold. Scripts in the suite's scripts implement exactly this; if a script and this file disagree, fix the script or this file in the same change.

## Fields

A **field** is the unit that has an author and a confirmation. Two kinds:

1. **Heading field.** A heading whose text ends with ` {#field-id}`. Its text is every line after the heading up to the next heading of any kind, minus any bullet fields inside it (below).
2. **Bullet field.** A list item that starts `- <ID>:` where `<ID>` matches `[A-Z]+-\d+(/[A-Z]+-\d+)?` (for example `SCN-001/AC-01`). Its text is that line plus the lines indented beneath it.

A heading whose text is empty once its bullet fields and comments are removed is a **container**, not a field: it needs no sidecar entry. Template instructions are written as HTML comments so they never count as text. Every other field needs a sidecar entry, except these **exempt** fields, which are boilerplate or written by scripts: in a record, `amendments` and `outcome`; in a spec, `how-to-read` and `pin`.

Field ids are unique within a file. Lowercase kebab-case for sections (`claim`, `kill-condition`); uppercase ids for spec items.

**Text hash.** SHA-256 of the field text after normalizing: HTML comments (`<!-- ... -->`) are removed first, each line has trailing whitespace removed, leading and trailing blank lines are dropped, lines are joined with `\n`. The heading line itself is not part of the text. A change to the field's own text changes the hash. A change elsewhere does not.

## Blanks

A template blank is written `<<fill: what goes here>>`, always with a description. Any occurrence of `<<fill` left in a record, spec or amendment is a blank, and a bare `<<fill>>` is itself a template defect. A section that does not apply says `Not applicable: <reason>` and is never deleted.

## Stable spec ids

| Prefix | Item | Where |
|---|---|---|
| `CI` | Commander's Intent | heading field |
| `SCN-001` | Scenario | heading field |
| `SCN-001/AC-01` | Acceptance criterion | bullet field under its scenario |
| `MC-01` | Measurement criterion | heading field |
| `PRH-01` | Prohibition | bullet field |
| `NFR-01` | Non-functional requirement | bullet field |
| `OI-01` | Open item | bullet field written `- OI-01: [blocking] text` or `- OI-01: [non-blocking] text`; the marker is the first token after the colon |
| `V-01` | Verdict row (in the record) | first column of the verdict table. Every outcome the record can return has a row, including "data could not be read" and "manipulation failed". Other sections cite rows by id and declare no outcome of their own. |

Ids are never reused or renumbered once a spec is approved. A removed item keeps its id in the settled list.

## Verdict coverage

`check-spec.ts` reads the record's verdict table. Every `V-` row must be cited by the `Serves:` line of at least one `MC`. Every backticked quantity in a row's last column must appear in the `Recorded:` line of at least one `MC` that serves that row.

## Traceability

The spec's traceability table has one row per `SCN`, `SCN/AC`, `MC`, `PRH` and `NFR` id. The "Comes from" cell names a record field (and id, such as `V-03` or `S-2`) or says `build-side`; build-side rows also name who approved it and when. Whether the named source really supports the item is a reviewer judgment.

## Serves lines

A scenario's `Serves:` line is either `Serves: CI key task <n>[, <n>]` or `Serves: build-side`. The second form is valid only when the scenario's traceability row also says `build-side` and names an approver and date.

## Amendment body

An amendment replaces whole fields. Each `### Change n` block has a line `- **Field:** `field-id``, a fenced block tagged `old` holding the complete current text of that field, and a fenced block tagged `new` holding the complete replacement. The script compares `old` with the field's current normalized text and refuses on any difference. There are no row-level or partial patches. The effective record is the base record with each amendment's `new` text substituted for its field, in tag order.

## Sidecar: `<document>.meta.yaml`

Sits beside `record.md`, `spec.md` and each amendment. Keyed by field id.

```yaml
document: record.md
fields:
  claim:
    author: human            # human | agent
    basis: null              # agent text only: sourced | inferred | guessed
    source: null             # agent text only when basis is sourced: where
    confirmed-by: Robin Cannon   # null while unconfirmed
    confirmed-at: 2026-10-11     # null while unconfirmed
    sha256: <hash of the field text when it was confirmed, or when last written if unconfirmed>
```

A field is **confirmed** only when `confirmed-by` is set and `sha256` equals the hash of the field's current text. Editing the text therefore voids the confirmation without anyone touching the sidecar. An agent-authored field stays `author: agent` after a human confirms it.

## Pin

A spec names the record it was built from as the **effective record**: the frozen base tag plus the ordered amendment tags.

```yaml
record-pin:
  base: frozen-<slug>-v1
  amendments: [amendment-<slug>-1, amendment-<slug>-2]
```

## Tags

`frozen-<slug>-v<N>` for a frozen record. `amendment-<slug>-<n>` for an approved amendment. `<slug>` is the folder slug without the date.

## Approval

`spec.approval.yaml` records the approver, date, revision and a SHA-256 digest of the whole spec file plus its sidecar. Any change to either voids it. The spec carries no status field: whether it is approved is answered only by `approve.ts --verify`.
