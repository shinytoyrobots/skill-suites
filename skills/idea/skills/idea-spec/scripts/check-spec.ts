// Is the spec well-formed, traceable, confirmed and measurable? One named reason per gap.
//   check-spec.ts <record-dir> [--handoff]
// With --handoff, blocking open items also refuse. Approval and conversion always use --handoff.
import { join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { BLANK, blanks, declaredIds, fieldMap, frontmatter } from "./lib-parse.ts"
import { confirmationReasons, readSidecar } from "./lib-sidecar.ts"
import { effectiveRecord, isReason, layout, reconcileTags, verdictRows } from "./lib-record.ts"
import {
  keyTaskCount,
  MC_LABELS,
  measurementCriteria,
  openItems,
  REQUIRED_SECTIONS,
  scenarios,
  traceRows,
} from "./lib-spec.ts"
import { finish, fromReasons, type Reason, refuse, type Result } from "./lib-refusal.ts"

const HANDOFF_LABELS = [
  "Target repo",
  "Deploy branch",
  "New or existing",
  "Stack",
  "Reversibility",
  "Approximate number of users",
  "Sensitive data handled",
]

export async function checkSpec(
  dir: string,
  opts: { handoff: boolean; offline?: boolean; remote?: string },
): Promise<Result> {
  const l = layout(dir)
  if (isReason(l)) return { ok: false, reasons: [l] }
  const specPath = join(l.dir, "spec.md")
  let spec: string
  try {
    spec = Deno.readTextFileSync(specPath)
  } catch {
    return { ok: false, reasons: [refuse("no-spec", `no spec.md in ${dir}`)] }
  }
  const reasons: Reason[] = []
  const add = (code: string, message: string, where?: string) =>
    reasons.push(refuse(code, message, where))
  const fm = frontmatter(spec)
  const fields = fieldMap(spec)
  const declared = declaredIds(spec)

  for (const line of blanks(spec)) {
    add("blank", "an unfilled template blank is left", `line ${line}`)
  }

  // Required sections, and "Not applicable" always carries a reason.
  for (const id of REQUIRED_SECTIONS) {
    if (!declared.has(id)) {
      add("section-missing", `the spec has no ${id} section`, id)
    }
  }
  for (const f of fields.values()) {
    if (
      f.kind === "heading" && /^Not applicable\b/.test(f.text) &&
      !/^Not applicable:\s*\S/.test(f.text)
    ) {
      add(
        "not-applicable-no-reason",
        `${f.id} says Not applicable without a reason`,
        f.id,
      )
    }
  }
  const purpose = fields.get("purpose-scope")?.text ?? ""
  if (!/\*\*Problem, in the user's situation:\*\*[ \t]*\S/.test(purpose)) {
    add(
      "problem-missing",
      "purpose and scope has no problem stated in the user's situation",
      "purpose-scope",
    )
  }

  // Effective record: pin, situation, verdict rows, source ids.
  if (opts.handoff && !opts.offline) reasons.push(...reconcileTags(l, opts.remote ?? "origin"))
  const eff = effectiveRecord(l)
  if (eff.reasons.length) {
    reasons.push(...eff.reasons)
  } else {
    const pin = fm["record-pin"] as
      | { base?: string; amendments?: string[] }
      | undefined
    const have = pin?.amendments ?? []
    if (!pin?.base || BLANK.test(pin.base)) {
      add("pin-missing", "the spec has no record-pin base tag", "pin")
    } else if (pin.base !== eff.pin.base) {
      add(
        "pin-stale",
        `the spec is pinned to ${pin.base} but the latest frozen record is ${eff.pin.base}`,
        "pin",
      )
    }
    const missing = eff.pin.amendments.filter((t) => !have.includes(t))
    if (missing.length) {
      add(
        "pin-stale",
        `an approved amendment is not in the spec's pin: ${
          missing.join(", ")
        }. Re-derive the spec against the new effective record and re-approve it`,
        "pin",
      )
    }
    const extra = have.filter((t) => !eff.pin.amendments.includes(t))
    if (extra.length) {
      add(
        "pin-unknown-tag",
        `the spec's pin names amendments that do not exist: ${extra.join(", ")}`,
        "pin",
      )
    }
    if (
      !missing.length && !extra.length &&
      JSON.stringify(have) !== JSON.stringify(eff.pin.amendments)
    ) {
      add(
        "pin-order",
        "the pin lists amendments in a different order than their tags",
        "pin",
      )
    }
    const pinText = fields.get("pin")?.text ?? ""
    for (const t of [eff.pin.base, ...eff.pin.amendments]) {
      if (!pinText.includes(t)) {
        add(
          "pin-section-mismatch",
          `the Effective record section does not name ${t}`,
          "pin",
        )
      }
    }

    const recFm = frontmatter(eff.doc)
    if (String(recFm.situation) !== String(fm.situation)) {
      add(
        "situation-mismatch",
        `the spec says situation ${fm.situation}; the record says ${recFm.situation}`,
      )
    }

    const rows = verdictRows(eff.doc)
    const mcs = measurementCriteria(spec)
    const recIds = new Set([...declaredIds(eff.doc), ...rows.map((r) => r.id)])

    // Verdict-to-measurement coverage.
    for (const r of rows) {
      const serving = mcs.filter((m) =>
        (m.labels.get("Serves") ?? "").match(/V-\d+/g)?.includes(r.id)
      )
      if (serving.length === 0) {
        add(
          "verdict-uncovered",
          `no measurement criterion serves verdict ${r.id}, so the outcome cannot be computed`,
          r.id,
        )
        continue
      }
      for (const q of r.quantities) {
        if (
          !serving.some((m) => (m.labels.get("Recorded") ?? "").includes(`\`${q}\``))
        ) {
          add(
            "quantity-not-recorded",
            `verdict ${r.id} needs \`${q}\`, but no measurement criterion serving it records it`,
            r.id,
          )
        }
      }
    }
    for (const m of mcs) {
      for (const v of (m.labels.get("Serves") ?? "").match(/V-\d+/g) ?? []) {
        if (!rows.some((r) => r.id === v)) {
          add(
            "serves-unknown-verdict",
            `${m.id} serves ${v}, which the record does not have`,
            m.id,
          )
        }
      }
    }

    // Traceability.
    const trace = traceRows(spec)
    const need = [
      ...scenarios(spec).flatMap((s) => [s.id, ...s.criteria.map((c) => c.id)]),
      ...mcs.map((m) => m.id),
      ...[...fields.keys()].filter((k) => /^(PRH|NFR)-\d+$/.test(k)),
    ]
    for (const id of need) {
      const row = trace.find((t) => t.id === id)
      if (!row) {
        add("trace-missing", `${id} has no traceability row`, id)
      } else if (/^build-side/i.test(row.source)) {
        if (
          !/\S/.test(row.approver) || !/\d{4}-\d{2}-\d{2}/.test(row.approver)
        ) {
          add(
            "build-side-no-approver",
            `${id} is build-side but names no approver and date`,
            id,
          )
        }
      } else {
        const tokens = row.source.match(/[A-Za-z][A-Za-z0-9-]*(?:-\d+)?/g) ??
          []
        const ids = row.source.match(/\b[A-Z]+-\d+\b/g) ?? []
        for (const u of ids) {
          if (!recIds.has(u)) {
            add(
              "trace-unknown-source",
              `${id} traces to ${u}, which the record does not have`,
              id,
            )
          }
        }
        if (!tokens.some((t) => recIds.has(t))) {
          add(
            "trace-no-source",
            `${id} names no field or item that exists in the record`,
            id,
          )
        }
      }
    }
    for (const t of trace) {
      if (!need.includes(t.id)) {
        add(
          "trace-unknown-id",
          `the traceability table lists ${t.id}, which is not in the spec`,
          t.id,
        )
      }
    }
  }

  // Scenarios.
  const scs = scenarios(spec)
  if (scs.length === 0) {
    add("no-scenarios", "the spec has no scenarios", "scenarios")
  }
  const tasks = keyTaskCount(spec)
  const trace = traceRows(spec)
  for (const s of scs) {
    if (s.criteria.length === 0) {
      add("scenario-no-criteria", `${s.id} has no acceptance criteria`, s.id)
    }
    if (!s.serves) {
      add("serves-missing", `${s.id} has no Serves line`, s.id)
    } else if (/^build-side$/i.test(s.serves)) {
      const row = trace.find((t) => t.id === s.id)
      if (!row || !/^build-side/i.test(row.source)) {
        add(
          "serves-build-side-untraced",
          `${s.id} says Serves: build-side, but its traceability row does not`,
          s.id,
        )
      }
    } else {
      const ns = (/^CI key tasks? (.+)$/.exec(s.serves)?.[1].match(/\d+/g) ?? []).map(
        Number,
      )
      if (ns.length === 0) {
        add(
          "serves-invalid",
          `${s.id}: Serves must be "CI key task <n>" or "build-side"`,
          s.id,
        )
      }
      for (const n of ns) {
        if (n < 1 || n > tasks) {
          add(
            "serves-unknown-task",
            `${s.id} serves key task ${n}, but the intent names ${tasks}`,
            s.id,
          )
        }
      }
    }
  }

  // Measurement criteria completeness.
  const mcs = measurementCriteria(spec)
  if (mcs.length === 0) {
    add(
      "no-measurement",
      "the spec has no measurement criteria",
      "measurement",
    )
  }
  for (const m of mcs) {
    for (const label of MC_LABELS) {
      const v = m.labels.get(label)
      if (v === undefined || v === "") {
        add("mc-field-missing", `${m.id} has no "${label}" line`, m.id)
      }
    }
    if (!/`[^`]+`/.test(m.labels.get("Recorded") ?? "")) {
      add(
        "mc-no-quantity",
        `${m.id}: Recorded must name the quantity in backticks`,
        m.id,
      )
    }
  }

  // Handoff sheet.
  const hand = fields.get("handoff")?.text ?? ""
  for (const label of HANDOFF_LABELS) {
    if (!new RegExp(`\\*\\*${label}:\\*\\*[ \\t]*\\S`).test(hand)) {
      add(
        "handoff-incomplete",
        `the hand-off sheet has no value for ${label}`,
        "handoff",
      )
    }
  }

  // Open items.
  for (const oi of openItems(spec)) {
    if (oi.blocking === null) {
      add(
        "open-item-unmarked",
        `${oi.id} is not marked [blocking] or [non-blocking]`,
        oi.id,
      )
    } else if (oi.blocking && opts.handoff) {
      add(
        "blocking-open-item",
        `${oi.id} is blocking, so the spec cannot be handed off: ${oi.text.slice(0, 80)}`,
        oi.id,
      )
    }
  }

  reasons.push(
    ...await confirmationReasons(spec, readSidecar(specPath), "spec"),
  )
  return fromReasons(reasons)
}

if (import.meta.main) {
  const { pos, flags } = parseArgs(Deno.args, ["handoff", "offline"])
  finish(
    await checkSpec(pos[0] ?? ".", {
      handoff: flags.handoff === true,
      offline: flags.offline === true,
      remote: typeof flags.remote === "string" ? flags.remote : undefined,
    }),
    "check-spec",
  )
}
