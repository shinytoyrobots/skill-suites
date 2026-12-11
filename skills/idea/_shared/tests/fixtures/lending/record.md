---
status: frozen
slug: elm-court-lending
situation: greenfield
follows: null
created: 2026-09-01
frozen-on: 2026-09-03
frozen-tag: frozen-elm-court-lending-v1
approved-by: Sam Rivera
review-date: 2026-09-24
---

# Will neighbors in one apartment building lend each other tools through a shared list?

The sections above "Amendments" are fixed once the record is frozen. Anything learned later goes in "Outcome". Changes to the claim, kill condition or measurement rule are recorded as amendments, never edited in place. Each field's author and confirmation live in `record.meta.yaml`.

## Learning sentence {#learning-sentence}

We learned whether neighbors lend tools to each other when it is easy, because at least eight households listed or borrowed something within 14 days.

## Claim {#claim}

Within 14 days of the flyer going up, at least 8 of the 40 households in Elm Court will have listed a tool or borrowed one through the shared list, and most borrow requests will get an answer within 48 hours.

## Kill condition {#kill-condition}

Fewer than 3 households list anything in the first 7 days.

## Rival and null hypotheses {#rivals}

- **Rival:** Neighbors already lend tools through the building group chat, and the list is only a
  new place to say the same thing. High use would then reflect curiosity about a new thing, not a
  need.
- **Null:** Neighbors would have borrowed and lent at the same rate with no list, because the flyer
  itself prompted them.

## Situation details {#situation-details}


### Greenfield {#sit-greenfield}

- **First user:** Dana, who has lived in Elm Court for six years, owns a drill and a ladder, and
  uses each a few times a year. When she needs a tool she does not own, she buys it.
- **What they do today (the alternative):** Ask in the building group chat, which about half of the
  households are in. Answers are often slow, and people say they feel awkward asking.

### Feature or change {#sit-feature}

Not applicable: nothing exists today to change.

### Pivot {#sit-pivot}

Not applicable: this is a new idea, not a change of direction.

## Measurement rule {#measurement-rule}

| Field                  | Entry                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Eligible population    | The 40 households in Elm Court.                                                                   |
| What counts as success | A household is "active" if it has listed a tool or made a borrow request through the list.        |
| Measurement window     | 14 days from the day the flyer goes up. Check at day 7 and at day 14.                             |
| Calculation            | Number of active households at day 14, and the share of borrow requests answered within 48 hours. |
| Minimum evidence       | The day-7 and day-14 reads, and the count of failed page visits.                                  |
| Missing data           | If the list's records cannot be read at a check, the result is inconclusive, never refuted (V-07). |
| Named source           | Sam reads the list's own entries. Self-reports from neighbors are labeled as such.                |

## Verdict rule {#verdict-rule}

| Id   | At the check | What was seen                                                                               | Verdict                         | Quantities used                                               |
| ---- | ------------ | ------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------- |
| V-01 | Day 7        | Fewer than 3 households have listed anything                                                | Refuted (kill condition)        | `households-listing`                                          |
| V-02 | Day 14       | 8 or more active households, and 50% or more of borrow requests answered within 48 hours    | Supported                       | `households-active`, `requests-made`, `requests-answered-48h` |
| V-03 | Day 14       | 4 to 7 active households                                                                    | Inconclusive                    | `households-active`                                           |
| V-04 | Day 14       | 8 or more active households, but fewer than 50% of borrow requests answered within 48 hours | Inconclusive                    | `households-active`, `requests-made`, `requests-answered-48h` |
| V-05 | Day 14       | Fewer than 4 active households, and at least 3 listed                                       | Refuted                         | `households-active`, `households-listing`                     |
| V-06 | Any          | Residents could not open the list on 2 or more checks                                       | Manipulation failed, not a test | `resident-access-failures`                                    |
| V-07 | Day 7 or day 14 | The list's entries cannot be opened or downloaded at the check | Inconclusive | `entries-exported` |
| V-08 | Before the flyer goes up | Sam's test listing and test request do not both work on a second device | Manipulation failed, not a test | `pre-launch-test-result` |

## Manipulation checks {#manipulation-checks}

Did the build reach the user, and did it work? Each check names the verdict row (V-id) that applies when it fails. This section declares no outcome of its own.

1. Can a resident open the list from the flyer's link on a phone, with no account? (outcome V-06)
2. Can Sam list a test tool and request it from a second device before the flyer goes up? (outcome V-08)

## Action per verdict {#actions}

| Verdict             | What the person will do                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Supported           | Ask five active households what they would change, then plan a second building.             |
| Refuted             | Ask ten households why they did not list anything, and write a new hypothesis from scratch. |
| Inconclusive        | Ask the active households what stopped others, then re-test with one change.                |
| Manipulation failed | Fix access and re-run the 14 days.                                                          |

## Scenarios {#scenarios}

- S-1: Given a resident owns a tool she rarely uses, when she lists it, then neighbors can see it on
  the building list.
- S-2: Given a neighbor sees a tool he needs, when he asks to borrow it for a named weekend, then
  the owner sees the request.
- S-3: Given an owner has a waiting request, when she accepts or declines it, then the neighbor sees
  the answer.

## Predictions and stated odds {#predictions}

- P-01: At least 8 households active by day 14 | resolves by: the list's own entries | odds: 45%
- P-02: Fewer than 3 households list anything by day 7 | resolves by: the list's own entries | odds:
  20%

## Review date {#review-date}

2026-09-24. Suggested by the agent; the person decides and creates the calendar event.

## Amendments {#amendments}

None.

## Outcome {#outcome}

Added after the review date. Never edited into the sections above.

- Verdict:
- Learning note (written whatever the verdict):
- Which parts of the signal were self-reported and which automatic:
