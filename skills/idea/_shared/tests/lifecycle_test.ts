import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { run as freeze } from "../freeze.ts"
import { run as amend } from "../amend.ts"
import { run as intact } from "../intact.ts"
import { run as effective } from "../effective-record.ts"
import { run as sidecar } from "../sidecar.ts"
import { checkRecord } from "../check-record.ts"
import { git } from "../lib-git.ts"
import { codes, makeEnv, must, mutate, read, write } from "./helpers/repo.ts"

const FIXTURES = new URL("./fixtures/lending/", import.meta.url).pathname
const TAG = "frozen-elm-court-lending-v1"

async function frozenEnv() {
  const e = makeEnv({ draft: true })
  const r = await freeze([e.dir, "--by", "Sam Rivera", "--date", "2026-09-03"])
  assertEquals(codes(r), [])
  return e
}

async function withAmendment(e: { dir: string }) {
  for (const f of ["amendment-1.md", "amendment-1.meta.yaml"]) {
    Deno.copyFileSync(join(FIXTURES, f), join(e.dir, f))
  }
  const doc = join(e.dir, "amendment-1.md")
  const r = await sidecar(["confirm", doc, "--all", "--by", "Sam Rivera", "--at", "2026-09-10"])
  assertEquals(codes(r), [])
}

Deno.test("freeze: sets status, tags, pushes, and the tag is on the remote", async () => {
  const e = await frozenEnv()
  const rec = read(join(e.dir, "record.md"))
  assert(
    /^status: frozen/m.test(rec) && rec.includes(`frozen-tag: ${TAG}`) &&
      rec.includes('approved-by: "Sam Rivera"'),
  )
  assert(git(e.root, ["rev-parse", "-q", "--verify", `refs/tags/${TAG}`]).ok)
  assert(git(e.remote, ["rev-parse", "-q", "--verify", `refs/tags/${TAG}`]).ok)
  assertEquals(codes(await checkRecord(join(e.dir, "record.md"))), [])
})

Deno.test("freeze: refuses a record that is not a draft", async () => {
  const e = await frozenEnv()
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["not-draft"])
})

Deno.test("freeze: refuses an incomplete record and creates no tag", async () => {
  const e = makeEnv({ draft: true })
  mutate(
    join(e.dir, "record.md"),
    /Fewer than 3 households list anything in the first 7 days\./,
    "<<fill: kill>>",
  )
  const c = codes(await freeze([e.dir, "--by", "Sam Rivera"]))
  assert(c.includes("blank"))
  assertEquals(git(e.root, ["tag", "--list"]).out, "")
})

Deno.test("freeze: refuses without a named approver", async () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(await freeze([e.dir])), ["approver-required"])
})

Deno.test("freeze: an unreachable remote is refused before anything changes", async () => {
  const e = makeEnv({ draft: true })
  must(e.root, ["remote", "set-url", "origin", join(e.root, "nowhere.git")])
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["remote-unreachable"])
  assert(/^status: draft/m.test(read(join(e.dir, "record.md"))))
})

Deno.test("intact: passes right after the freeze", async () => {
  const e = await frozenEnv()
  assertEquals(codes(intact([e.dir])), [])
})

Deno.test("intact: an edit to a frozen field fails with the field named", async () => {
  const e = await frozenEnv()
  mutate(join(e.dir, "record.md"), "at least 8 of the 40", "at least 9 of the 40")
  const r = intact([e.dir])
  assert(!r.ok && r.reasons.some((x) => x.code === "frozen-field-changed" && x.where === "claim"))
})

