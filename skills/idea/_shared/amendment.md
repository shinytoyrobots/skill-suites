---
status: draft              # draft | approved
slug: <<fill: record slug>>
number: <<fill: n>>
amends: <<fill: frozen-<slug>-v<N>, plus earlier amendment tags in order>>
created: <<fill: YYYY-MM-DD>>
approved-by: null
approved-on: null
tag: null                  # amendment-<slug>-<n>, set when approved
---

# Amendment <<fill: n>> to <<fill: record title>>

An amendment is the only way to change a frozen field. The frozen text is never edited; this file records what changed, why, and who confirmed it. Authorship and confirmation are in `amendment-<<fill: n>>.meta.yaml`.

## Why {#why}
<<fill: what happened or was learned that makes the record wrong or incomplete — the person's own words where they gave them>>

## Changes {#changes}
<!-- An amendment replaces whole fields. One block per changed field. The old text is the complete current text of the field, copied exactly; the script refuses the amendment if it does not match. The new text is the complete replacement, never a patch to one row. -->

### Change 1 {#change-1}
- **Field:** `<<fill: field-id>>`
- **Old text:**

```old
<<fill: complete current text of the field, exactly as in the record>>
```

- **New text:**

```new
<<fill: complete replacement text — the person's wording, or marked agent-drafted until confirmed>>
```

- **How a verdict is read differently:** <<fill: plain consequence>>

## Effect on the spec {#spec-effect}
<<fill: which spec items must be revised and re-approved, or "none">>. The spec pin must name this amendment before any conversion.
