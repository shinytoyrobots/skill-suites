// Reading a spec: scenarios, criteria, measurement criteria, traceability, open items.
import { extractFields, type Field, fieldMap, statement } from "./lib-parse.ts"

export const REQUIRED_SECTIONS = [
  "how-to-read",
  "CI",
  "purpose-scope",
  "learning-sentence",
  "scenarios",
  "measurement",
  "prohibitions",
  "nfr",
  "consumers",
  "open-items",
  "traceability",
  "pin",
  "handoff",
]

export const MC_LABELS = [
  "Goal",
  "Signal",
  "Recorded",
  "Trigger",
  "Response measure",
  "Serves",
  "Baseline",
  "Done gate",
  "Stored",
  "Read window",
  "Read by",
] as const

export type Scenario = {
  id: string
  serves: string | null
  criteria: { id: string; text: string }[]
}
export type MC = { id: string; labels: Map<string, string> }
export type TraceRow = { id: string; source: string; approver: string }
export type OpenItem = { id: string; blocking: boolean | null; text: string }

export function scenarios(spec: string): Scenario[] {
  const fields = extractFields(spec)
  // A heading field is emitted after the bullet fields under it, so collect scenarios first.
  const out: Scenario[] = fields.filter((f) => /^SCN-\d+$/.test(f.id)).map((
    f,
  ) => ({
    id: f.id,
    serves: /^Serves:\s*(.+)$/m.exec(f.text)?.[1].replace(/\.$/, "") ?? null,
    criteria: [],
  }))
  for (const f of fields) {
    if (/^SCN-\d+\/AC-\d+$/.test(f.id)) {
      out.find((s) => s.id === f.id.split("/")[0])?.criteria.push({
        id: f.id,
        text: statement(f),
      })
    }
  }
  return out
}

/** Measurement criteria with their `- **Label:** value` lines. */
export function measurementCriteria(spec: string): MC[] {
  return extractFields(spec).filter((f) => /^MC-\d+$/.test(f.id)).map((f) => {
    const labels = new Map<string, string>()
    let cur: string | null = null
    // A value may be hard-wrapped onto indented continuation lines.
    for (const line of f.text.split("\n")) {
      const m = /^- \*\*([^*:]+?)(?: \([^)]*\))?:\*\*\s*(.*)$/.exec(line)
      if (m) {
        cur = m[1].trim()
        labels.set(cur, m[2].trim())
      } else if (cur && /^\s+\S/.test(line)) {
        labels.set(cur, `${labels.get(cur)} ${line.trim()}`.trim())
      } else cur = null
    }
    return { id: f.id, labels }
  })
}

export function traceRows(spec: string): TraceRow[] {
  const f = fieldMap(spec).get("traceability")
  if (!f) return []
  const rows: TraceRow[] = []
  for (const line of f.text.split("\n")) {
    if (!line.startsWith("|")) continue
    const c = line.split("|").slice(1, -1).map((x) => x.trim())
    if (/^[A-Z]+-\d+(\/[A-Z]+-\d+)?$/.test(c[0] ?? "")) {
      rows.push({ id: c[0], source: c[1] ?? "", approver: c[2] ?? "" })
    }
  }
  return rows
}

export function openItems(spec: string): OpenItem[] {
  return extractFields(spec).filter((f) => /^OI-\d+$/.test(f.id)).map((f) => {
    const s = statement(f)
    const m = /^\[(non-blocking|blocking)\]\s*(.*)$/.exec(s)
    return {
      id: f.id,
      blocking: m ? m[1] === "blocking" : null,
      text: m ? m[2] : s,
    }
  })
}

/** Number of key tasks named in the Commander's Intent, counted from `(1)`, `(2)` markers. */
export function keyTaskCount(spec: string): number {
  const ci: Field | undefined = fieldMap(spec).get("CI")
  // The bullet may be hard-wrapped, so read up to the next bullet.
  const block = /\*\*Key tasks:\*\*([\s\S]*?)(?=\n- \*\*|$)/.exec(ci?.text ?? "")?.[1] ??
    ""
  return (block.match(/\(\d+\)/g) ?? []).length
}