Deno.test("intact: removing a frozen field fails", async () => {
  const e = await frozenEnv()
  mutate(join(e.dir, "record.md"), /## Kill condition \{#kill-condition\}[\s\S]*?(?=## Rival)/, "")
  assert(codes(intact([e.dir])).includes("frozen-field-removed"))
})

Deno.test("intact: the outcome section may be written after the freeze", async () => {
  const e = await frozenEnv()
  mutate(join(e.dir, "record.md"), "- Verdict:\n", "- Verdict: supported\n")
  assertEquals(codes(intact([e.dir])), [])
})

Deno.test("intact: changing a frozen field's confirmation fails", async () => {
  const e = await frozenEnv()
  mutate(
    join(e.dir, "record.meta.yaml"),
    /(\s{2}claim:[\s\S]*?confirmed-by: )Sam Rivera/,
    "$1Someone Else",
  )
  assert(codes(intact([e.dir])).includes("frozen-sidecar-changed"))
})

Deno.test("intact: refuses on an unfrozen record", () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(intact([e.dir])), ["not-frozen"])
})

Deno.test("effective-record: base only, then base plus an approved amendment", async () => {
  const e = await frozenEnv()
  let r = effective([e.dir, "--print"])
  assert(r.ok && r.notes![0].includes(`base: ${TAG}`) && r.notes![0].includes("amendments: []"))
  await withAmendment(e)
  assertEquals(
    codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera", "--date", "2026-09-10"])),
    [],
  )
  r = effective([e.dir, "--print"])
  assert(r.ok)
  assert(r.notes![0].includes("amendments: [amendment-elm-court-lending-1]"))
  assert(r.notes![2].includes("flyer is back up in the lobby"))
  assert(!r.notes![2].includes("14 days from the day the flyer goes up"))
})

Deno.test("amend: approves, tags on the remote, records itself in the amendments section", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  assertEquals(
    codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera", "--date", "2026-09-10"])),
    [],
  )
  assert(
    git(e.remote, ["rev-parse", "-q", "--verify", "refs/tags/amendment-elm-court-lending-1"]).ok,
  )
  const rec = read(join(e.dir, "record.md"))
  assert(rec.includes("amendment-elm-court-lending-1 (2026-09-10): replaces measurement-rule"))
  assert(/^status: approved/m.test(read(join(e.dir, "amendment-1.md"))))
  assertEquals(codes(intact([e.dir])), [])
})

Deno.test("amend: an unconfirmed amendment is refused", async () => {
  const e = await frozenEnv()
  for (const f of ["amendment-1.md", "amendment-1.meta.yaml"]) {
    Deno.copyFileSync(join(FIXTURES, f), join(e.dir, f))
  }
  assert(
    codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])).includes(
      "field-unconfirmed",
    ),
  )
})

