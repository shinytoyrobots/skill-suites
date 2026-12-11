// Derives the effective record (frozen base tag plus ordered amendment tags) and prints the pin.
//   effective-record.ts <record-dir> [--print]
import { parseArgs } from "./lib-args.ts"
import { effectiveRecord, isReason, layout } from "./lib-record.ts"
import { fieldMap } from "./lib-parse.ts"
import { finish, fromReasons, refuse, type Result } from "./lib-refusal.ts"

export function pinText(pin: { base: string; amendments: string[] }): string {
  return `record-pin:\n  base: ${pin.base}\n  amendments: [${pin.amendments.join(", ")}]`
}

export function run(argv: string[]): Result {
  const { pos, flags } = parseArgs(argv, ["print"])
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return fromReasons(eff.reasons)
  if (typeof flags.field === "string") {
    const f = fieldMap(eff.doc).get(flags.field)
    return f
      ? { ok: true, notes: [f.text] }
      : { ok: false, reasons: [refuse("unknown-field", `the record has no field ${flags.field}`)] }
  }
  const out = [pinText(eff.pin)]
  if (flags.print) out.push("", eff.doc)
  return { ok: true, notes: out }
}

if (import.meta.main) finish(run(Deno.args), "effective-record")
