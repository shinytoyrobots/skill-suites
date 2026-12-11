// Records authorship and confirmation for fields, so no one computes a hash by hand.
//
//   sidecar.ts write   <doc.md> <field-id...> --author human|agent [--basis b] [--source s]
//   sidecar.ts confirm <doc.md> <field-id...|--all> --by "Name" [--at YYYY-MM-DD]
//   sidecar.ts status  <doc.md>
//   sidecar.ts rehash  <doc.md>        (test fixtures only: rebinds every entry to current text)
import { parseArgs, today } from "./lib-args.ts"
import { duplicateIds, fieldMap, hashText, sha256 } from "./lib-parse.ts"
import {
  type Entry,
  EXEMPT,
  fieldStates,
  kindOf,
  readSidecar,
  type Sidecar,
  writeSidecar,
} from "./lib-sidecar.ts"
import { finish, ok, type Reason, refuse, type Result } from "./lib-refusal.ts"

export async function run(argv: string[]): Promise<Result> {
  const { pos, flags } = parseArgs(argv, ["all"])
  const [cmd, docPath, ...ids] = pos
  if (!cmd || !docPath) {
    return {
      ok: false,
      reasons: [
        refuse(
          "usage",
          "sidecar.ts <write|confirm|status|rehash> <doc.md> ...",
        ),
      ],
    }
  }
  const doc = Deno.readTextFileSync(docPath)
  const kind = kindOf(docPath)
  const dups = duplicateIds(doc)
  if (dups.length) {
    return {
      ok: false,
      reasons: dups.map((id) => refuse("duplicate-id", `id ${id} is declared more than once`, id)),
    }
  }
  const fields = fieldMap(doc)
  const sc: Sidecar = readSidecar(docPath) ??
    { document: docPath.split("/").pop()!, fields: {} }
  const reasons: Reason[] = []

  if (cmd === "status") {
    const lines: string[] = []
    for (const [id, st] of await fieldStates(doc, sc, kind)) {
      lines.push(`${st.padEnd(11)} ${id}`)
    }
    return ok(lines)
  }

  if (cmd === "rehash") {
    for (const [id, e] of Object.entries(sc.fields)) {
      const f = fields.get(id)
      if (f) e.sha256 = await sha256(hashText(f))
    }
    writeSidecar(docPath, sc)
    return ok()
  }

  // --all covers every field that needs an entry; exempt boilerplate has none.
  const targets = flags.all === true
    ? [...fields.keys()].filter((k) => !EXEMPT[kind].includes(k))
    : ids
  if (targets.length === 0) {
    return {
      ok: false,
      reasons: [refuse("usage", "name at least one field id, or --all")],
    }
  }

  if (cmd === "write") {
    const author = flags.author
    if (author !== "human" && author !== "agent") {
      return {
        ok: false,
        reasons: [refuse("author-required", "--author must be human or agent")],
      }
    }
    if (
      author === "agent" &&
      !["sourced", "inferred", "guessed"].includes(String(flags.basis))
    ) {
      return {
        ok: false,
        reasons: [
          refuse(
            "basis-required",
            "agent text needs --basis sourced|inferred|guessed",
          ),
        ],
      }
    }
    for (const id of targets) {
      const f = fields.get(id)
      if (!f) {
        reasons.push(
          refuse("unknown-field", `the document has no field ${id}`, id),
        )
        continue
      }
      // Writing new text resets confirmation: authorship is recorded against the text as it now is.
      const e: Entry = {
        author,
        basis: author === "agent" ? String(flags.basis) : null,
        source: typeof flags.source === "string" ? flags.source : null,
        "confirmed-by": null,
        "confirmed-at": null,
        sha256: await sha256(hashText(f)),
      }
      sc.fields[id] = e
    }
  } else if (cmd === "confirm") {
    const by = flags.by
    if (typeof by !== "string" || by.trim() === "") {
      return {
        ok: false,
        reasons: [
          refuse("confirmer-required", "--by must name the person confirming"),
        ],
      }
    }
    for (const id of targets) {
      const f = fields.get(id)
      const e = sc.fields[id]
      if (!f) {
        reasons.push(
          refuse("unknown-field", `the document has no field ${id}`, id),
        )
      } else if (!e) {
        reasons.push(
          refuse(
            "author-not-recorded",
            `record who wrote ${id} first (sidecar.ts write)`,
            id,
          ),
        )
      } else {
        e["confirmed-by"] = by
        e["confirmed-at"] = typeof flags.at === "string" ? flags.at : today()
        e.sha256 = await sha256(hashText(f))
      }
    }
  } else {
    return { ok: false, reasons: [refuse("usage", `unknown command ${cmd}`)] }
  }
  if (reasons.length) return { ok: false, reasons }
  writeSidecar(docPath, sc)
  return ok()
}

if (import.meta.main) finish(await run(Deno.args), "sidecar")
