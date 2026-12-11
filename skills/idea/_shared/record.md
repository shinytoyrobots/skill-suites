---
status: draft              # draft | frozen
slug: <<fill: short-kebab-slug>>
situation: <<fill: greenfield | feature | pivot>>
follows: null              # slug of an earlier record this one follows from, or null
created: <<fill: YYYY-MM-DD>>
frozen-on: null
frozen-tag: null           # frozen-<slug>-v<N>
approved-by: null
review-date: null          # a date, or null. The person creates the calendar event.
---

# <<fill: one-line title in plain words>>

The sections above "Amendments" are fixed once the record is frozen. Anything learned later goes in "Outcome". Changes to the claim, kill condition or measurement rule are recorded as amendments, never edited in place. Each field's author and confirmation live in `record.meta.yaml`.

## Learning sentence {#learning-sentence}
<<fill: "We learned whether ... because ..." — the person's own words>>

## Claim {#claim}
<<fill: what the person expects to happen, with who, what and by when — the person's own words>>

## Kill condition {#kill-condition}
<<fill: what result would mean the claim is wrong — the person's own words>>

## Rival and null hypotheses {#rivals}
- **Rival:** <<fill: another explanation that would produce the same result>>
- **Null:** <<fill: what it looks like if nothing about this idea mattered>>

## Situation details {#situation-details}
<!-- Fill only the block matching `situation:` in the frontmatter. For the other two, write `Not applicable: <reason>`. -->

### Greenfield {#sit-greenfield}
- **First user:** <<fill: who they are and the situation they are in>>
- **What they do today (the alternative):** <<fill: value>>

### Feature or change {#sit-feature}
- **Target survey:** <<fill: what exists today, as the user sees it>>
- **Baseline:** <<fill: the number or behavior today, with where it was read>>
- **Must keep working:** <<fill: what users already do that must not break>>

### Pivot {#sit-pivot}
- **What stays:** <<fill: value>>
- **What is retired:** <<fill: value>>
- **What happens to current users:** <<fill: value>>
- **Prior outcome cited:** <<fill: path or link to the earlier outcome note>>
- **Pivot kill condition:** <<fill: separate from the main kill condition>>

## Measurement rule {#measurement-rule}
| Field | Entry |
|---|---|
| Eligible population | <<fill: value>> |
| What counts as success | <<fill: value>> |
| Measurement window | <<fill: value>> |
| Calculation | <<fill: value>> |
| Minimum evidence | <<fill: value>> |
| Missing data | <<fill: what happens when data cannot be read>> (<<fill: V-id>>) |
| Named source | <<fill: where the data is read, and by whom>> |

## Verdict rule {#verdict-rule}
Every outcome the record can return gets a V- row, including "data could not be read" and "manipulation failed" outcomes. Other sections refer to these rows by id and never declare an outcome of their own. "Quantities used" names, in backticks, every number the row needs, so the spec can be checked for producing it.

| Id | At the check | What was seen | Verdict | Quantities used |
|---|---|---|---|---|
| V-01 | <<fill: value>> | <<fill: value>> | <<fill: supported / refuted / inconclusive / manipulation failed>> | `<<fill: quantity>>` |

## Manipulation checks {#manipulation-checks}
Did the build reach the user, and did it work? Each check names the verdict row (V-id) that applies when it fails. This section declares no outcome of its own.
1. <<fill: a check>> (outcome <<fill: V-id>>)

## Action per verdict {#actions}
| Verdict | What the person will do |
|---|---|
| Supported | <<fill: value>> |
| Refuted | <<fill: value>> |
| Inconclusive | <<fill: value>> |
| Manipulation failed | <<fill: value>> |

## Scenarios {#scenarios}
<!-- About three. What the user sees or does, not how it is built. One line each, in Given, when, then order. -->
- S-1: Given <<fill: value>>, when <<fill: value>>, then <<fill: value>>.

## Predictions and stated odds {#predictions}
<!-- One line per prediction, with the person's own odds, written before the build. Odds are needed later to score the person's judgment. -->
- P-01: <<fill: statement>> | resolves by: <<fill: source>> | odds: <<fill: 0-100%>>

## Review date {#review-date}
<<fill: suggested date, or "none">>. Suggested by the agent; the person decides and creates the calendar event.

## Amendments {#amendments}
None.

## Outcome {#outcome}
Added after the review date. Never edited into the sections above.
- Verdict:
- Learning note (written whatever the verdict):
- Which parts of the signal were self-reported and which automatic:
