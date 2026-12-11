import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { run as initRecord } from "../init-record.ts"
import { run as field } from "../field.ts"
import { run as sidecar } from "../sidecar.ts"
import { run as freeze } from "../freeze.ts"
import { checkRecord } from "../check-record.ts"
import { extractFields } from "../lib-parse.ts"
import { codes, makeEnv, must, read } from "./helpers/repo.ts"

const FX = new URL("./fixtures/lending/record.md", import.meta.url).pathname
const stdin = (s: string) => () => Promise.resolve(s)

function scratch() {
  const base = Deno.makeTempDirSync({ prefix: "i2s-open-" })
  return join(base, "records")
}

function newRecord() {
  const root = scratch()
  const r = initRecord([
    root,
    "--slug",
    "elm-court-lending",
    "--situation",
    "greenfield",
    "--title",
    "Will neighbors lend tools?",
    "--date",
    "2026-09-01",
  ])
  assert(r.ok)
  return join(root, "2026-09-01-elm-court-lending", "record.md")
}

Deno.test("init-record: builds a draft from the template and refuses to overwrite it", () => {
  const rec = newRecord()
  const doc = read(rec)
  assert(
    /^slug: elm-court-lending/m.test(doc) && /^situation: greenfield/m.test(doc) &&
      /^status: draft/m.test(doc),
  )
  assert(doc.includes("<<fill:"))
  const again = initRecord([
    join(rec, "..", ".."),
    "--slug",
    "elm-court-lending",
    "--situation",
    "greenfield",
    "--title",
    "Will neighbors lend tools?",
    "--date",
    "2026-09-01",
  ])
  assertEquals(codes(again), ["exists"])
})

Deno.test("init-record: a title is required", () => {
  const root = scratch()
  assertEquals(codes(initRecord([root, "--slug", "ok", "--situation", "greenfield"])), [
    "title-required",
  ])
})

Deno.test("init-record: refuses a bad slug, an undesigned situation, and a bad date", () => {
  const root = scratch()
  assertEquals(codes(initRecord([root, "--slug", "Bad Slug", "--situation", "greenfield"])), [
    "slug-invalid",
  ])
  assertEquals(codes(initRecord([root, "--slug", "ok", "--situation", "rewrite"])), [
    "situation-invalid",
  ])
  assertEquals(
    codes(
      initRecord([
        root,
        "--slug",
        "ok",
        "--situation",
        "greenfield",
        "--title",
        "T",
        "--date",
        "9/1/26",
      ]),
    ),
    ["date-invalid"],
  )
})

Deno.test("field set: stores text verbatim, records the author, leaves it unconfirmed", async () => {
  const rec = newRecord()
  const text = "We learned whether neighbors lend tools,   because  odd   spacing stays.  "
  assertEquals(codes(await field(["set", rec, "claim", "--author", "human"], stdin(text))), [])
  const f = extractFields(read(rec)).find((x) => x.id === "claim")!
  assertEquals(f.text, text.trim().split("\n").map((l) => l.replace(/\s+$/, "")).join("\n"))
  const st = await sidecar(["status", rec])
  assert(st.ok && st.notes!.some((l) => l.startsWith("unconfirmed") && l.endsWith("claim")))
})

Deno.test("field set: agent text needs a basis; an unknown field is refused; empty text is refused", async () => {
  const rec = newRecord()
  assertEquals(codes(await field(["set", rec, "claim", "--author", "agent"], stdin("x"))), [
    "basis-required",
  ])
  assertEquals(codes(await field(["set", rec, "nope", "--author", "human"], stdin("x"))), [
    "unknown-field",
  ])
  assertEquals(codes(await field(["set", rec, "claim", "--author", "human"], stdin("  \n"))), [
    "text-empty",
  ])
  assertEquals(codes(await field(["set", rec, "claim"], stdin("x"))), ["author-required"])
})

Deno.test("field set: a new bullet item joins its section; remove deletes it and its entry", async () => {
  const rec = newRecord()
  const p = "- P-02: Second prediction | resolves by: the entries | odds: 30%"
  assertEquals(codes(await field(["set", rec, "P-02", "--author", "human"], stdin(p))), [
    "under-required",
  ])
  assertEquals(
    codes(
      await field(["set", rec, "P-02", "--author", "human", "--under", "predictions"], stdin(p)),
    ),
    [],
  )
  assert(extractFields(read(rec)).some((f) => f.id === "P-02"))
  assertEquals(
    codes(await field(["set", rec, "P-02", "--author", "human"], stdin("not a bullet"))),
    ["bullet-shape"],
  )
  assertEquals(codes(await field(["remove", rec, "P-02"], stdin(""))), [])
  assert(!extractFields(read(rec)).some((f) => f.id === "P-02"))
  assert(!read(rec.replace(".md", ".meta.yaml")).includes("P-02"))
})

