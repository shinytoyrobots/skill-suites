// Field extraction per format-grammar.md. Every script reads documents through
// this file, so the grammar lives in exactly one place.
import { parse as parseYaml } from "@std/yaml"

export type Field = { id: string; kind: "heading" | "bullet"; text: string; label?: string }

const HEADING = /^(#{1,6}) .*?\{#([A-Za-z0-9-]+)\}\s*$/
const ANY_HEADING = /^#{1,6} /
const BULLET = /^- ([A-Z]+-\d+(?:\/[A-Z]+-\d+)?):/
export const COMMENT = /<!--[\s\S]*?-->/g

export function normalize(text: string): string {
  return text
    .replace(COMMENT, "")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "")
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  )
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** The body text of the document, without frontmatter. */
export function body(doc: string): string {
  const lines = doc.split("\n")
  if (lines[0] !== "---") return doc
  const end = lines.indexOf("---", 1)
  return end < 0 ? doc : lines.slice(end + 1).join("\n")
}

export function frontmatter(doc: string): Record<string, unknown> {
  const lines = doc.split("\n")
  if (lines[0] !== "---") return {}
  const end = lines.indexOf("---", 1)
  if (end < 0) return {}
  const raw = lines.slice(1, end).join("\n")
  const parsed = parseYaml(raw.replace(/<<fill[^>]*>>/g, "null")) as
    | Record<string, unknown>
    | null
  return dates(parsed ?? {}) as Record<string, unknown>
}

function dates(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (Array.isArray(v)) return v.map(dates)
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dates(x)]))
  }
  return v
}

/** Sets one top-level frontmatter scalar by editing its line; adds it if absent. */
export function setFrontmatter(
  doc: string,
  key: string,
  value: string,
): string {
  const lines = doc.split("\n")
  const end = lines.indexOf("---", 1)
  const re = new RegExp(`^${key}:(\\s*)(.*?)(\\s+#.*)?$`)
  for (let i = 1; i < end; i++) {
    const m = re.exec(lines[i])
    if (m) {
      lines[i] = `${key}: ${value}${m[3] ?? ""}`
      return lines.join("\n")
    }
  }
  lines.splice(end, 0, `${key}: ${value}`)
  return lines.join("\n")
}

/**
 * Fields in document order. Containers (empty after bullets and comments) are omitted. Bullet
 * fields (`- ID: ...`) are found anywhere, including under an unanchored heading, so a declared
 * item can never fall outside the checks. Text under an unanchored heading belongs to no field.
 */
export function extractFields(doc: string): Field[] {
  const lines = body(doc).replace(COMMENT, "").split("\n")
  const fields: Field[] = []
  let ctx: { id: string; own: string[]; label: string } | null = null
  const close = () => {
    if (!ctx) return
    const text = normalize(ctx.own.join("\n"))
    if (text !== "") fields.push({ id: ctx.id, kind: "heading", text, label: ctx.label })
    ctx = null
  }
  let fenced = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith("```")) fenced = !fenced
    if (!fenced && ANY_HEADING.test(line)) {
      close()
      const h = HEADING.exec(line)
      ctx = h ? { id: h[2], own: [], label: labelOf(line) } : null
      continue
    }
    const b = fenced ? null : BULLET.exec(line)
    if (b) {
      const item = [line]
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1])) {
        item.push(lines[++i])
      }
      fields.push({
        id: b[1],
        kind: "bullet",
        text: normalize(item.join("\n")),
      })
      continue
    }
    ctx?.own.push(line)
  }
  close()
  return fields
}

/**
 * Substantive text that sits where no field covers it: before the first heading, or under any
 * unanchored heading. Only the first H1 (the document title) and the paragraph under it are
 * boilerplate and ignored.
 */
export function orphanText(doc: string): { heading: string; text: string }[] {
  const lines = body(doc).replace(COMMENT, "").split("\n")
  const out: { heading: string; text: string }[] = []
  let cur: { heading: string; own: string[] } | null = {
    heading: "(text before the first heading)",
    own: [],
  }
  let titleSeen = false
  const close = () => {
    const text = cur ? normalize(cur.own.join("\n")) : ""
    if (cur && text !== "") out.push({ heading: cur.heading, text })
    cur = null
  }
  let fenced = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith("```")) fenced = !fenced
    if (!fenced && ANY_HEADING.test(line)) {
      close()
      const isTitle = /^# /.test(line) && !titleSeen
      if (isTitle) titleSeen = true
      cur = !isTitle && !HEADING.test(line) ? { heading: line, own: [] } : null
      continue
    }
    if (!fenced && BULLET.test(line)) {
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1])) i++
      continue
    }
    cur?.own.push(line)
  }
  close()
  return out
}

const heading_label = /^#{1,6} (.*?)\s*\{#[A-Za-z0-9-]+\}\s*$/
const labelOf = (line: string) => heading_label.exec(line)?.[1] ?? ""

/** Scenario and measurement headings carry meaning in their titles, so the title is hashed too. */
export const TITLED = /^(SCN|MC)-\d+$/

