---
slug: elm-court-lending
revision: 1
situation: greenfield
record-pin:
  base: frozen-elm-court-lending-v1
  amendments: []
generated-on: 2026-09-04
---

# Product spec: a shared tool list for one apartment building

## How to read this spec {#how-to-read}

This is a self-contained product spec. It says what must be true for the user, in Given, when, then lines, and what the build must record so a later judgment is possible. It names no build tool and needs no other document to be understood.

- Start with the Commander's Intent. When two lines seem to conflict, or a line is silent, the
  intent decides.
- Every item has an id (`SCN-001`, `SCN-001/AC-01`, `MC-01`, `PRH-01`, `NFR-01`, `OI-01`). Ids never
  change.
- Each scenario line has the form: Given a situation, when the user does something, then the user
  can observe a result.
- Open items marked `[blocking]` (written after the id, as `- OI-01: [blocking] ...`) stop hand-off. Non-blocking items are decisions the build may make
  and report.
- A section that does not apply says "Not applicable" and gives the reason.
- Who wrote each field and who confirmed it is kept in `spec.meta.yaml`.

## Commander's Intent {#CI}

- **Purpose:** Neighbors who own tools they rarely use can lend them to neighbors who need them
  once, so nobody buys what they could borrow.
- **Key tasks:** (1) An owner can make a tool visible to the building in under a minute. (2) A
  neighbor can ask for it and get a clear answer. (3) Both sides can arrange the handover without a
  group chat.
- **End state:** A resident who needs a tool for one weekend can find out within two days whether a
  neighbor will lend it.
- **If the plan diverges:** Prioritize the purpose over any particular method.

## Purpose and scope {#purpose-scope}

- **Problem, in the user's situation:** Dana needs a ladder for one Saturday. She does not want to
  buy one, and asking the group chat means writing a message, waiting, and hoping the right person
  sees it. Last time she waited three days and bought one.
- **In scope:** Listing a tool, seeing the building's list, asking to borrow, accepting or
  declining, and arranging pickup. Residents of Elm Court only.
- **Out of scope:** Payment, deposits, damage claims, other buildings, reviews of neighbors.

## Learning sentence {#learning-sentence}

We learned whether neighbors lend tools to each other when it is easy, because at least eight households listed or borrowed something within 14 days.

## Scenarios {#scenarios}

### SCN-001: Listing a tool {#SCN-001}

Serves: CI key task 1.

- SCN-001/AC-01: Given a resident owns a tool she rarely uses, when she gives it a name and a
  one-line description and lists it, then it appears on the building list straight away with her
  first name.
- SCN-001/AC-02: Given a resident has listed a tool, when she no longer wants to lend it, then she
  can remove it and it disappears from the list.

### SCN-002: Asking to borrow {#SCN-002}

Serves: CI key task 2.

- SCN-002/AC-01: Given a neighbor sees a tool he needs, when he asks to borrow it for a named
  weekend, then the owner sees the request and the neighbor sees it marked as waiting for an answer.
- SCN-002/AC-02: Given a neighbor has a waiting request, when he opens the list again, then his
  request still shows as waiting.

### SCN-003: Answering a request {#SCN-003}

Serves: CI key tasks 2 and 3.

- SCN-003/AC-01: Given an owner has a waiting request, when she accepts it, then the neighbor sees
  it marked accepted with her apartment number.
- SCN-003/AC-02: Given an owner has a waiting request, when she declines it, then the neighbor sees
  it marked declined, with no reason required.

### SCN-004: Opening an empty list {#SCN-004}

Serves: build-side.

- SCN-004/AC-01: Given the list has no tools yet, when a resident opens it, then she sees a short note that nothing is listed yet and how to list a tool.

## Measurement criteria {#measurement}

### MC-01: Listings {#MC-01}

- **Goal (user, in plain words):** A resident can tell whether her building is using the list.
- **Signal (what is observable):** A household lists a tool.
- **Recorded:** `households-listing` — one entry per listing, with the household, the time, and
  whether it was later removed.
- **Trigger:** A resident lists a tool.
- **Response measure (a test that can pass or fail):** In a test run of 5 listings from 3 households
  with 1 removal, there are exactly 5 entries, 3 distinct households, and 1 marked removed.
- **Serves:** V-01, V-03, V-05
- **Baseline:** none: new
- **Done gate:** This criterion is verified before the build is called finished and before the
  review window opens.
- **Stored:** In the list's own records, readable by the building organizer.
- **Read window:** Day 7 and day 14 after the flyer goes up.
- **Read by:** Sam Rivera.

### MC-02: Borrow requests and answers {#MC-02}

- **Goal (user, in plain words):** A neighbor who asks for a tool gets an answer without chasing.
- **Signal (what is observable):** A request is made, then accepted or declined.
- **Recorded:** `requests-made`, `requests-answered-48h`, `households-active` — one entry per
  request with the requesting household, the time made, and the time and result of the answer.
- **Trigger:** A neighbor asks to borrow a tool; an owner answers.
- **Response measure (a test that can pass or fail):** In a test run of 6 requests, with 4 answered
  inside 48 hours and 2 not, the records show 6 requests and 4 answered inside 48 hours.
- **Serves:** V-02, V-03, V-04, V-05
- **Baseline:** none: new
- **Done gate:** This criterion is verified before the build is called finished and before the
  review window opens.
- **Stored:** In the list's own records, readable by the building organizer.
- **Read window:** Day 7 and day 14 after the flyer goes up.
- **Read by:** Sam Rivera.