Deno.test("amend: old text that is not the field's current text is refused", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  const am = join(e.dir, "amendment-1.md")
  mutate(am, /(```old[\s\S]*?)Elm Court\./, "$1Elm Court!")
  await sidecar(["confirm", am, "--all", "--by", "Sam Rivera"])
  assert(
    codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])).includes(
      "old-text-mismatch",
    ),
  )
})

Deno.test("amend: editing an amendment after confirming it voids the confirmation", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  mutate(join(e.dir, "amendment-1.md"), "taken down", "removed")
  assert(
    codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])).includes("field-voided"),
  )
})

Deno.test("amend: the number must be next in sequence", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  assertEquals(codes(await amend([e.dir, "--number", "2", "--by", "Sam Rivera"])), [
    "amendment-number-out-of-sequence",
  ])
})

Deno.test("amend: refuses on a record that is not frozen", async () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), ["not-frozen"])
})

Deno.test("sidecar: confirm needs a recorded author and a named person", async () => {
  const e = makeEnv({ draft: true })
  const rec = join(e.dir, "record.md")
  assertEquals(codes(await sidecar(["confirm", rec, "claim"])), ["confirmer-required"])
  write(join(e.dir, "record.meta.yaml"), "document: record.md\nfields: {}\n")
  assertEquals(codes(await sidecar(["confirm", rec, "claim", "--by", "Sam"])), [
    "author-not-recorded",
  ])
  assertEquals(codes(await sidecar(["write", rec, "claim", "--author", "agent"])), [
    "basis-required",
  ])
  assertEquals(
    codes(await sidecar(["write", rec, "claim", "--author", "agent", "--basis", "inferred"])),
    [],
  )
  assertEquals(
    codes(await sidecar(["confirm", rec, "claim", "--by", "Sam", "--at", "2026-09-03"])),
    [],
  )
  mutate(rec, "at least 8 of the 40", "at least 7 of the 40")
  const st = await sidecar(["status", rec])
  assert(st.ok && st.notes!.some((l) => l.startsWith("voided") && l.endsWith("claim")))
})

// Regression tests for Codex review findings on Phase 2.

function rejectPushes(remote: string) {
  const hook = join(remote, "hooks", "pre-receive")
  Deno.writeTextFileSync(hook, "#!/bin/sh\necho rejected >&2\nexit 1\n")
  Deno.chmodSync(hook, 0o755)
  return () => Deno.removeSync(hook)
}

Deno.test("freeze: a rejected push leaves a clean draft and a retry succeeds", async () => {
  const e = makeEnv({ draft: true })
  const head = must(e.root, ["rev-parse", "HEAD"])
  const allow = rejectPushes(e.remote)
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["push-failed"])
  assertEquals(must(e.root, ["rev-parse", "HEAD"]), head)
  assertEquals(git(e.root, ["tag", "--list"]).out, "")
  assert(/^status: draft/m.test(read(join(e.dir, "record.md"))))
  allow()
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), [])
  assert(git(e.remote, ["rev-parse", "-q", "--verify", `refs/tags/${TAG}`]).ok)
})

Deno.test("amend: a rejected push leaves the amendment a draft and a retry succeeds", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  const head = must(e.root, ["rev-parse", "HEAD"])
  const allow = rejectPushes(e.remote)
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), ["push-failed"])
  assertEquals(must(e.root, ["rev-parse", "HEAD"]), head)
  assert(!git(e.root, ["tag", "--list"]).out.includes("amendment-"))
  assert(/^status: draft/m.test(read(join(e.dir, "amendment-1.md"))))
  assert(read(join(e.dir, "record.md")).includes("None."))
  allow()
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), [])
})

Deno.test("amend: a change block without its anchor is refused, not skipped", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  const am = join(e.dir, "amendment-1.md")
  mutate(am, "### Change 1 {#change-1}", "### Change 1")
  const c = codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"]))
  assertEquals(c, ["change-unanchored"])
})

Deno.test("amend: a change block hidden inside a comment is not applied", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  const am = join(e.dir, "amendment-1.md")
  const s = read(am)
  const i = s.indexOf("### Change 1"), j = s.indexOf("## Effect on the spec")
  write(am, s.slice(0, i) + "<!--\n" + s.slice(i, j) + "-->\n\n" + s.slice(j))
  await sidecar(["confirm", am, "--all", "--by", "Sam Rivera"])
  const c = codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"]))
  assert(c.includes("sidecar-orphan"), `got ${c}`)
  assert(!git(e.root, ["tag", "--list"]).out.includes("amendment-"))
})

Deno.test("duplicate ids cannot launder a voided confirmation", async () => {
  const e = makeEnv({ draft: true })
  const rec = join(e.dir, "record.md")
  const original = /## Claim \{#claim\}\n([\s\S]*?)\n\n## Kill/.exec(read(rec))![1]
  mutate(rec, "at least 8 of the 40 households", "at least 3 of the 40 households")
  write(rec, read(rec) + `\n## Claim {#claim}\n${original}\n`)
  assert(codes(await checkRecord(rec)).includes("duplicate-id"))
  assert(codes(await freeze([e.dir, "--by", "Sam Rivera"])).includes("duplicate-id"))
  assertEquals(git(e.root, ["tag", "--list"]).out, "")
})

Deno.test("amend: an executable replacement under an unanchored subheading is not applied", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  const am = join(e.dir, "amendment-1.md")
  const s = read(am)
  const i = s.indexOf("- **Field:**"), j = s.indexOf("- **How a verdict")
  const exec = s.slice(i, j)
  // Confirmed summary stays under the anchor; the executable part moves under an unanchored subheading.
  write(
    am,
    s.slice(0, i) + "Summary of the change.\n\n#### Replacement details\n\n" + exec + s.slice(j),
  )
  await sidecar(["confirm", am, "--all", "--by", "Sam Rivera"])
  const c = codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"]))
  assert(c.includes("unanchored-text"), `got ${c}`)
  assert(!git(e.root, ["tag", "--list"]).out.includes("amendment-"))
})

