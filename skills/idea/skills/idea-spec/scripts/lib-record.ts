// Record, amendment and effective-record logic shared by the scripts.
import { join } from "@std/path"
import {
  body,
  COMMENT,
  extractFields,
  fieldMap,
  frontmatter,
  normalize,
  replaceFieldText,
} from "./lib-parse.ts"
import { git, relPath, repoRoot, showAt, tagsMatching } from "./lib-git.ts"
import { type Reason, refuse } from "./lib-refusal.ts"

export type VerdictRow = { id: string; cells: string[]; quantities: string[] }

/** Rows of the verdict table whose first cell is a V- id. Quantities are backticked names. */
export function verdictRows(recordDoc: string): VerdictRow[] {
  const field = fieldMap(recordDoc).get("verdict-rule")
  if (!field) return []
  const rows: VerdictRow[] = []
  for (const line of field.text.split("\n")) {
    if (!line.startsWith("|")) continue
    const cells = line.split("|").slice(1, -1).map((c) => c.trim())
    if (!/^V-\d+$/.test(cells[0] ?? "")) continue
    const quantities = (cells[cells.length - 1].match(/`([^`]+)`/g) ?? []).map((
      q,
    ) => q.slice(1, -1))
    rows.push({ id: cells[0], cells, quantities })
  }
  return rows
}

export type Change = {
  block: string
  field: string | null
  old: string | null
  new: string | null
}

export type Located = Change & { anchored: boolean }

/**
 * The executable changes of an amendment, read only from the text of each anchored `change-n`
 * field, so that what runs is exactly what was hashed and confirmed. A `### Change n` heading
 * without its anchor is reported with `anchored: false` and no content.
 */
export function parseChanges(amendmentDoc: string): Located[] {
  const changes: Located[] = []
  const fields = new Map(extractFields(amendmentDoc).map((f) => [f.id, f]))
  const blocks = body(amendmentDoc).replace(COMMENT, "").split(
    /^### (?=Change \d+)/m,
  ).slice(1)
  for (const b of blocks) {
    const block = /^Change (\d+)/.exec(b)![1]
    const f = fields.get(`change-${block}`)
    if (!f) {
      changes.push({
        block,
        field: null,
        old: null,
        new: null,
        anchored: false,
      })
      continue
    }
    const field = /\*\*Field:\*\*\s*`([^`]+)`/.exec(f.text)?.[1] ?? null
    const old = /```old\n([\s\S]*?)\n```/.exec(f.text)?.[1] ?? null
    const nw = /```new\n([\s\S]*?)\n```/.exec(f.text)?.[1] ?? null
    changes.push({ block, field, old, new: nw, anchored: true })
  }
  return changes
}

/**
 * Applies each amendment's changes in order. Refuses when a change names a field that does not
 * exist or when its old text differs from the field's current text.
 */
export function applyAmendments(
  baseDoc: string,
  amendments: { tag: string; doc: string }[],
): { doc: string; reasons: Reason[] } {
  let doc = baseDoc
  const reasons: Reason[] = []
  for (const a of amendments) {
    for (const c of parseChanges(a.doc)) {
      const where = `${a.tag} change ${c.block}`
      if (!c.field || c.old === null || c.new === null) {
        reasons.push(
          refuse(
            "amendment-malformed",
            "a change needs a field, an old block and a new block",
            where,
          ),
        )
        continue
      }
      const cur = fieldMap(doc).get(c.field)
      if (!cur) {
        reasons.push(
          refuse(
            "amendment-unknown-field",
            `the record has no field ${c.field}`,
            where,
          ),
        )
        continue
      }
      if (normalize(c.old) !== cur.text) {
        reasons.push(refuse(
          "old-text-mismatch",
          `the old text for ${c.field} is not the field's current text`,
          where,
        ))
        continue
      }
      if (normalize(c.new) === "" || /<<fill/.test(c.new)) {
        reasons.push(
          refuse(
            "amendment-new-text-blank",
            `the new text for ${c.field} is blank`,
            where,
          ),
        )
        continue
      }
      doc = replaceFieldText(doc, c.field, normalize(c.new))
    }
  }
  return { doc, reasons }
}

export type Layout = {
  dir: string
  root: string // git repo root
  recordPath: string
  slug: string
  slugFromDir: string
}

export function dirSlug(dir: string): string {
  return dir.replace(/\/$/, "").split("/").pop()!.replace(
    /^\d{4}-\d{2}-\d{2}-/,
    "",
  )
}

export function layout(dir: string): Layout | Reason {
  const abs = Deno.realPathSync(dir)
  const recordPath = join(abs, "record.md")
  let doc: string
  try {
    doc = Deno.readTextFileSync(recordPath)
  } catch {
    return refuse("no-record", `no record.md in ${dir}`)
  }
  const root = repoRoot(abs)
  if (!root) {
    return refuse("not-a-git-repo", `${dir} is not inside a git repository`)
  }
  const slug = String(frontmatter(doc).slug ?? "")
  if (!slug || /<<fill/.test(slug)) {
    return refuse("slug-missing", "the record has no slug")
  }
  return { dir: abs, root, recordPath, slug, slugFromDir: dirSlug(abs) }
}

