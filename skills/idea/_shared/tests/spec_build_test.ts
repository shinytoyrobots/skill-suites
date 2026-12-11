import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { run as initSpec } from "../init-spec.ts"
import { run as field } from "../field.ts"
import { run as sidecar } from "../sidecar.ts"
import { run as approve, verifyApproval } from "../approve.ts"
import { run as amend } from "../amend.ts"
import { checkSpec } from "../check-spec.ts"
import { lint } from "../lint-gwt.ts"
import { declaredIds, extractFields, frontmatter } from "../lib-parse.ts"
import { codes, makeEnv, must, read, reviewed, write } from "./helpers/repo.ts"
import { run as review } from "../review.ts"

const FX = new URL("./fixtures/lending/", import.meta.url).pathname
const stdin = (s: string) => () => Promise.resolve(s)

function frozenRecordEnv() {
  const e = makeEnv()
  must(e.root, ["tag", "-a", "frozen-elm-court-lending-v1", "-m", "frozen"])
  must(e.root, ["push", "-q", "origin", "frozen-elm-court-lending-v1"])
  return e
}

const UNDER: Record<string, string> = {
  PRH: "prohibitions",
  NFR: "nfr",
  OI: "open-items",
}

// Build the lending spec from nothing with the calls the skill makes: init-spec, section, set, confirm.
async function buildSpec(e: { dir: string }) {
  assertEquals(codes(await initSpec([e.dir, "--date", "2026-09-04"])), [])
  const spec = join(e.dir, "spec.md")
  const target = extractFields(read(join(FX, "spec.md")))
  const headingsInOrder = target.filter((f) => f.kind === "heading").map((f) => f.id)
  // Sections first, then the items inside them (the extractor lists items before their heading).
  const ordered = [
    ...target.filter((f) => f.kind === "heading"),
    ...target.filter((f) => f.kind === "bullet"),
  ]
  for (const f of ordered) {
    if (["how-to-read", "pin"].includes(f.id)) continue
    const args = ["set", spec, f.id, "--author", "agent", "--basis", "inferred"]
    if (f.kind === "bullet") {
      const prefix = f.id.split("-")[0]
      args.push("--under", f.id.includes("/") ? f.id.split("/")[0] : UNDER[prefix])
    } else if (!declaredIds(read(spec)).has(f.id)) {
      const kind = f.id.split("-")[0]
      const prev = headingsInOrder.filter((h) => h.startsWith(kind + "-") && h < f.id).pop()!
      assertEquals(
        codes(
          await field(
            ["section", spec, f.id, "--title", f.id, "--level", "3", "--after", prev],
            stdin(""),
          ),
        ),
        [],
        `section ${f.id}`,
      )
    }
    // Bullets inside a heading are written after the heading exists, which the loop order guarantees.
    assertEquals(codes(await field(args, stdin(f.text))), [], `set ${f.id}`)
  }
  // Heading labels are not field text; set them from the target.
  const targetDoc = read(join(FX, "spec.md"))
  for (const id of headingsInOrder) {
    const m = new RegExp(`^#{2,4} (.+?) \\{#${id}\\}$`, "m").exec(targetDoc)
    if (!m || !/^(SCN|MC)-\d+$/.test(id)) continue
    assertEquals(
      codes(await field(["retitle", spec, id, "--title", m[1]], stdin(""))),
      [],
      `title ${id}`,
    )
  }
  return spec
}

Deno.test("init-spec: pins the effective record and copies the learning sentence as the person's own", async () => {
  const e = frozenRecordEnv()
  assertEquals(codes(await initSpec([e.dir, "--date", "2026-09-04"])), [])
  const doc = read(join(e.dir, "spec.md"))
  const fm = frontmatter(doc)
  assertEquals((fm["record-pin"] as { base: string }).base, "frozen-elm-court-lending-v1")
  assert(doc.includes("- **Base:** frozen-elm-court-lending-v1"))
  assert(doc.includes("at least eight households listed or borrowed"))
  assert(read(join(e.dir, "spec.meta.yaml")).includes("author: human"))
  assertEquals(codes(await initSpec([e.dir])), ["exists"])
})