Deno.test("amend: commits and pushes only the amendment and the record, not a spec in progress", async () => {
  const e = await frozenEnv()
  await withAmendment(e)
  write(join(e.dir, "spec.md"), "# draft spec\n")
  write(join(e.dir, "notes.txt"), "scratch\n")
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), [])
  const files = must(e.root, ["show", "--name-only", "--format=", "HEAD"]).split("\n")
  assert(
    files.some((f) => f.endsWith("amendment-1.md")) && files.some((f) => f.endsWith("record.md")),
  )
  assert(!files.some((f) => f.endsWith("spec.md") || f.endsWith("notes.txt")), `got ${files}`)
  const status = must(e.root, ["status", "--short"])
  assert(status.includes("spec.md") && status.includes("notes.txt"))
})

Deno.test("freeze: a rejected push keeps what the person had staged, partly staged files included", async () => {
  const e = makeEnv({ draft: true })
  const readme = join(e.root, "README.md")
  write(readme, "one\n")
  must(e.root, ["add", "README.md"])
  write(readme, "one\ntwo\n")
  const staged = must(e.root, ["diff", "--cached"])
  const allow = rejectPushes(e.remote)
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["push-failed"])
  assertEquals(must(e.root, ["diff", "--cached"]), staged)
  assertEquals(read(readme), "one\ntwo\n")
  allow()
})

Deno.test("freeze: the first freeze on a branch with no commit is rolled back to no commit", async () => {
  const e = makeEnv({ draft: true })
  must(e.root, ["update-ref", "-d", "HEAD"])
  const allow = rejectPushes(e.remote)
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["push-failed"])
  assert(!git(e.root, ["rev-parse", "-q", "--verify", "HEAD"]).ok, "the frozen commit was kept")
  assertEquals(git(e.root, ["tag", "--list"]).out, "")
  assert(/^status: draft/m.test(read(join(e.dir, "record.md"))))
  allow()
})

Deno.test("templates are found when the skill sits in a folder whose name has a space", () => {
  const base = Deno.makeTempDirSync({ prefix: "i2s-" })
  const skill = join(base, "my skill")
  Deno.mkdirSync(join(skill, "scripts"), { recursive: true })
  Deno.mkdirSync(join(skill, "assets"))
  const shared = new URL("../", import.meta.url).pathname
  Deno.copyFileSync(join(shared, "lib-args.ts"), join(skill, "scripts", "lib-args.ts"))
  Deno.copyFileSync(join(shared, "deno.json"), join(skill, "scripts", "deno.json"))
  Deno.copyFileSync(join(shared, "record.md"), join(skill, "assets", "record.md"))
  write(
    join(skill, "scripts", "main.ts"),
    'import { templatePath } from "./lib-args.ts"\nconsole.log(templatePath("record.md"))\n',
  )
  const out = new Deno.Command("deno", {
    args: [
      "run",
      "--config",
      join(skill, "scripts", "deno.json"),
      "--allow-read",
      join(skill, "scripts", "main.ts"),
    ],
    stdout: "piped",
    stderr: "piped",
  }).outputSync()
  assertEquals(
    new TextDecoder().decode(out.stdout).trim(),
    join(skill, "scripts", "..", "assets", "record.md").replace("scripts/../", ""),
  )
})
