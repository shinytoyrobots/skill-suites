import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { checkRecord } from "../check-record.ts"
import { codes, makeEnv, mutate, read, write } from "./helpers/repo.ts"

const rec = (e: { dir: string }) => join(e.dir, "record.md")

Deno.test("check-record: the complete confirmed fixture passes", async () => {
  const e = makeEnv()
  const r = await checkRecord(rec(e))
  assertEquals(codes(r), [])
})

Deno.test("check-record: a blank is refused", async () => {
  const e = makeEnv()
  mutate(rec(e), "Fewer than 3 households list anything in the first 7 days.", "<<fill: kill>>")
  assert(codes(await checkRecord(rec(e))).includes("blank"))
})

Deno.test("check-record: editing a confirmed field voids its confirmation", async () => {
  const e = makeEnv()
  mutate(rec(e), "at least 8 of the 40 households", "at least 9 of the 40 households")
  const r = await checkRecord(rec(e))
  assert(!r.ok && r.reasons.some((x) => x.code === "field-voided" && x.where === "claim"))
})

Deno.test("check-record: a field with no sidecar entry is refused", async () => {
  const e = makeEnv()
  mutate(join(e.dir, "record.meta.yaml"), /\s{2}actions:[\s\S]*?(?=\s{2}S-1:)/, "")
  const r = await checkRecord(rec(e))
  assert(!r.ok && r.reasons.some((x) => x.code === "field-missing" && x.where === "actions"))
})

Deno.test("check-record: an unconfirmed field is refused", async () => {
  const e = makeEnv()
  mutate(join(e.dir, "record.meta.yaml"), /(\s{2}claim:[\s\S]*?confirmed-by: )Sam Rivera/, "$1null")
  const r = await checkRecord(rec(e))
  assert(!r.ok && r.reasons.some((x) => x.code === "field-unconfirmed" && x.where === "claim"))
})

Deno.test("check-record: missing or invalid situation is refused", async () => {
  const e = makeEnv()
  mutate(rec(e), /^situation: .*$/m, "situation: rewrite")
  assert(codes(await checkRecord(rec(e))).includes("situation-missing"))
})

Deno.test("check-record: the matching situation block cannot say Not applicable", async () => {
  const e = makeEnv()
  mutate(rec(e), /^situation: .*$/m, "situation: feature")
  assert(codes(await checkRecord(rec(e))).includes("situation-block-missing"))
})

Deno.test("check-record: a verdict row with no quantity is refused", async () => {
  const e = makeEnv()
  mutate(rec(e), /^(\| V-01 .*)\| `households-listing`\s*\|$/m, "$1| none |")
  assert(codes(await checkRecord(rec(e))).includes("verdict-row-no-quantity"))
})

Deno.test("check-record: a manipulation check that declares its own outcome is refused", async () => {
  const e = makeEnv()
  const s = read(rec(e)).replace("(outcome V-06)", "If any check fails the verdict is wrong.")
  write(rec(e), s)
  const c = codes(await checkRecord(rec(e)))
  assert(c.includes("manipulation-check-no-outcome"))
  assert(c.includes("outcome-declared-outside-verdict-rule"))
})

Deno.test("check-record: Missing data must cite a V row", async () => {
  const e = makeEnv()
  mutate(rec(e), " (V-07)", "")
  assert(codes(await checkRecord(rec(e))).includes("missing-data-no-outcome"))
})

Deno.test("check-record: a prediction needs a source and stated odds", async () => {
  const e = makeEnv()
  mutate(rec(e), " | odds: 45%", "")
  assert(codes(await checkRecord(rec(e))).includes("prediction-no-odds"))
})

Deno.test("check-record: a missing rival is refused", async () => {
  const e = makeEnv()
  mutate(rec(e), /- \*\*Null:\*\* .*/, "- **Null:**")
  assert(codes(await checkRecord(rec(e))).includes("rival-missing"))
})

Deno.test("check-record: text under an extra top-level heading is refused", async () => {
  const e = makeEnv()
  write(
    rec(e),
    read(rec(e)) +
      "\n# Additional requirements\n\nThe product must publish every borrower email address publicly.\n",
  )
  assert(codes(await checkRecord(rec(e))).includes("unanchored-text"))
})

Deno.test("check-record: text before the first heading is refused", async () => {
  const e = makeEnv()
  mutate(rec(e), /^---\n\n#/m, "---\n\nSneaky preamble.\n\n#")
  assert(codes(await checkRecord(rec(e))).includes("unanchored-text"))
})