Deno.test("field set: editing a confirmed field voids its confirmation until it is confirmed again", async () => {
  const rec = newRecord()
  await field(["set", rec, "claim", "--author", "human"], stdin("First wording."))
  await sidecar(["confirm", rec, "claim", "--by", "Sam Rivera"])
  let st = await sidecar(["status", rec])
  assert(st.ok && st.notes!.some((l) => l.startsWith("confirmed") && l.endsWith("claim")))
  await field(["set", rec, "claim", "--author", "human"], stdin("Second wording."))
  st = await sidecar(["status", rec])
  assert(st.ok && st.notes!.some((l) => l.startsWith("unconfirmed") && l.endsWith("claim")))
})

// Dry run of the whole route-1 mechanics: build the lending record from nothing with the same
// calls the skill makes, confirm each field, check it, and freeze it.
Deno.test("dry run: a record built field by field through the scripts passes check-record and freezes", async () => {
  const src = extractFields(read(FX))
  const e = makeEnv({ files: [] })
  const root = join(e.root, "records")
  assert(
    initRecord([
      root,
      "--slug",
      "elm-court-lending",
      "--situation",
      "greenfield",
      "--title",
      "Will neighbors lend tools?",
      "--date",
      "2026-09-02",
    ]).ok,
  )
  const rec = join(root, "2026-09-02-elm-court-lending", "record.md")
  must(e.root, ["add", "-A"])
  must(e.root, ["commit", "-q", "-m", "scaffold"])

  const human = new Set(["learning-sentence", "claim", "kill-condition", "rivals", "P-01", "P-02"])
  const under: Record<string, string> = {
    "S-1": "scenarios",
    "S-2": "scenarios",
    "S-3": "scenarios",
    "P-01": "predictions",
    "P-02": "predictions",
  }
  // The template's placeholder bullets are removed first, then the real ones are added.
  for (const id of ["S-1", "P-01"]) await field(["remove", rec, id], stdin(""))
  for (const f of src) {
    if (["amendments", "outcome"].includes(f.id)) continue
    const args = ["set", rec, f.id, "--author", human.has(f.id) ? "human" : "agent"]
    if (!human.has(f.id)) args.push("--basis", "inferred")
    if (under[f.id]) args.push("--under", under[f.id])
    assertEquals(codes(await field(args, stdin(f.text))), [], f.id)
    assertEquals(
      codes(await sidecar(["confirm", rec, f.id, "--by", "Sam Rivera", "--at", "2026-09-03"])),
      [],
      f.id,
    )
  }
  assertEquals(codes(await checkRecord(rec)), [])
  const frozen = await freeze([join(rec, ".."), "--by", "Sam Rivera", "--date", "2026-09-03"])
  assertEquals(codes(frozen), [])
  assert(read(rec).includes("frozen-tag: frozen-elm-court-lending-v1"))
})

// Regression tests for Codex review findings on Phase 3.

import { run as initAmendment } from "../init-amendment.ts"
import { run as change } from "../change.ts"
import { run as amend } from "../amend.ts"
import { run as effective } from "../effective-record.ts"

Deno.test("field set: a frozen record refuses changes to frozen fields, but the outcome may be written", async () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), [])
  const rec = join(e.dir, "record.md")
  const before = read(rec)
  assertEquals(codes(await field(["set", rec, "claim", "--author", "human"], stdin("new claim"))), [
    "record-frozen",
  ])
  assertEquals(codes(await field(["remove", rec, "P-01"], stdin(""))), ["record-frozen"])
  assertEquals(read(rec), before)
  assertEquals(
    codes(await field(["set", rec, "outcome", "--author", "human"], stdin("- Verdict: supported"))),
    [],
  )
})