### MC-03: Failed visits {#MC-03}

- **Goal (user, in plain words):** A resident who follows the flyer's link can open the list.
- **Signal (what is observable):** A resident tries to open the list and either sees it or does not.
- **Recorded:** `resident-access-failures` — one entry per visit that did not show the list, with
  the time and the device type.
- **Trigger:** A visit to the list's address that does not show the list.
- **Response measure (a test that can pass or fail):** In a test run of 10 visits where 2 are made
  to fail, there are exactly 2 failure entries.
- **Serves:** V-06
- **Baseline:** none: new
- **Done gate:** This criterion is verified before the build is called finished and before the
  review window opens.
- **Stored:** In the list's own records, readable by the building organizer.
- **Read window:** Daily for 14 days.
- **Read by:** Sam Rivera.

### MC-04: Reading the records {#MC-04}

- **Goal (user, in plain words):** The organizer can see what the building did, so a verdict is not a guess.
- **Signal (what is observable):** The organizer opens or downloads the list's entries.
- **Recorded:** `entries-exported` — one entry each time the organizer opens or downloads the full set of entries, with the time and whether every entry was included.
- **Trigger:** The organizer opens or downloads the entries.
- **Response measure (a test that can pass or fail):** In a test run with 12 entries in the list, a download contains exactly 12 entries and the export entry says all were included.
- **Serves:** V-07
- **Baseline:** none: new
- **Done gate:** This criterion is verified before the build is called finished and before the review window opens.
- **Stored:** In the list's own records, readable by the building organizer.
- **Read window:** Day 7 and day 14 after the flyer goes up.
- **Read by:** Sam Rivera.

### MC-05: Pre-launch test {#MC-05}

- **Goal (user, in plain words):** The first resident to follow the flyer finds a list that works.
- **Signal (what is observable):** A test listing and a test request, made on a second device, both complete.
- **Recorded:** `pre-launch-test-result` — one entry for the test listing and one for the test request, each marked as a test and with pass or fail.
- **Trigger:** The organizer makes a test listing and a test request before the flyer goes up.
- **Response measure (a test that can pass or fail):** After one test listing and one test request, there are exactly 2 entries marked as tests, and test entries are left out of every household count.
- **Serves:** V-08
- **Baseline:** none: new
- **Done gate:** This criterion is verified before the build is called finished and before the review window opens.
- **Stored:** In the list's own records, readable by the building organizer.
- **Read window:** Once, before the flyer goes up.
- **Read by:** Sam Rivera.

## Prohibitions {#prohibitions}

- PRH-01: The list must never show a resident's apartment number to anyone who has not been accepted
  for a borrow by that resident.
- PRH-02: The list must never be readable by anyone who does not have the flyer's link.

## Non-functional requirements {#nfr}

- NFR-01: The list opens and shows tools within 3 seconds on a phone over a mobile connection.

## Real consumers {#consumers}

Sam Rivera, the building organizer, reads the records at day 7 and day 14. No other system reads the result.

## Open items {#open-items}

- OI-01: [non-blocking] How long a request stays waiting before it is shown as expired. The build
  may choose a value and report it.

### Settled {#settled}

- (none yet)

## Traceability {#traceability}

Every scenario, criterion, measurement criterion, prohibition and non-functional requirement traces to a field in the record, or is marked build-side with who approved it.

| Spec id       | Comes from                                   | Approved by (build-side only) |
| ------------- | -------------------------------------------- | ----------------------------- |
| SCN-001       | record `scenarios` S-1                       |                               |
| SCN-001/AC-01 | record `scenarios` S-1                       |                               |
| SCN-001/AC-02 | build-side                                   | Sam Rivera, 2026-09-04        |
| SCN-002       | record `scenarios` S-2                       |                               |
| SCN-002/AC-01 | record `scenarios` S-2                       |                               |
| SCN-002/AC-02 | build-side                                   | Sam Rivera, 2026-09-04        |
| SCN-003       | record `scenarios` S-3                       |                               |
| SCN-003/AC-01 | record `scenarios` S-3                       |                               |
| SCN-003/AC-02 | record `scenarios` S-3                       |                               |
| SCN-004 | build-side | Sam Rivera, 2026-09-04 |
| SCN-004/AC-01 | build-side | Sam Rivera, 2026-09-04 |
| MC-01         | record `verdict-rule` V-01, V-03, V-05       |                               |
| MC-02         | record `verdict-rule` V-02, V-03, V-04, V-05 |                               |
| MC-03         | record `verdict-rule` V-06                   |                               |
| MC-04 | record `verdict-rule` V-07 | |
| MC-05 | record `verdict-rule` V-08 | |
| PRH-01 | build-side | Sam Rivera, 2026-09-04 |
| PRH-02 | build-side | Sam Rivera, 2026-09-04 |
| NFR-01 | build-side | Sam Rivera, 2026-09-04 |

## Effective record {#pin}

- **Base:** frozen-elm-court-lending-v1
- **Amendments applied, in order:** none
- **Record path:** records/2026-09-01-elm-court-lending/record.md

## Hand-off sheet {#handoff}

- **Target repo:** new
- **Deploy branch:** main
- **New or existing:** new
- **Stack:** the builder's choice
- **Approved:** see `spec.approval.yaml` (written by the approval script, never by hand)
- **Product facts**
  - **Reversibility:** Easy to undo. Nothing is shared outside the building and the list can be
    taken down.
  - **Approximate number of users:** 40 households
  - **Sensitive data handled:** yes (first names and apartment numbers)
