// Writes an amendment's single change: the field, its current effective text copied exactly, the
// replacement text, and how a verdict is read differently.
//   change.ts <record-dir> --number <n> --field <id> --author human|agent [--basis b] --effect "<text>"
//             < replacement text
// The old text is read from the effective record (the frozen record plus every approved
// amendment), never typed, so it cannot be stale or paraphrased.
import { join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { fieldMap, frontmatter, normalize } from "./lib-parse.ts"
import { effectiveRecord, isReason, layout } from "./lib-record.ts"
import { EXEMPT } from "./lib-sidecar.ts"
import { run as fieldRun } from "./field.ts"
import { finish, refuse, type Result } from "./lib-refusal.ts"

export async function run(argv: string[], stdin: () => Promise<string>): Promise<Result> {
  const { pos, flags } = parseArgs(argv)
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  const n = Number(flags.number)
  const id = flags.field
  const effect = flags.effect
  if (!Number.isInteger(n) || n < 1) {
    return fail("number-required", "--number must be the amendment number")
  }
  if (typeof id !== "string") {
    return fail("field-required", "--field must name the record field to change")
  }
  if (typeof effect !== "string" || effect.trim() === "") {
    return fail(
      "effect-required",
      "--effect must say, in plain words, how a verdict is read differently",
    )
  }
  if (EXEMPT.record.includes(id)) {
    return fail("not-amendable", `${id} is not part of the frozen record`)
  }
  const amPath = join(l.dir, `amendment-${n}.md`)
  let am: string
  try {
    am = Deno.readTextFileSync(amPath)
  } catch {
    return fail("no-amendment", `no amendment-${n}.md; run init-amendment.ts first`)
  }
  if (frontmatter(am).status !== "draft") {
    return fail("amendment-approved", "this amendment is already approved")
  }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  const cur = fieldMap(eff.doc).get(id)
  if (!cur) return fail("unknown-field", `the record has no field ${id}`)
  const replacement = normalize(await stdin())
  if (replacement === "") return fail("text-empty", "no replacement text given on standard input")
  if (replacement.includes("```") || cur.text.includes("```") || effect.includes("```")) {
    return fail(
      "fence-in-text",
      "text containing a code fence cannot be placed in an amendment block",
    )
  }
  const text = [
    `- **Field:** \`${id}\``,
    "- **Old text:**",
    "",
    "```old",
    cur.text,
    "```",
    "",
    "- **New text:**",
    "",
    "```new",
    replacement,
    "```",
    "",
    `- **How a verdict is read differently:** ${effect.trim()}`,
  ].join("\n")
  return await fieldRun(
    [
      "set",
      amPath,
      "change-1",
      "--author",
      String(flags.author ?? ""),
      ...(flags.basis ? ["--basis", String(flags.basis)] : []),
    ],
    () => Promise.resolve(text),
  )
}

if (import.meta.main) {
  finish(await run(Deno.args, () => new Response(Deno.stdin.readable).text()), "change")
}