export const isReason = (x: Layout | Reason): x is Reason => "code" in x

export const frozenTagRe = (slug: string) => new RegExp(`^frozen-${escape(slug)}-v(\\d+)$`)
export const amendTagRe = (slug: string) => new RegExp(`^amendment-${escape(slug)}-(\\d+)$`)
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function frozenTags(l: Layout): string[] {
  return tagsMatching(l.root, `frozen-${l.slug}-v*`)
    .filter((t) => frozenTagRe(l.slug).test(t))
    .sort((a, b) => num(a, frozenTagRe(l.slug)) - num(b, frozenTagRe(l.slug)))
}

export function amendmentTags(l: Layout): string[] {
  return tagsMatching(l.root, `amendment-${l.slug}-*`)
    .filter((t) => amendTagRe(l.slug).test(t))
    .sort((a, b) => num(a, amendTagRe(l.slug)) - num(b, amendTagRe(l.slug)))
}

const num = (t: string, re: RegExp) => Number(re.exec(t)![1])

/**
 * Compares this checkout's frozen and amendment tags for the record with the remote's. The remote is
 * authoritative: a tag it has that this checkout lacks, a local tag it never received, or a tag that
 * points at a different commit all refuse, because the local list cannot be trusted to be complete.
 */
export function reconcileTags(l: Layout, remote: string): Reason[] {
  const r = git(l.root, [
    "ls-remote",
    "--tags",
    remote,
    `refs/tags/frozen-${l.slug}-v*`,
    `refs/tags/amendment-${l.slug}-*`,
  ])
  if (!r.ok) {
    return [
      refuse(
        "remote-unreachable",
        `cannot read tags from ${remote}, so the record's tags cannot be verified (use --offline to skip this check knowingly)`,
      ),
    ]
  }
  const remoteTags = new Map<string, string>()
  for (const line of r.out.split("\n").filter(Boolean)) {
    const [sha, ref] = line.split(/\s+/)
    const peeled = ref.endsWith("^{}")
    const name = ref.replace(/^refs\/tags\//, "").replace(/\^\{\}$/, "")
    // The ls-remote globs also match longer slugs (`amendment-<slug>-extra-1`); keep only this record's tags.
    if (!frozenTagRe(l.slug).test(name) && !amendTagRe(l.slug).test(name)) continue
    if (peeled || !remoteTags.has(name)) remoteTags.set(name, sha)
  }
  const reasons: Reason[] = []
  const locals = new Set([...frozenTags(l), ...amendmentTags(l)])
  for (const [name, sha] of remoteTags) {
    if (!locals.has(name)) {
      reasons.push(
        refuse(
          "remote-tag-not-fetched",
          `${remote} has ${name}, which this checkout lacks; fetch tags, then re-derive and re-approve if it is an amendment`,
          name,
        ),
      )
    } else if (git(l.root, ["rev-parse", `${name}^{commit}`]).out !== sha) {
      reasons.push(
        refuse(
          "tag-diverged",
          `${name} points at a different commit locally than on ${remote}`,
          name,
        ),
      )
    }
  }
  for (const name of locals) {
    if (!remoteTags.has(name)) {
      reasons.push(refuse("tag-not-published", `${name} exists locally but not on ${remote}`, name))
    }
  }
  return reasons
}

export type Effective = {
  doc: string
  pin: { base: string; amendments: string[] }
  reasons: Reason[]
}

/** The effective record: the frozen base at its tag plus every amendment tag, in order. */
export function effectiveRecord(
  l: Layout,
  tags?: { base: string; amendments: string[] },
): Effective {
  const frozen = frozenTags(l)
  const base = tags?.base ?? frozen[frozen.length - 1]
  const amends = tags?.amendments ?? amendmentTags(l)
  if (!base) {
    return {
      doc: "",
      pin: { base: "", amendments: [] },
      reasons: [refuse("not-frozen", "the record has no frozen tag yet")],
    }
  }
  const recPath = relPath(l.root, l.recordPath)
  const baseDoc = showAt(l.root, base, recPath)
  if (baseDoc === null) {
    return {
      doc: "",
      pin: { base, amendments: amends },
      reasons: [
        refuse("tag-unreadable", `cannot read record.md at tag ${base}`),
      ],
    }
  }
  const docs: { tag: string; doc: string }[] = []
  const reasons: Reason[] = []
  for (const t of amends) {
    const n = amendTagRe(l.slug).exec(t)?.[1]
    const d = n ? showAt(l.root, t, relPath(l.root, join(l.dir, `amendment-${n}.md`))) : null
    if (d === null) {
      reasons.push(
        refuse(
          "tag-unreadable",
          `cannot read the amendment file at tag ${t}`,
          t,
        ),
      )
    } else docs.push({ tag: t, doc: d })
  }
  const applied = applyAmendments(baseDoc, docs)
  return {
    doc: applied.doc,
    pin: { base, amendments: amends },
    reasons: [...reasons, ...applied.reasons],
  }
}

export { git }
