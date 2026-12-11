// Starts a draft amendment to a frozen record from the template.
//   init-amendment.ts <record-dir> --number <n> [--date YYYY-MM-DD]
// Fills the metadata and title, creates an empty sidecar, and leaves `why`, `change-1` and
// `spec-effect` for field.ts and change.ts. One amendment changes one field; change several fields
// with several amendments, in order.
import { join } from "@std/path"
import { parseArgs, templatePath, today } from "./lib-args.ts"
import { body, setFrontmatter } from "./lib-parse.ts"
import { amendmentTags, effectiveRecord, frozenTags, isReason, layout } from "./lib-record.ts"
import { finish, ok, refuse, type Result } from "./lib-refusal.ts"

const TEMPLATE = templatePath("amendment.md")

export function run(argv: string[]): Result {
  const { pos, flags } = parseArgs(argv)
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  if (frozenTags(l).length === 0) {
    return fail("not-frozen", "the record is not frozen; edit it directly instead")
  }
  const n = Number(flags.number)
  const next = amendmentTags(l).length + 1
  if (!Number.isInteger(n) || n !== next) {
    return fail("amendment-number-out-of-sequence", `the next amendment is ${next}`)
  }
  const path = join(l.dir, `amendment-${n}.md`)
  try {
    Deno.statSync(path)
    return fail("exists", `amendment-${n}.md already exists; continue it instead of starting over`)
  } catch { /* free */ }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  const recordDoc = Deno.readTextFileSync(l.recordPath)
  const title = /^# (.+)$/m.exec(body(recordDoc))?.[1].trim() ?? l.slug
  const date = typeof flags.date === "string" ? flags.date : today()

  let doc = Deno.readTextFileSync(TEMPLATE)
  doc = setFrontmatter(doc, "slug", l.slug)
  doc = setFrontmatter(doc, "number", String(n))
  doc = setFrontmatter(doc, "amends", [eff.pin.base, ...eff.pin.amendments].join(", "))
  doc = setFrontmatter(doc, "created", date)
  doc = doc.replace(/^# Amendment .*$/m, `# Amendment ${n} to: ${title}`)
  doc = doc.replace("`amendment-<<fill: n>>.meta.yaml`", `\`amendment-${n}.meta.yaml\``)
  Deno.writeTextFileSync(path, doc)
  Deno.writeTextFileSync(
    path.replace(/\.md$/, ".meta.yaml"),
    `document: amendment-${n}.md\nfields: {}\n`,
  )
  return ok([path])
}

if (import.meta.main) finish(run(Deno.args), "init-amendment")
