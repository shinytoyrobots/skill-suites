// Fails if frozen sections changed since the freeze tag. Only `amendments` and `outcome` may change.
//   intact.ts <record-dir>
import { join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { duplicateIds, extractFields, frontmatter, replaceFieldText } from "./lib-parse.ts"
import { EXEMPT, parseSidecar, readSidecar, sidecarPath } from "./lib-sidecar.ts"
import { frozenTags, isReason, layout } from "./lib-record.ts"
import { relPath, showAt } from "./lib-git.ts"
import { finish, fromReasons, type Reason, refuse, type Result } from "./lib-refusal.ts"

export function run(argv: string[]): Result {
  const { pos } = parseArgs(argv)
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  const tags = frozenTags(l)
  const tag = tags[tags.length - 1]
  if (!tag) {
    return {
      ok: false,
      reasons: [
        refuse(
          "not-frozen",
          "the record has no frozen tag, so there is nothing to compare with",
        ),
      ],
    }
  }
  const rel = relPath(l.root, l.recordPath)
  const base = showAt(l.root, tag, rel)
  if (base === null) {
    return {
      ok: false,
      reasons: [refuse("tag-unreadable", `cannot read record.md at ${tag}`)],
    }
  }
  const now = Deno.readTextFileSync(l.recordPath)
  const reasons: Reason[] = []

  for (const id of duplicateIds(now)) {
    reasons.push(
      refuse("duplicate-id", `id ${id} is declared more than once`, id),
    )
  }
  const baseFields = new Map(extractFields(base).map((f) => [f.id, f.text]))
  const nowFields = new Map(extractFields(now).map((f) => [f.id, f.text]))
  const exempt = EXEMPT.record
  for (const [id, text] of baseFields) {
    if (exempt.includes(id)) continue
    if (!nowFields.has(id)) {
      reasons.push(
        refuse(
          "frozen-field-removed",
          `field ${id} was removed after the freeze`,
          id,
        ),
      )
    } else if (nowFields.get(id) !== text) {
      reasons.push(
        refuse(
          "frozen-field-changed",
          `field ${id} changed after the freeze; use an amendment`,
          id,
        ),
      )
    }
  }
  for (const id of nowFields.keys()) {
    if (!baseFields.has(id) && !exempt.includes(id)) {
      reasons.push(
        refuse(
          "frozen-field-added",
          `field ${id} was added after the freeze`,
          id,
        ),
      )
    }
  }

  // Frontmatter must match the tag exactly.
  if (JSON.stringify(frontmatter(base)) !== JSON.stringify(frontmatter(now))) {
    reasons.push(
      refuse(
        "frontmatter-changed",
        "the record's frontmatter differs from the frozen version",
      ),
    )
  }

  // Anything outside fields (intro lines, headings) must match once the exempt fields are blanked.
  if (reasons.length === 0) {
    const blank = (doc: string) => {
      let d = doc
      for (const id of exempt) {
        try {
          d = replaceFieldText(d, id, "")
        } catch { /* field absent */ }
      }
      return d.split("\n").map((x) => x.replace(/\s+$/, "")).filter((x) => x !== "").join("\n")
    }
    if (blank(base) !== blank(now)) {
      reasons.push(
        refuse(
          "frozen-text-changed",
          "text outside the amendments and outcome sections changed after the freeze",
        ),
      )
    }
  }

  // Sidecar entries for frozen fields must match the tag.
  const baseSc = showAt(
    l.root,
    tag,
    relPath(l.root, sidecarPath(l.recordPath)),
  )
  const nowSc = readSidecar(l.recordPath)
  if (baseSc !== null) {
    for (const [id, e] of Object.entries(parseSidecar(baseSc).fields)) {
      if (exempt.includes(id)) continue
      if (JSON.stringify(nowSc?.fields[id]) !== JSON.stringify(e)) {
        reasons.push(
          refuse(
            "frozen-sidecar-changed",
            `the authorship or confirmation entry for ${id} changed after the freeze`,
            id,
          ),
        )
      }
    }
  }
  return fromReasons(reasons)
}

export const recordFile = (dir: string) => join(dir, "record.md")

if (import.meta.main) finish(run(Deno.args), "intact")
