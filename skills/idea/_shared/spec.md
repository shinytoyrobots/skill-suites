---
slug: <<fill: same slug as the record>>
revision: 1
situation: <<fill: greenfield | feature | pivot>>
record-pin:
  base: <<fill: frozen-<slug>-v<N>>>
  amendments: []
generated-on: <<fill: YYYY-MM-DD>>
---

# Product spec: <<fill: title>>

## How to read this spec {#how-to-read}
This is a self-contained product spec. It says what must be true for the user, in Given, when, then lines, and what the build must record so a later judgment is possible. It names no build tool and needs no other document to be understood.

- Start with the Commander's Intent. When two lines seem to conflict, or a line is silent, the intent decides.
- Every item has an id (`SCN-001`, `SCN-001/AC-01`, `MC-01`, `PRH-01`, `NFR-01`, `OI-01`). Ids never change.
- Each scenario line has the form: Given a situation, when the user does something, then the user can observe a result.
- Open items marked `[blocking]` (written after the id, as `- OI-01: [blocking] ...`) stop hand-off. Non-blocking items are decisions the build may make and report.
- A section that does not apply says "Not applicable" and gives the reason.
- Who wrote each field and who confirmed it is kept in `spec.meta.yaml`.

## Commander's Intent {#CI}
- **Purpose:** <<fill: why this matters to the user, beyond the work itself>>
- **Key tasks:** <<fill: two or three conditions that must be true for the user for this to succeed>>
- **End state:** <<fill: what is true for the user when it is done, as a changed condition>>
- **If the plan diverges:** Prioritize the purpose over any particular method.

## Purpose and scope {#purpose-scope}
- **Problem, in the user's situation:** <<fill: one specific story of why the status quo fails>>
- **In scope:** <<fill: value>>
- **Out of scope:** <<fill: value>>

## Learning sentence {#learning-sentence}
<<fill: copied from the record>>

## Scenarios {#scenarios}

### SCN-001: <<fill: title>> {#SCN-001}
Serves: CI key task <<fill: n>>. <!-- or `Serves: build-side`, with a build-side traceability row naming who approved it -->
- SCN-001/AC-01: Given <<fill: value>>, when <<fill: value>>, then <<fill: value>>.

## Measurement criteria {#measurement}
<!-- What the build must record so the record's verdict rule can be computed. No developer or tester appears as an actor. -->

### MC-01: <<fill: title>> {#MC-01}
- **Goal (user, in plain words):** <<fill: value>>
- **Signal (what is observable):** <<fill: value>>
- **Recorded:** `<<fill: quantity>>` — <<fill: what is written down>>
- **Trigger:** <<fill: what causes one entry to be written>>
- **Response measure (a test that can pass or fail):** <<fill: value>>
- **Serves:** <<fill: V-01, ...>>
- **Baseline:** <<fill: value before launch and where it was read, or "none: new">>
- **Done gate:** This criterion is verified before the build is called finished and before the review window opens.
- **Stored:** <<fill: where>>
- **Read window:** <<fill: when it is read>>
- **Read by:** <<fill: who>>

## Prohibitions {#prohibitions}
- PRH-01: <<fill: what must never happen, in terms the user or owner could observe>>

## Non-functional requirements {#nfr}
- NFR-01: <<fill: a precise target, or "Not applicable: reason">>

## Real consumers {#consumers}
<!-- Who or what touches the result outside the build (people, other systems, scheduled jobs, exports). -->
<<fill: value>>

## Open items {#open-items}
- OI-01: [blocking] <<fill: a question the build cannot guess>>

### Settled {#settled}
- (none yet)

## Traceability {#traceability}
Every scenario, criterion, measurement criterion, prohibition and non-functional requirement traces to a field in the record, or is marked build-side with who approved it.

| Spec id | Comes from | Approved by (build-side only) |
|---|---|---|
| SCN-001 | record `scenarios` S-1 | |

## Effective record {#pin}
- **Base:** <<fill: frozen tag>>
- **Amendments applied, in order:** <<fill: tags, or "none">>
- **Record path:** <<fill: value>>

## Hand-off sheet {#handoff}
- **Target repo:** <<fill: value>>
- **Deploy branch:** <<fill: value>>
- **New or existing:** <<fill: value>>
- **Stack:** <<fill: value>>
- **Approved:** see `spec.approval.yaml` (written by the approval script, never by hand)
- **Product facts**
  - **Reversibility:** <<fill: how easily the change can be undone>>
  - **Approximate number of users:** <<fill: value>>
  - **Sensitive data handled:** <<fill: yes (what) / no>>
