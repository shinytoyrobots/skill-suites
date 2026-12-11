// Starts a draft spec from the effective record, or re-pins an existing spec after an amendment.
//   init-spec.ts <record-dir> [--date YYYY-MM-DD]       new spec from the template
//   init-spec.ts <record-dir> --repin                    move the pin to the current effective record
// New spec: fills metadata, title, pin and the learning sentence (the person's own words, copied).
// Re-pin: sets the pin to the current effective record, raises the revision, and clears every
// confirmation so the person re-reads each field against the amended record. Authorship is kept.
import { join } from "@std/path"
import { stringify } from "@std/yaml"
import { parseArgs, templatePath, today } from "./lib-args.ts"
import {
  body,
  fieldMap,
  frontmatter,
  hashText,
  replaceFieldText,
  setFrontmatter,
  sha256,
} from "./lib-parse.ts"
import { effectiveRecord, isReason, layout } from "./lib-record.ts"
import { type Entry, readSidecar, writeSidecar } from "./lib-sidecar.ts"
import { relPath } from "./lib-git.ts"
import { finish, ok, refuse, type Result } from "./lib-refusal.ts"

const TEMPLATE = templatePath("spec.md")

function withPin(doc: string, pin: { base: string; amendments: string[] }): string {
  const lines = doc.split("\n")
  const end = lines.indexOf("---", 1)
  const start = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith("record-pin:"))
  let stop = start + 1
  while (stop < end && /^\s/.test(lines[stop])) stop++
  const block = stringify({ "record-pin": pin }, { flowLevel: 2 }).trimEnd().split("\n")
  lines.splice(start, stop - start, ...block)
  return lines.join("\n")
}

function pinSection(pin: { base: string; amendments: string[] }, recordPath: string): string {
  return [
    `- **Base:** ${pin.base}`,
    `- **Amendments applied, in order:** ${
      pin.amendments.length ? pin.amendments.join(", ") : "none"
    }`,
    `- **Record path:** ${recordPath}`,
  ].join("\n")
}

export async function run(argv: string[]): Promise<Result> {
  const { pos, flags } = parseArgs(argv, ["repin"])
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  const specPath = join(l.dir, "spec.md")
  const recRel = relPath(l.root, l.recordPath)

  if (flags.repin === true) {
    let doc: string
    try {
      doc = Deno.readTextFileSync(specPath)
    } catch {
      return fail("no-spec", "there is no spec.md to re-pin")
    }
    const revision = Number(frontmatter(doc).revision ?? 1) + 1
    doc = setFrontmatter(doc, "revision", String(revision))
    doc = withPin(doc, eff.pin)
    doc = replaceFieldText(doc, "pin", pinSection(eff.pin, recRel))
    Deno.writeTextFileSync(specPath, doc)
    const sc = readSidecar(specPath)
    if (sc) {
      for (const e of Object.values(sc.fields)) {
        e["confirmed-by"] = null
        e["confirmed-at"] = null
      }
      writeSidecar(specPath, sc)
    }
    return ok([
      `pin moved to ${
        [eff.pin.base, ...eff.pin.amendments].join(" + ")
      }; revision ${revision}; every field needs confirming again`,
    ])
  }

  try {
    Deno.statSync(specPath)
    return fail("exists", "spec.md already exists; revise it, or use --repin after an amendment")
  } catch { /* free */ }
  const recFm = frontmatter(eff.doc)
  const title = /^# (.+)$/m.exec(body(eff.doc))?.[1].trim() ?? l.slug
  const date = typeof flags.date === "string" ? flags.date : today()
  let doc = Deno.readTextFileSync(TEMPLATE)
  doc = setFrontmatter(doc, "slug", l.slug)
  doc = setFrontmatter(doc, "situation", String(recFm.situation))
  doc = setFrontmatter(doc, "generated-on", date)
  doc = withPin(doc, eff.pin)
  doc = doc.replace(/^# Product spec: .*$/m, `# Product spec: ${title}`)
  doc = replaceFieldText(doc, "pin", pinSection(eff.pin, recRel))
  const ls = fieldMap(eff.doc).get("learning-sentence")
  if (ls) doc = replaceFieldText(doc, "learning-sentence", ls.text)
  Deno.writeTextFileSync(specPath, doc)
  const fields: Record<string, Entry> = ls
    ? {
      "learning-sentence": {
        author: "human",
        basis: null,
        source: `record:learning-sentence at ${eff.pin.base}`,
        "confirmed-by": null,
        "confirmed-at": null,
        sha256: await sha256(hashText(ls)),
      },
    }
    : {}
  writeSidecar(specPath, { document: "spec.md", fields })
  return ok([specPath])
}

if (import.meta.main) finish(await run(Deno.args), "init-spec")
