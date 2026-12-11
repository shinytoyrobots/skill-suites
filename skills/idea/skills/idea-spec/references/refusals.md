# Refusal codes in plain words

Scripts print `REFUSED <code> [where]: <reason>`. Tell the person what is wrong and what happens next. Never
paste the raw line. Use the plain phrase with the technical name in parentheses.

| Code | Say |
|---|---|
| `blank` | A part of the record is still empty (an unfilled blank). The line number is not useful to the person: find the section it is in and name that. |
| `field-absent`, `field-empty` | The record has no text yet for this section. Ask the next question for it. |
| `field-unconfirmed` | You have not yet said yes to this wording (confirmation). Read it back and ask. |
| `field-voided` | This text changed after you approved it, so the approval no longer counts. Read it back and ask again. |
| `field-missing` (a field that exists but has no recorded author) and `field-absent` (a section that does not exist) | Nobody is recorded as the author of this text. Re-save it with `field.ts set`. |
| `situation-missing`, `situation-invalid` | The record does not yet say whether this is a new idea, a feature, or a change of direction. Ask what exists today. |
| `situation-block-missing`, `situation-block-unmarked` | The questions for this starting situation are unanswered, or another situation's block is not marked not-applicable. |
| `rival-missing` | A rival or a null explanation is blank. Ask the rival or null question. |
| `verdict-row-incomplete`, `verdict-row-no-quantity` | A result row has an empty part, or does not name the numbers it needs, so nobody could check it was recorded. |
| `missing-data-no-outcome`, `manipulation-check-no-outcome` | This section must point at the result row (V-id) that applies, instead of stating a result of its own. |
| `scenario-grammar` | A scenario is not one Given, when, then line. Read it back and ask for a one-line version. |
| `prediction-no-odds`, `prediction-no-source` | A prediction needs the person's own odds and where the answer will be read. |
| `unanchored-text` | There is text in the file that is not part of any field, so nobody can have approved it. Find it and either remove it or move it into a field. |
| `duplicate-id` | Two sections share a name; remove one. |
| `not-draft` | This record is already frozen. Changes now go through an amendment. |
| `not-a-git-repo` | This folder is not a repository, so there is nowhere to keep the record. Offer to make it one (`init-product.ts`); nothing was created. |
| `inside-another-repo` | This folder sits inside a different repository, so the record would be saved there. Ask the person to start from the product's own folder, or to say they want a separate repository here. |
| `no-remote` | This repository has no GitHub remote named origin yet, so the freeze cannot be published. The person adds the private repository; nothing was changed. |
| `tag-exists`, `remote-unreachable`, `push-failed` | The freeze could not be published to the remote. Nothing was kept; the record is still a draft. Say what failed and offer to retry. |
| `frozen-field-changed` | A frozen section was edited. It must be an amendment instead. |
| `old-text-mismatch` | The old text in the amendment is not the field's current text. Show the current text and re-save. |
| `change-unanchored` | A change block is missing its anchor, so it cannot have been confirmed. |
| `amendment-number-out-of-sequence` | The next amendment number is different; use it. |
| `record-frozen`, `amendment-approved` | This record or amendment is fixed. Changes go through an amendment. |
| `write-refused` | The text would have changed something other than the field being written (for example it contained a heading). Nothing was written; ask for the text again without it. |