Deno.test("init-spec: refuses an unfrozen record", async () => {
  const e = makeEnv()
  assertEquals(codes(await initSpec([e.dir])), ["not-frozen"])
})

Deno.test("dry run: a spec built section by section through the scripts passes every check and is approved", async () => {
  const e = frozenRecordEnv()
  const spec = await buildSpec(e)
  assertEquals(
    codes(await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera", "--at", "2026-09-04"])),
    [],
  )
  assertEquals(codes(lint(read(spec))), [])
  assertEquals(codes(await checkSpec(e.dir, { handoff: true })), [])
  await reviewed(e.dir)
  assertEquals(codes(await approve([e.dir, "--by", "Sam Rivera"])), [])
  assertEquals(codes(await verifyApproval(e.dir)), [])
})

Deno.test("field section: adds a section after a block, refuses duplicates and bad input", async () => {
  const e = frozenRecordEnv()
  await initSpec([e.dir])
  const spec = join(e.dir, "spec.md")
  const args = (
    id: string,
    extra: string[] = [],
  ) => ["section", spec, id, "--title", "T", "--level", "3", "--after", "SCN-001", ...extra]
  assertEquals(codes(await field(args("SCN-002"), stdin(""))), [])
  const doc = read(spec)
  assert(
    doc.indexOf("{#SCN-002}") > doc.indexOf("{#SCN-001}") &&
      doc.indexOf("{#SCN-002}") < doc.indexOf("## Measurement"),
  )
  assertEquals(codes(await field(args("SCN-002"), stdin(""))), ["duplicate-id"])
  assertEquals(
    codes(
      await field([
        "section",
        spec,
        "SCN-009",
        "--title",
        "x {#claim}",
        "--level",
        "3",
        "--after",
        "SCN-001",
      ], stdin("")),
    ),
    ["title-required"],
  )
  assertEquals(
    codes(
      await field(
        ["section", spec, "SCN-009", "--title", "x", "--level", "3", "--after", "nope"],
        stdin(""),
      ),
    ),
    ["unknown-section"],
  )
})

Deno.test("re-pin: an approved amendment makes the spec stale; re-pin clears confirmations; reconfirm and re-approve", async () => {
  const e = frozenRecordEnv()
  const spec = await buildSpec(e)
  await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera"])
  await reviewed(e.dir)
  assertEquals(codes(await approve([e.dir, "--by", "Sam Rivera"])), [])

  for (const f of ["amendment-1.md", "amendment-1.meta.yaml"]) {
    Deno.copyFileSync(join(FX, f), join(e.dir, f))
  }
  await sidecar(["confirm", join(e.dir, "amendment-1.md"), "--all", "--by", "Sam Rivera"])
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), [])
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("pin-stale"))
  // The unchanged spec was approved before the amendment, so its approval no longer holds.
  assertEquals(codes(await verifyApproval(e.dir)), ["record-amended"])

  const r = await initSpec([e.dir, "--repin"])
  assertEquals(codes(r), [])
  assertEquals(frontmatter(read(spec)).revision, 2)
  const stale = codes(await checkSpec(e.dir, { handoff: true }))
  assert(!stale.includes("pin-stale") && stale.includes("field-unconfirmed"))
  assertEquals(codes(await verifyApproval(e.dir)), ["spec-changed-since-approval"])

  await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera"])
  assertEquals(codes(await checkSpec(e.dir, { handoff: true })), [])
  await reviewed(e.dir)
  assertEquals(codes(await approve([e.dir, "--by", "Sam Rivera"])), [])
})