/** The text that a confirmation covers: the field's text, plus the title for titled items. */
export function hashText(f: Field): string {
  return f.kind === "heading" && TITLED.test(f.id) ? `${f.label ?? ""}\n${f.text}` : f.text
}

export function fieldMap(doc: string): Map<string, Field> {
  return new Map(extractFields(doc).map((f) => [f.id, f]))
}

/** All ids the document declares, including containers (headings with no text of their own). */
export function declaredIds(doc: string): Set<string> {
  const ids = new Set<string>()
  let fenced = false
  for (const l of body(doc).replace(COMMENT, "").split("\n")) {
    if (l.startsWith("```")) fenced = !fenced
    if (fenced) continue
    const h = HEADING.exec(l)
    if (h) ids.add(h[2])
    const b = BULLET.exec(l)
    if (b) ids.add(b[1])
  }
  return ids
}

/** Bullet text without its `- ID:` lead. */
export function statement(field: Field): string {
  return field.text.replace(/^- [A-Z]+-\d+(?:\/[A-Z]+-\d+)?:\s*/, "").replace(
    /\n\s+/g,
    " ",
  ).trim()
}

/** How many times each id is declared (anchored headings and `- ID:` bullets; fences and comments skipped). */
export function idOccurrences(doc: string): Map<string, number> {
  const seen = new Map<string, number>()
  let fenced = false
  for (const l of body(doc).replace(COMMENT, "").split("\n")) {
    if (l.startsWith("```")) fenced = !fenced
    if (fenced) continue
    const id = HEADING.exec(l)?.[2] ?? BULLET.exec(l)?.[1]
    if (id) seen.set(id, (seen.get(id) ?? 0) + 1)
  }
  return seen
}

export function duplicateIds(doc: string): string[] {
  return [...idOccurrences(doc)].filter(([, n]) => n > 1).map(([id]) => id)
}

/** Every run of whitespace, line breaks included, becomes one space. */
export const one = (s: string) => s.replace(/\s+/g, " ").trim()

/**
 * The value after `**<name>:**` in a field's text, including indented continuation lines, as one
 * line. The label may carry a parenthesized hint before its colon, or any text.
 * Empty when the label is absent.
 */
export function label(text: string, name: string): string {
  const m = new RegExp(
    `\\*\\*${name.replace(/[()]/g, "\\$&")}[^*]*:\\*\\*[ \\t]*([^\\n]*(?:\\n {2,}[^\\n]*)*)`,
  ).exec(text)
  return m ? one(m[1]) : ""
}

/**
 * The strict reading, for checks that must not pick the wrong label: the name matches exactly
 * (every character literal), with at most a parenthesized hint before the colon, so `In scope`
 * never finds `In scope later`. Null when the label is absent, so an empty value can be told from
 * a missing one.
 */
export function labelValue(text: string, name: string, hint = true): string | null {
  const m = labelBlock(name, hint).exec(text)
  return m ? one(m[2]) : null
}

/**
 * Matches one whole `**<name>:** value` item, with its bullet marker and indented continuation
 * lines: group 1 is the item, group 2 the value. Same strict name rule as `labelValue`.
 */
export function labelBlock(name: string, hint = true): RegExp {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(
    `((?:^[ \\t]*[-*] )?\\*\\*${literal}${
      hint ? "(?: \\([^)]*\\))?" : ""
    }:\\*\\*[ \\t]*([^\\n]*(?:\\n {2,}[^\\n]*)*))`,
    "m",
  )
}

export const BLANK = /<<fill/

export function blanks(doc: string): number[] {
  return doc.split("\n").flatMap((l, i) => (BLANK.test(l) ? [i + 1] : []))
}

/**
 * Replaces the text of a field with new text. Heading fields keep their heading and their bullet
 * fields; bullet fields keep their dash and id.
 */
export function replaceFieldText(
  doc: string,
  id: string,
  newText: string,
): string {
  const lines = doc.split("\n")
  const start = lines.findIndex((l) => {
    const h = HEADING.exec(l)
    return (h && h[2] === id) || (l.startsWith(`- ${id}:`))
  })
  if (start < 0) throw new Error(`no field ${id}`)
  if (lines[start].startsWith("- ")) {
    let end = start + 1
    while (end < lines.length && /^\s{2,}\S/.test(lines[end])) end++
    lines.splice(start, end - start, ...newText.split("\n"))
    return lines.join("\n")
  }
  let end = start + 1
  const keep: string[] = []
  let fenced = false
  while (end < lines.length && (fenced || !ANY_HEADING.test(lines[end]))) {
    if (lines[end].startsWith("```")) fenced = !fenced
    if (BULLET.test(lines[end]) && !fenced) {
      keep.push(lines[end])
      end++
      while (end < lines.length && /^\s{2,}\S/.test(lines[end])) {
        keep.push(lines[end++])
      }
      continue
    }
    end++
  }
  lines.splice(
    start + 1,
    end - start - 1,
    "",
    ...newText.split("\n"),
    "",
    ...keep,
  )
  return lines.join("\n")
}
