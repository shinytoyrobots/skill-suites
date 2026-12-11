// Is the record complete and confirmed? Exits non-zero with a named reason per gap.
//   check-record.ts <record-dir | record.md>
import { dirname, join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { BLANK, blanks, declaredIds, fieldMap, frontmatter } from "./lib-parse.ts"
import { confirmationReasons, readSidecar } from "./lib-sidecar.ts"
import { verdictRows } from "./lib-record.ts"
import { finish, fromReasons, type Reason, refuse, type Result } from "./lib-refusal.ts"

const REQUIRED = [
  "learning-sentence",
  "claim",
  "kill-condition",
  "rivals",
  "measurement-rule",
  "verdict-rule",
  "manipulation-checks",
  "actions",
  "review-date",
]
const CONTAINERS = ["scenarios", "predictions"]
const MEASUREMENT_ROWS = [
  "Eligible population",
  "What counts as success",
  "Measurement window",
  "Calculation",
  "Minimum evidence",
  "Missing data",
  "Named source",
]
const SITUATIONS = ["greenfield", "feature", "pivot"]

export async function checkRecord(recordPath: string): Promise<Result> {
  const doc = Deno.readTextFileSync(recordPath)
  const reasons: Reason[] = []
  const fm = frontmatter(doc)
  const fields = fieldMap(doc)

  const situation = String(fm.situation ?? "")
  if (!SITUATIONS.includes(situation)) {
    reasons.push(
      refuse(
        "situation-missing",
        "situation must be greenfield, feature or pivot; the first question is what exists today",
        "situation",
      ),
    )
  }
  for (const k of ["slug", "created"]) {
    if (!fm[k] || BLANK.test(String(fm[k]))) {
      reasons.push(
        refuse("frontmatter-missing", `frontmatter ${k} is blank`, k),
      )
    }
  }

  for (const line of blanks(doc)) {
    reasons.push(
      refuse("blank", "an unfilled template blank is left", `line ${line}`),
    )
  }

  for (const id of REQUIRED) {
    const f = fields.get(id)
    if (!f) {
      reasons.push(
        refuse("field-absent", `the record has no ${id} section`, id),
      )
    } else if (f.text.trim() === "") {
      reasons.push(refuse("field-empty", `${id} is empty`, id))
    }
  }

  const declared = declaredIds(doc)
  for (const id of CONTAINERS) {
    if (!declared.has(id)) {
      reasons.push(
        refuse("field-absent", `the record has no ${id} section`, id),
      )
    }
  }

  // Rival and null must both be present.
  const rivals = fields.get("rivals")?.text ?? ""
  for (const label of ["Rival", "Null"]) {
    const m = new RegExp(`\\*\\*${label}:\\*\\*[ \\t]*(.*)`).exec(rivals)
    if (!m || m[1].trim() === "") {
      reasons.push(
        refuse(
          "rival-missing",
          `the ${label.toLowerCase()} hypothesis is blank`,
          "rivals",
        ),
      )
    }
  }

  // Situation details: the matching block has content, the others say Not applicable with a reason.
  if (SITUATIONS.includes(situation)) {
    for (const s of SITUATIONS) {
      const f = fields.get(`sit-${s}`)
      if (!f) {
        reasons.push(
          refuse(
            "field-absent",
            `the record has no sit-${s} block`,
            `sit-${s}`,
          ),
        )
        continue
      }
      const na = /^Not applicable:\s*\S/.test(f.text)
      if (s === situation && /^Not applicable/.test(f.text)) {
        reasons.push(
          refuse(
            "situation-block-missing",
            `situation is ${situation}, but its block says Not applicable`,
            `sit-${s}`,
          ),
        )
      } else if (s !== situation && !na) {
        reasons.push(
          refuse(
            "situation-block-unmarked",
            `the ${s} block must say "Not applicable: <reason>"`,
            `sit-${s}`,
          ),
        )
      }
    }
  }

  // Measurement rule rows.
  const mr = fields.get("measurement-rule")?.text ?? ""
  for (const row of MEASUREMENT_ROWS) {
    const m = new RegExp(`^\\|\\s*${row}\\s*\\|(.*)\\|\\s*$`, "m").exec(mr)
    if (!m || m[1].trim() === "") {
      reasons.push(
        refuse(
          "measurement-row-missing",
          `measurement rule has no entry for "${row}"`,
          "measurement-rule",
        ),
      )
    }
  }

  // Verdict rule: every row complete, and every other section defers to V rows.
  const rows = verdictRows(doc)
  const vids = new Set(rows.map((r) => r.id))
  if (fields.has("verdict-rule") && rows.length === 0) {
    reasons.push(
      refuse(
        "verdict-rule-empty",
        "the verdict rule has no V- rows",
        "verdict-rule",
      ),
    )
  }
  for (const r of rows) {
    if (r.cells.some((c) => c === "")) {
      reasons.push(
        refuse("verdict-row-incomplete", `${r.id} has an empty cell`, r.id),
      )
    } else if (r.quantities.length === 0) {
      reasons.push(
        refuse(
          "verdict-row-no-quantity",
          `${r.id} names no quantity in backticks, so nothing can be checked as recorded`,
          r.id,
        ),
      )
    }
  }
  const cites = (text: string) => text.match(/V-\d+/g) ?? []
  const missingData = /^\|\s*Missing data\s*\|(.*)\|\s*$/m.exec(mr)?.[1] ?? ""
  if (!cites(missingData).some((v) => vids.has(v))) {
    reasons.push(
      refuse(
        "missing-data-no-outcome",
        "the Missing data entry must cite the V- row that applies",
        "measurement-rule",
      ),
    )
  }
  const manip = fields.get("manipulation-checks")?.text ?? ""
  const checks = manip.split("\n").filter((l) => /^\d+\.\s/.test(l))
  if (fields.has("manipulation-checks") && checks.length === 0) {
    reasons.push(
      refuse(
        "manipulation-checks-empty",
        "no manipulation check is listed",
        "manipulation-checks",
      ),
    )
  }
  for (const c of checks) {
    if (!cites(c).some((v) => vids.has(v))) {
      reasons.push(
        refuse(
          "manipulation-check-no-outcome",
          `a manipulation check cites no existing V- row: ${c.slice(0, 60)}`,
          "manipulation-checks",
        ),
      )
    }
  }
  if (/\bverdict is\b/i.test(manip)) {
    reasons.push(
      refuse(
        "outcome-declared-outside-verdict-rule",
        "manipulation checks declare an outcome; they must cite V- rows instead",
        "manipulation-checks",
      ),
    )
  }

  // Scenarios and predictions are bullet items.
  const scn = [...fields.values()].filter((f) => /^S-\d+$/.test(f.id))
  if (scn.length === 0) {
    reasons.push(
      refuse(
        "scenarios-missing",
        "the record has no S- scenario lines",
        "scenarios",
      ),
    )
  }
  for (const s of scn) {
    if (
      !/Given .+, when .+, then .+\.$/.test(
        s.text.replace(/^- S-\d+:\s*/, "").replace(/\n\s+/g, " "),
      )
    ) {
      reasons.push(
        refuse(
          "scenario-grammar",
          `${s.id} is not one Given, when, then line`,
          s.id,
        ),
      )
    }
  }
  const preds = [...fields.values()].filter((f) => /^P-\d+$/.test(f.id))
  if (preds.length === 0) {
    reasons.push(
      refuse(
        "predictions-missing",
        "the record has no P- prediction lines with stated odds",
        "predictions",
      ),
    )
  }
  for (const p of preds) {
    if (!/\|\s*resolves by:\s*\S/.test(p.text)) {
      reasons.push(
        refuse(
          "prediction-no-source",
          `${p.id} names no resolution source`,
          p.id,
        ),
      )
    }
    if (!/\|\s*odds:\s*\d{1,3}%/.test(p.text)) {
      reasons.push(
        refuse(
          "prediction-no-odds",
          `${p.id} has no stated odds like "odds: 40%"`,
          p.id,
        ),
      )
    }
  }

  // Confirmation of every non-exempt field.
  reasons.push(
    ...await confirmationReasons(doc, readSidecar(recordPath), "record"),
  )
  return fromReasons(reasons)
}

export const recordPathOf = (arg: string) => arg.endsWith(".md") ? arg : join(arg, "record.md")

if (import.meta.main) {
  const { pos } = parseArgs(Deno.args)
  if (!pos[0]) {
    console.error("REFUSED usage: check-record.ts <record-dir | record.md>")
    Deno.exit(2)
  }
  finish(
    await checkRecord(recordPathOf(pos[0])),
    `check-record ${dirname(recordPathOf(pos[0]))}`,
  )
}
