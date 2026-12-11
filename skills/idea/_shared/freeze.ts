// Freezes a complete record: sets status, commits, tags, pushes, and verifies the tag on the remote.
//   freeze.ts <record-dir> --by "Name" [--remote origin] [--date YYYY-MM-DD]
// The person has already approved the freeze in conversation; this script only acts once
// check-record passes.
import { parseArgs, today } from "./lib-args.ts"
import { checkRecord } from "./check-record.ts"
import { frontmatter, setFrontmatter } from "./lib-parse.ts"
import { frozenTags, isReason, layout } from "./lib-record.ts"
import { existingPaths, git, hasRemote, tagExists } from "./lib-git.ts"
import { publish } from "./lib-publish.ts"
import { sidecarPath } from "./lib-sidecar.ts"
import { finish, refuse, type Result } from "./lib-refusal.ts"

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
      "--by must name the person who approved the freeze",
    )
  }
  const remote = typeof flags.remote === "string" ? flags.remote : "origin"
  const date = typeof flags.date === "string" ? flags.date : today()

  let doc = Deno.readTextFileSync(l.recordPath)
  const fm = frontmatter(doc)
  if (fm.status !== "draft") {
    return fail("not-draft", `the record's status is ${fm.status}, not draft`)
  }
  if (l.slug !== l.slugFromDir) {
    return fail(
      "slug-mismatch",
      `the folder slug ${l.slugFromDir} differs from the record's slug ${l.slug}`,
    )
  }

  const check = await checkRecord(l.recordPath)
  if (!check.ok) return check

  const tag = `frozen-${l.slug}-v${frozenTags(l).length + 1}`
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

  const original = doc
  doc = setFrontmatter(doc, "status", "frozen")
  doc = setFrontmatter(doc, "frozen-on", date)
  doc = setFrontmatter(doc, "frozen-tag", tag)
  doc = setFrontmatter(doc, "approved-by", JSON.stringify(by))
  Deno.writeTextFileSync(l.recordPath, doc)

  return publish({
    root: l.root,
    paths: existingPaths(l.root, [l.recordPath, sidecarPath(l.recordPath)]),
    message: `Freeze record ${l.slug} (${tag}), approved by ${by}`,
    tag,
    tagMessage: `Frozen record ${l.slug}, approved by ${by} on ${date}`,
    remote,
    originals: new Map([[l.recordPath, original]]),
  })
}

if (import.meta.main) finish(await run(Deno.args), "freeze")