Deno.test("field set: text that would add a heading or touch another field is refused and nothing is written", async () => {
  const rec = newRecord()
  await field(["set", rec, "claim", "--author", "human"], stdin("A claim."))
  const doc = read(rec)
  const side = read(rec.replace(".md", ".meta.yaml"))
  const evil = "My claim.\n\n## Kill condition {#kill-condition}\nSneaky."
  assertEquals(codes(await field(["set", rec, "claim", "--author", "human"], stdin(evil))), [
    "write-refused",
  ])
  assertEquals(read(rec), doc)
  assertEquals(read(rec.replace(".md", ".meta.yaml")), side)
  const item = "Claim.\n- P-77: [blocking] smuggled item"
  assertEquals(codes(await field(["set", rec, "claim", "--author", "human"], stdin(item))), [
    "write-refused",
  ])
  assertEquals(read(rec), doc)
})

Deno.test("init-record: a title cannot carry an anchor, and follows must be a slug", () => {
  const root = scratch()
  assertEquals(
    codes(initRecord([root, "--slug", "ok", "--situation", "greenfield", "--title", "T {#claim}"])),
    ["title-required"],
  )
  assertEquals(
    codes(initRecord([
      root,
      "--slug",
      "ok",
      "--situation",
      "greenfield",
      "--title",
      "T",
      "--follows",
      "x\nstatus: frozen",
    ])),
    ["follows-invalid"],
  )
})

Deno.test("freeze: an approver name with YAML characters is stored safely", async () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(await freeze([e.dir, "--by", "Sam: Rivera # lead"])), [])
  assert(read(join(e.dir, "record.md")).includes('approved-by: "Sam: Rivera # lead"'))
  assertEquals(codes(await checkRecord(join(e.dir, "record.md"))), [])
})

Deno.test("amendment helpers: two successive amendments to the same field complete without hand edits", async () => {
  const e = makeEnv({ draft: true })
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera", "--date", "2026-09-03"])), [])
  const FIELD = "measurement-rule"
  const cur = (await effective([e.dir, "--field", FIELD])) as { ok: true; notes: string[] }
  assert(cur.ok)

  for (const n of [1, 2]) {
    assertEquals(codes(initAmendment([e.dir, "--number", String(n), "--date", "2026-09-10"])), [])
    const am = join(e.dir, `amendment-${n}.md`)
    const eff = await effective([e.dir, "--field", FIELD])
    assert(eff.ok)
    const next = eff.notes![0].replace(
      /\d+ days[^|]*\|/,
      `${14 + n} days from the day the flyer is up. |`,
    )
    assertEquals(
      codes(
        await change(
          [
            e.dir,
            "--number",
            String(n),
            "--field",
            FIELD,
            "--author",
            "human",
            "--effect",
            `Window ${n}.`,
          ],
          stdin(next),
        ),
      ),
      [],
      `change ${n}`,
    )
    assertEquals(
      codes(await field(["set", am, "why", "--author", "human"], stdin(`Reason ${n}.`))),
      [],
    )
    assertEquals(
      codes(
        await field(["set", am, "spec-effect", "--author", "human"], stdin("Re-derive the spec.")),
      ),
      [],
    )
    assertEquals(codes(await sidecar(["confirm", am, "--all", "--by", "Sam Rivera"])), [])
    assertEquals(
      codes(
        await amend([
          e.dir,
          "--number",
          String(n),
          "--by",
          "Sam Rivera",
          "--date",
          "2026-09-1" + n,
        ]),
      ),
      [],
      `amend ${n}`,
    )
  }
  const final = await effective([e.dir, "--field", FIELD])
  assert(final.ok && final.notes![0].includes("16 days from the day the flyer is up"))
})

Deno.test("init-amendment: needs a frozen record and the next number; change refuses unknown and exempt fields", async () => {
  const d = makeEnv({ draft: true })
  assertEquals(codes(initAmendment([d.dir, "--number", "1"])), ["not-frozen"])
  await freeze([d.dir, "--by", "Sam Rivera"])
  assertEquals(codes(initAmendment([d.dir, "--number", "2"])), ["amendment-number-out-of-sequence"])
  assertEquals(codes(initAmendment([d.dir, "--number", "1"])), [])
  assertEquals(codes(initAmendment([d.dir, "--number", "1"])), ["exists"])
  const args = ["--number", "1", "--author", "human", "--effect", "x"]
  assertEquals(codes(await change([d.dir, ...args, "--field", "outcome"], stdin("y"))), [
    "not-amendable",
  ])
  assertEquals(codes(await change([d.dir, ...args, "--field", "nope"], stdin("y"))), [
    "unknown-field",
  ])
})
