// Approves a drafted amendment: checks it, records it in the record's amendments section, commits,
// tags amendment-<slug>-<n>, pushes, and verifies the tag on the remote.
//   amend.ts <record-dir> --number N --by "Name" [--remote origin] [--date YYYY-MM-DD]
import { join } from "@std/path"
import { parseArgs, today } from "./lib-args.ts"
import { extractFields, frontmatter, replaceFieldText, setFrontmatter } from "./lib-parse.ts"
import { confirmationReasons, readSidecar, sidecarPath } from "./lib-sidecar.ts"
import {
  amendmentTags,
  applyAmendments,
  effectiveRecord,
  frozenTags,
  isReason,
  layout,
  parseChanges,
} from "./lib-record.ts"
import { existingPaths, git, hasRemote, tagExists } from "./lib-git.ts"
import { publish } from "./lib-publish.ts"
import { BLANK } from "./lib-parse.ts"
import { finish, refuse, type Result } from "./lib-refusal.ts"
import { run as intact } from "./intact.ts"

export async function run(argv: string[]): Promise<Result> {
  const { pos, flags } = parseArgs(argv)
  const fail = (code: string, msg: string): Result => ({
    ok: false,
    reasons: [refuse(code, msg)],
  })
  const l = layout(pos[0] ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  const by = flags.by
  if (typeof by !== "string" || by.trim() === "" || /[\n\r]/.test(by)) {
    return fail(
      "approver-required",
      "--by must name the person who approved the amendment",
    )
  }
  const n = Number(flags.number)
  if (!Number.isInteger(n) || n < 1) {
    return fail("number-required", "--number must be the amendment number")
  }
  const remote = typeof flags.remote === "string" ? flags.remote : "origin"
  const date = typeof flags.date === "string" ? flags.date : today()

  if (frozenTags(l).length === 0) {
    return fail(
      "not-frozen",
      "the record is not frozen; edit it directly instead of amending",
    )
  }
  const existing = amendmentTags(l)
  if (n !== existing.length + 1) {
    return fail(
      "amendment-number-out-of-sequence",
      `the next amendment is ${existing.length + 1}, not ${n}`,
    )
  }
  const amPath = join(l.dir, `amendment-${n}.md`)
  let am: string
  try {
    am = Deno.readTextFileSync(amPath)
  } catch {
    return fail("no-amendment", `no amendment-${n}.md in the record folder`)
  }
  const fm = frontmatter(am)
  if (fm.status !== "draft") {
    return fail(
      "not-draft",
      `amendment ${n} has status ${fm.status}, not draft`,
    )
  }
  if (BLANK.test(am)) {
    return fail("blank", "the amendment still has an unfilled template blank")
  }

  const intactResult = intact([l.dir])
  if (!intactResult.ok) return intactResult

  // Every change must be an anchored field, or its confirmation would never be checked.
  const unanchored = parseChanges(am).filter((c) => !c.anchored)
  if (unanchored.length) {
    return {
      ok: false,
      reasons: unanchored.map((c) =>
        refuse(
          "change-unanchored",
          `Change ${c.block} has no {#change-${c.block}} anchor, so nobody can have confirmed it`,
          `change ${c.block}`,
        )
      ),
    }
  }
  const conf = await confirmationReasons(am, readSidecar(amPath), "amendment")
  if (conf.length) return { ok: false, reasons: conf }

  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  const applied = applyAmendments(eff.doc, [{
    tag: `amendment-${l.slug}-${n}`,
    doc: am,
  }])
  if (applied.reasons.length) return { ok: false, reasons: applied.reasons }
  const changes = parseChanges(am)
  if (changes.length === 0) {
    return fail("no-changes", "the amendment has no Change blocks")
  }

  const tag = `amendment-${l.slug}-${n}`
  if (tagExists(l.root, tag)) {
    return fail("tag-exists", `${tag} already exists`)
  }
  if (!hasRemote(l.root, remote)) {
    return fail(
      "no-remote",
      `this repository has no remote named ${remote}; add the private GitHub repository as ${remote}, then try again. Nothing was changed`,
    )
  }
  if (!git(l.root, ["ls-remote", remote]).ok) {
    return fail(
      "remote-unreachable",
      `cannot reach remote ${remote}; nothing was changed`,
    )
  }

  let a2 = setFrontmatter(am, "status", "approved")
  a2 = setFrontmatter(a2, "approved-by", JSON.stringify(by))
  a2 = setFrontmatter(a2, "approved-on", date)
  a2 = setFrontmatter(a2, "tag", tag)
  Deno.writeTextFileSync(amPath, a2)

  const rec = Deno.readTextFileSync(l.recordPath)
  const cur = extractFields(rec).find((f) => f.id === "amendments")?.text ?? ""
  const line = `- ${tag} (${date}): replaces ${changes.map((c) => c.field).join(", ")}`
  Deno.writeTextFileSync(
    l.recordPath,
    replaceFieldText(
      rec,
      "amendments",
      cur === "None." || cur === "" ? line : `${cur}\n${line}`,
    ),
  )

  const result = publish({
    root: l.root,
    paths: existingPaths(l.root, [
      amPath,
      sidecarPath(amPath),
      l.recordPath,
      sidecarPath(l.recordPath),
    ]),
    message: `Approve amendment ${n} to ${l.slug} (${tag}), approved by ${by}`,
    tag,
    tagMessage: `Amendment ${n} to ${l.slug}, approved by ${by} on ${date}`,
    remote,
    originals: new Map([[amPath, am], [l.recordPath, rec]]),
  })
  if (!result.ok) return result
  return {
    ok: true,
    notes: [
      ...(result.notes ?? []),
      "the spec must now be re-derived against the new effective record and re-approved",
    ],
  }
}

if (import.meta.main) finish(await run(Deno.args), "amend")
