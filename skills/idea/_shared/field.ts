// Writes one field's text verbatim and records who wrote it, so no one edits a record by hand.
//   field.ts set    <doc.md> <field-id> --author human|agent [--basis b] [--source s] [--under <container-id>]  < text
//   field.ts remove <doc.md> <field-id>
//   field.ts show   <doc.md> <field-id>
//   field.ts section <doc.md> <new-id> --title T --level N --after <id>     (adds an empty section)
//   field.ts retitle <doc.md> <id> --title T                                  (changes a heading's label only)
// The text comes from standard input and is stored exactly as given. `set` resets confirmation:
// the field is unconfirmed until sidecar.ts confirm is run after the person has read it back.
// A new bullet item (an id like P-02 or S-3) needs --under to say which section it joins.
import { parseArgs } from "./lib-args.ts"
import {
  declaredIds,
  duplicateIds,
  extractFields,
  fieldMap,
  frontmatter,
  hashText,
  normalize,
  orphanText,
  replaceFieldText,
  sha256,
  TITLED,
} from "./lib-parse.ts"
import {
  type Entry,
  EXEMPT,
  kindOf,
  readSidecar,
  type Sidecar,
  writeSidecar,
} from "./lib-sidecar.ts"
import { finish, ok, refuse, type Result } from "./lib-refusal.ts"

const BULLET_ID = /^[A-Z]+-\d+(\/[A-Z]+-\d+)?$/

