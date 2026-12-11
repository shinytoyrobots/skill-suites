---
status: draft
slug: elm-court-lending
number: 1
amends: frozen-elm-court-lending-v1
created: 2026-09-10
approved-by: null
approved-on: null
tag: null
---

# Amendment 1 to: Will neighbors in one apartment building lend each other tools through a shared list?

An amendment is the only way to change a frozen field. The frozen text is never edited; this file records what changed, why, and who confirmed it. Authorship and confirmation are in `amendment-1.meta.yaml`.

## Why {#why}

On day 5 Sam learned that the flyer was taken down from the lobby by building management on day 2. Most residents had two days to see it, not 14.

## Changes {#changes}

### Change 1 {#change-1}
- **Field:** `measurement-rule`
- **Old text:**

```old
| Field                  | Entry                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Eligible population    | The 40 households in Elm Court.                                                                   |
| What counts as success | A household is "active" if it has listed a tool or made a borrow request through the list.        |
| Measurement window     | 14 days from the day the flyer goes up. Check at day 7 and at day 14.                             |
| Calculation            | Number of active households at day 14, and the share of borrow requests answered within 48 hours. |
| Minimum evidence       | The day-7 and day-14 reads, and the count of failed page visits.                                  |
| Missing data           | If the list's records cannot be read at a check, the result is inconclusive, never refuted (V-07). |
| Named source           | Sam reads the list's own entries. Self-reports from neighbors are labeled as such.                |
```

- **New text:** (agent-drafted, not yet confirmed)

```new
| Field                  | Entry                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Eligible population    | The 40 households in Elm Court.                                                                   |
| What counts as success | A household is "active" if it has listed a tool or made a borrow request through the list.        |
| Measurement window     | 14 days from the day the flyer is back up in the lobby. Check at day 7 and at day 14 from that date.                           |
| Calculation            | Number of active households at day 14, and the share of borrow requests answered within 48 hours. |
| Minimum evidence       | The day-7 and day-14 reads, and the count of failed page visits.                                  |
| Missing data           | If the list's records cannot be read at a check, the result is inconclusive, never refuted (V-07). |
| Named source           | Sam reads the list's own entries. Self-reports from neighbors are labeled as such.                |
```

- **How a verdict is read differently:** The first 5 days are not counted. A day-7 check made before the flyer is back up cannot refute the claim.

## Effect on the spec {#spec-effect}

MC-01, MC-02 and MC-03 read windows must be restated from the new start date. The spec must be revised, its pin must name `amendment-elm-court-lending-1`, and it must be re-approved before any conversion.
