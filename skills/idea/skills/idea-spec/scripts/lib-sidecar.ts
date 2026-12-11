// Sidecar files: per-field authorship and confirmation (design principle 2).
import { parse, stringify } from "@std/yaml"
import { duplicateIds, extractFields, hashText, orphanText, sha256 } from "./lib-parse.ts"
import { type Reason, refuse } from "./lib-refusal.ts"

export type Entry = {
  author: "human" | "agent"
  basis: string | null
  source: string | null
  "confirmed-by": string | null
  "confirmed-at": string | null
  sha256: string
}
export type Sidecar = { document: string; fields: Record<string, Entry> }
export type DocKind = "record" | "spec" | "amendment"

/** Fields that need no sidecar entry: boilerplate, or written by scripts. */
export const EXEMPT: Record<DocKind, string[]> = {
  record: ["amendments", "outcome"],
  spec: ["how-to-read", "pin"],
  amendment: [],
}

export function kindOf(path: string): DocKind {
  const name = path.split("/").pop()!
  if (name === "record.md") return "record"
  if (name === "spec.md") return "spec"
  if (/^amendment-\d+\.md$/.test(name)) return "amendment"
  throw new Error(`not a record, spec or amendment file: ${name}`)
}

export const sidecarPath = (docPath: string) => docPath.replace(/\.md$/, ".meta.yaml")

function clean(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (Array.isArray(v)) return v.map(clean)
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]))
  }
  return v
}

export function parseSidecar(raw: string): Sidecar {
  const s = clean(parse(raw)) as Sidecar | null
  if (!s || typeof s !== "object" || !s.fields) {
    return { document: "", fields: {} }
  }
  return s
}

export function readSidecar(docPath: string): Sidecar | null {
  let raw: string
  try {
    raw = Deno.readTextFileSync(sidecarPath(docPath))
  } catch {
    return null
  }
  const s = clean(parse(raw)) as Sidecar | null
  if (!s || typeof s !== "object" || !s.fields) {
    return { document: docPath, fields: {} }
  }
  return s
}

export function writeSidecar(docPath: string, sc: Sidecar): void {
  const header = "# Authorship and confirmation per field. See format-grammar.md.\n"
  Deno.writeTextFileSync(
    sidecarPath(docPath),
    header +
      stringify(sc as unknown as Record<string, unknown>, { lineWidth: 200 }),
  )
}

export type FieldState = "confirmed" | "unconfirmed" | "voided" | "missing"

/**
 * State of every non-exempt field: `missing` (no sidecar entry), `unconfirmed` (entry but nobody
 * confirmed), `voided` (confirmed, but the text changed since), `confirmed`.
 */
export async function fieldStates(
  doc: string,
  sc: Sidecar | null,
  kind: DocKind,
): Promise<Map<string, FieldState>> {
  const out = new Map<string, FieldState>()
  for (const f of extractFields(doc)) {
    if (EXEMPT[kind].includes(f.id)) continue
    const e = sc?.fields[f.id]
    if (!e) {
      out.set(f.id, "missing")
    } else if (!e["confirmed-by"]) {
      out.set(f.id, "unconfirmed")
    } else {
      out.set(
        f.id,
        e.sha256 === (await sha256(hashText(f))) ? "confirmed" : "voided",
      )
    }
  }
  return out
}

/** Reasons for every field that is not confirmed, one per field. */
export async function confirmationReasons(
  doc: string,
  sc: Sidecar | null,
  kind: DocKind,
): Promise<Reason[]> {
  const reasons: Reason[] = duplicateIds(doc).map((id) =>
    refuse(
      "duplicate-id",
      `id ${id} is declared more than once, so a field's confirmation cannot be told from its twin`,
      id,
    )
  )
  if (reasons.length) return reasons
  const live = new Set(extractFields(doc).map((f) => f.id))
  for (const id of Object.keys(sc?.fields ?? {})) {
    if (!live.has(id) && !EXEMPT[kind].includes(id)) {
      reasons.push(
        refuse(
          "sidecar-orphan",
          `${id} has a sidecar entry but no text in the document any more; remove the entry or restore the field`,
          id,
        ),
      )
    }
  }
  for (const o of orphanText(doc)) {
    reasons.push(
      refuse(
        "unanchored-text",
        `text under "${o.heading}" belongs to no field, so nobody can have confirmed it: ${
          o.text.slice(0, 60)
        }`,
        o.heading,
      ),
    )
  }
  for (const [id, state] of await fieldStates(doc, sc, kind)) {
    if (state === "confirmed") continue
    const why = {
      missing: "has no entry in the sidecar, so nobody has been recorded as its author",
      unconfirmed: "has not been confirmed by a named person",
      voided: "was edited after it was confirmed, so the confirmation no longer holds",
    }[state]
    reasons.push(refuse(`field-${state}`, `field ${id} ${why}`, id))
  }
  return reasons
}