/** Ids like SCN-001 and MC-01 are headings in a spec; the same shape is a bullet item elsewhere. */
const isHeadingId = (doc: string, id: string) =>
  doc.split("\n").some((l) => /^#{1,6} /.test(l) && l.trimEnd().endsWith(`{#${id}}`))
const isBulletId = (doc: string, id: string) => BULLET_ID.test(id) && !isHeadingId(doc, id)

export async function run(argv: string[], stdin: () => Promise<string>): Promise<Result> {
  const { pos, flags } = parseArgs(argv)
  const [cmd, docPath, id] = pos
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  if (!cmd || !docPath || !id) {
    return fail("usage", "field.ts <set|remove|show> <doc.md> <field-id>")
  }
  kindOf(docPath)
  let doc = Deno.readTextFileSync(docPath)
  const dups = duplicateIds(doc)
  if (dups.length) return fail("duplicate-id", `id ${dups[0]} is declared more than once`)
  if (cmd !== "show") {
    const kind = kindOf(docPath)
    const status = frontmatter(doc).status
    if (kind === "record" && status === "frozen" && !EXEMPT.record.includes(id)) {
      return fail("record-frozen", `this record is frozen; ${id} can only change by amendment`)
    }
    if (kind === "amendment" && status === "approved") {
      return fail("amendment-approved", "this amendment is already approved and cannot be edited")
    }
  }
  const sc: Sidecar = readSidecar(docPath) ??
    { document: docPath.split("/").pop()!, fields: {} }

  if (cmd === "show") {
    const f = fieldMap(doc).get(id)
    return f ? ok([f.text]) : fail("unknown-field", `no field ${id}`)
  }

  if (cmd === "remove") {
    if (!isBulletId(doc, id)) {
      return fail("not-removable", "only bullet items (like P-02) can be removed")
    }
    const f = fieldMap(doc).get(id)
    if (!f) return fail("unknown-field", `no field ${id}`)
    const beforeDoc = doc
    doc = replaceFieldText(doc, id, "\u0000")
    doc = doc.split("\n").filter((l) => l !== "\u0000").join("\n")
    const bad = unexpectedChange(beforeDoc, doc, id, null)
    if (bad) return fail("write-refused", bad)
    Deno.writeTextFileSync(docPath, doc)
    delete sc.fields[id]
    writeSidecar(docPath, sc)
    return ok()
  }

  if ((cmd === "retitle" || cmd === "section") && !TITLED.test(id)) {
    return fail(
      "title-not-editable",
      "only scenario (SCN-n) and measurement (MC-n) titles can be set; other headings are fixed by the template",
    )
  }
  if (cmd === "section") return section(docPath, doc, id, flags)
  if (cmd === "retitle") {
    const title = flags.title
    if (typeof title !== "string" || title.trim() === "" || /[\n\r]|\{#/.test(title)) {
      return fail("title-required", "--title must be one plain line")
    }
    const lines = doc.split("\n")
    const at = lines.findIndex((l) => /^#{1,6} /.test(l) && l.trimEnd().endsWith(`{#${id}}`))
    if (at < 0) return fail("unknown-section", `no section ${id}`)
    const level = /^(#+)/.exec(lines[at])![1]
    lines[at] = `${level} ${title.trim()} {#${id}}`
    Deno.writeTextFileSync(docPath, lines.join("\n"))
    return ok()
  }
  if (cmd !== "set") return fail("usage", `unknown command ${cmd}`)
  const author = flags.author
  if (author !== "human" && author !== "agent") {
    return fail("author-required", "--author must be human or agent")
  }
  if (author === "agent" && !["sourced", "inferred", "guessed"].includes(String(flags.basis))) {
    return fail("basis-required", "agent text needs --basis sourced|inferred|guessed")
  }
  const text = normalize(await stdin())
  if (text === "") return fail("text-empty", "no text given on standard input")

  const before = doc
  const existing = fieldMap(doc).get(id)
  if (isBulletId(doc, id)) {
    if (!text.startsWith(`- ${id}:`)) {
      return fail("bullet-shape", `an item's text must start with "- ${id}:"`)
    }
    if (existing) {
      doc = replaceFieldText(doc, id, text)
    } else {
      const under = flags.under
      if (typeof under !== "string") {
        return fail("under-required", `${id} is new; say which section it joins with --under`)
      }
      if (!isHeadingId(doc, under)) return fail("unknown-section", `no section ${under}`)
      doc = appendBullet(doc, under, text)
    }
  } else {
    // An empty section (a container) has no field yet, but it is declared and can be filled.
    if (!existing && !declaredIds(doc).has(id)) {
      return fail("unknown-field", `the document has no field ${id}`)
    }
    doc = replaceFieldText(doc, id, text)
  }
  // Validate the candidate before anything is written: the text must round-trip as one field, no id
  // may be duplicated, and no other field or stray text may change.
  const bad = unexpectedChange(before, doc, id, text)
  if (bad) return fail("write-refused", bad)
  Deno.writeTextFileSync(docPath, doc)
  const stored = extractFields(doc).find((f) => f.id === id)!
  const e: Entry = {
    author,
    basis: author === "agent" ? String(flags.basis) : null,
    source: typeof flags.source === "string" ? flags.source : null,
    "confirmed-by": null,
    "confirmed-at": null,
    sha256: await sha256(hashText(stored)),
  }
  sc.fields[id] = e
  writeSidecar(docPath, sc)
  return ok()
}

/**
 * Adds an empty, anchored section after another section's block, so that `set` can fill it.
 *   field.ts section <doc> <new-id> --title "Title" --level 3 --after <existing-id>
 */
function section(
  docPath: string,
  doc: string,
  id: string,
  flags: Record<string, string | true>,
): Result {
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  const title = flags.title
  const level = Number(flags.level)
  const after = flags.after
  if (!/^[A-Za-z0-9-]+$/.test(id)) {
    return fail("id-invalid", "a section id uses letters, digits and hyphens")
  }
  if (typeof title !== "string" || title.trim() === "" || /[\n\r]|\{#/.test(title)) {
    return fail("title-required", "--title must be one plain line")
  }
  if (!Number.isInteger(level) || level < 2 || level > 4) {
    return fail("level-invalid", "--level must be 2, 3 or 4")
  }
  if (typeof after !== "string") {
    return fail("after-required", "--after must name the section it follows")
  }
  if (declaredIds(doc).has(id)) return fail("duplicate-id", `${id} already exists`)
  const lines = doc.split("\n")
  const start = lines.findIndex((l) => l.endsWith(`{#${after}}`) && /^#{1,6} /.test(l))
  if (start < 0) return fail("unknown-section", `no section ${after}`)
  let at = start + 1
  let fenced = false
  for (; at < lines.length; at++) {
    if (lines[at].startsWith("```")) fenced = !fenced
    const h = !fenced && /^(#{1,6}) /.exec(lines[at])
    if (h && h[1].length <= level) break
  }
  while (at > start + 1 && lines[at - 1].trim() === "") at--
  lines.splice(at, 0, "", `${"#".repeat(level)} ${title.trim()} {#${id}}`, "")
  Deno.writeTextFileSync(docPath, lines.join("\n"))
  return ok()
}

/** Why a candidate document is not an acceptable result of changing only `id`, or null if it is. */
function unexpectedChange(
  before: string,
  candidate: string,
  id: string,
  expected: string | null,
): string | null {
  const was = new Map(extractFields(before).map((f) => [f.id, f.text]))
  const dups = duplicateIds(candidate)
  if (dups.length) return `the text would declare ${dups[0]} more than once; nothing was written`
  const now = new Map(extractFields(candidate).map((f) => [f.id, f.text]))
  if (expected !== null && now.get(id) !== expected) {
    return `the text of ${id} would not be stored exactly as given (does it contain a heading or an item id?); nothing was written`
  }
  if (expected === null && now.has(id)) return `${id} would still exist; nothing was written`
  for (const [k, v] of was) {
    if (k !== id && now.get(k) !== v) {
      return `changing ${id} would also change ${k}; nothing was written`
    }
  }
  for (const k of now.keys()) {
    if (k !== id && !was.has(k)) return `changing ${id} would add ${k}; nothing was written`
  }
  if (orphanText(candidate).length > orphanText(before).length) {
    return "the text would add content outside any field; nothing was written"
  }
  return null
}

/** Adds a bullet at the end of the named section, after its last bullet or its text. */
function appendBullet(doc: string, container: string, bullet: string): string {
  const lines = doc.split("\n")
  const start = lines.findIndex((l) => l.endsWith(`{#${container}}`) && /^#{1,6} /.test(l))
  if (start < 0) throw new Error(`no section ${container}`)
  let end = start + 1
  while (end < lines.length && !/^#{1,6} /.test(lines[end])) end++
  let at = end
  while (at > start + 1 && lines[at - 1].trim() === "") at--
  lines.splice(at, 0, ...bullet.split("\n"))
  return lines.join("\n")
}

if (import.meta.main) {
  finish(await run(Deno.args, () => new Response(Deno.stdin.readable).text()), "field")
}