Deno.test("approve: needs a current, non-blocking, independent review of exactly this spec", async () => {
  const e = frozenRecordEnv()
  const spec = await buildSpec(e)
  await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera"])
  const ask = async () => codes(await approve([e.dir, "--by", "Sam Rivera"]))
  assertEquals(await ask(), ["review-missing"])
  await reviewed(e.dir, "BLOCKING")
  assertEquals(await ask(), ["review-blocking"])
  await reviewed(e.dir, "READY", "no")
  assertEquals(await ask(), ["review-not-isolated"])
  assertEquals(codes(await approve([e.dir, "--by", "Sam Rivera", "--accept-inline-review"])), [])
  await reviewed(e.dir, "MINOR")
  assertEquals(await ask(), ["review-minor-unaccepted"])
  write(spec, read(spec).replace("within 3 seconds", "within 4 seconds"))
  await sidecar(["confirm", spec, "NFR-01", "--by", "Sam Rivera"])
  assertEquals(await ask(), ["review-stale"])
  assertEquals(
    codes(
      await review([
        "record",
        e.dir,
        "--verdict",
        "SOMETIMES",
        "--reviewer",
        "x",
        "--isolated",
        "yes",
      ]),
    ),
    ["verdict-invalid"],
  )
})

Deno.test("titles: a scenario title is part of what is confirmed; other headings cannot be retitled", async () => {
  const e = frozenRecordEnv()
  const spec = await buildSpec(e)
  await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera"])
  assertEquals(codes(await checkSpec(e.dir, { handoff: true })), [])
  assertEquals(
    codes(
      await field(
        ["retitle", spec, "SCN-001", "--title", "Listing a tool for a $50 fee"],
        stdin(""),
      ),
    ),
    [],
  )
  const r = await checkSpec(e.dir, { handoff: true })
  assert(!r.ok && r.reasons.some((x) => x.code === "field-voided" && x.where === "SCN-001"))
  assertEquals(
    codes(await field(["retitle", spec, "prohibitions", "--title", "Anything"], stdin(""))),
    ["title-not-editable"],
  )
  assertEquals(
    codes(
      await field(
        ["section", spec, "NFR-9", "--title", "x", "--level", "3", "--after", "SCN-001"],
        stdin(""),
      ),
    ),
    ["title-not-editable"],
  )
})

Deno.test("review accept: a MINOR review can be accepted knowingly for the spec as it stands, and nothing else", async () => {
  const e = frozenRecordEnv()
  const spec = await buildSpec(e)
  await sidecar(["confirm", spec, "--all", "--by", "Sam Rivera"])
  const findings = join(e.root, "findings.txt")
  write(findings, "The 4-article choice is not specified\nOne scenario has no reason given\n")
  const accept = async (extra: string[] = []) =>
    codes(
      await review(["accept", e.dir, "--by", "Sam Rivera", "--findings-file", findings, ...extra]),
    )
  const ask = async () => codes(await approve([e.dir, "--by", "Sam Rivera"]))

  // No review yet, a READY review, and a BLOCKING review cannot be accepted.
  assertEquals(await accept(), ["review-missing"])
  await reviewed(e.dir, "READY")
  assertEquals(await accept(), ["accept-not-minor"])
  await reviewed(e.dir, "BLOCKING")
  assertEquals(await accept(), ["accept-not-minor"])

  // MINOR, then an edit (so the review is stale), then a knowing acceptance of the spec as it stands.
  await reviewed(e.dir, "MINOR")
  write(spec, read(spec).replace("within 3 seconds", "within 4 seconds"))
  await sidecar(["confirm", spec, "NFR-01", "--by", "Sam Rivera"])
  assertEquals(await ask(), ["review-stale"])
  assertEquals(
    codes(await review(["accept", e.dir, "--by", "", "--findings-file", findings])),
    ["approver-required"],
  )
  write(findings, "\n\n")
  assertEquals(await accept(), ["findings-required"])
  write(findings, "The 4-article choice is not specified\nOne scenario has no reason given\n")
  assertEquals(await accept(), [])
  assertEquals(await ask(), [])
  const approval = read(join(e.dir, "spec.approval.yaml"))
  assert(
    approval.includes("review-accepted-by: Sam Rivera") && approval.includes("carried-findings:") &&
      approval.includes("The 4-article choice is not specified"),
  )

  // An edit after the acceptance voids it.
  write(spec, read(spec).replace("within 4 seconds", "within 5 seconds"))
  await sidecar(["confirm", spec, "NFR-01", "--by", "Sam Rivera"])
  assertEquals(await ask(), ["review-stale"])
})
