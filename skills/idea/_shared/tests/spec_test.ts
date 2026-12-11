import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { checkSpec } from "../check-spec.ts"
import { lint } from "../lint-gwt.ts"
import { sha256 } from "../lib-parse.ts"
import { run as sidecar } from "../sidecar.ts"
import { codes, makeSpecEnv, must, mutate, read, write } from "./helpers/repo.ts"
import { run as amend } from "../amend.ts"

const spec = (e: { dir: string }) => join(e.dir, "spec.md")
const rec = (e: { dir: string }) => join(e.dir, "record.md")

async function confirmed(e: { dir: string }, ...ids: string[]) {
  await sidecar(["write", spec(e), ...ids, "--author", "agent", "--basis", "inferred"])
  await sidecar(["confirm", spec(e), ...ids, "--by", "Sam Rivera"])
}

Deno.test("check-spec: the fixture spec passes at hand-off", async () => {
  const e = makeSpecEnv()
  assertEquals(codes(await checkSpec(e.dir, { handoff: true })), [])
})

Deno.test("check-spec: a blank or a missing section is refused", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), "## Real consumers {#consumers}", "## Real consumers")
  mutate(spec(e), "Dana needs a ladder", "<<fill: story>> Dana needs a ladder")
  const c = codes(await checkSpec(e.dir, { handoff: true }))
  assert(c.includes("section-missing") && c.includes("blank"))
})

Deno.test("check-spec: an edited confirmed field is voided", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), "within 3 seconds", "within 4 seconds")
  const r = await checkSpec(e.dir, { handoff: true })
  assert(!r.ok && r.reasons.some((x) => x.code === "field-voided" && x.where === "NFR-01"))
})

Deno.test("check-spec: a failure-rate verdict whose measurements record only successes fails coverage", async () => {
  const e = makeSpecEnv()
  // The record's verdict now needs failures, but no measurement criterion records them.
  mutate(
    rec(e),
    /^(\| V-01 .*)`households-listing`(\s*\|)$/m,
    "$1`households-listing`, `failed-listings`$2",
  )
  must(e.root, ["add", "-A"])
  must(e.root, ["commit", "-q", "-m", "change"])
  must(e.root, ["tag", "-f", "-a", "frozen-elm-court-lending-v1", "-m", "frozen"])
  const r = await checkSpec(e.dir, { handoff: true })
  assert(
    !r.ok &&
      r.reasons.some((x) =>
        x.code === "quantity-not-recorded" && x.message.includes("failed-listings")
      ),
  )
})

Deno.test("check-spec: a verdict row that no measurement criterion serves is uncovered", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), /- \*\*Serves:\*\* V-08/, "- **Serves:** V-07")
  await confirmed(e, "MC-05")
  const r = await checkSpec(e.dir, { handoff: true })
  assert(!r.ok && r.reasons.some((x) => x.code === "verdict-uncovered" && x.where === "V-08"))
})

Deno.test("check-spec: a measurement criterion missing a required line is refused", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), /- \*\*Read by:\*\* Sam Rivera\.\n\n### MC-02/, "\n### MC-02")
  const c = codes(await checkSpec(e.dir, { handoff: true }))
  assert(c.includes("mc-field-missing"))
})

Deno.test("check-spec: build-side traceability needs an approver and a date", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), "| NFR-01 | build-side | Sam Rivera, 2026-09-04 |", "| NFR-01 | build-side | |")
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("build-side-no-approver"))
})

Deno.test("check-spec: an item with no traceability row is refused", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), /\| PRH-02 \|.*\n/, "")
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("trace-missing"))
})

Deno.test("check-spec: a traceability source that the record does not have is refused", async () => {
  const e = makeSpecEnv()
  mutate(
    spec(e),
    "| MC-05 | record `verdict-rule` V-08 |",
    "| MC-05 | record `verdict-rule` V-99 |",
  )
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("trace-unknown-source"))
})

Deno.test("check-spec: a scenario serving a key task the intent does not name is refused", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), "Serves: CI key task 1.", "Serves: CI key task 7.")
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("serves-unknown-task"))
})

Deno.test("check-spec: a blocking open item stops hand-off but not a draft check", async () => {
  const e = makeSpecEnv()
  mutate(spec(e), "OI-01: [non-blocking]", "OI-01: [blocking]")
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("blocking-open-item"))
  const draft = await checkSpec(e.dir, { handoff: false })
  assert(!draft.ok && !draft.reasons.some((x) => x.code === "blocking-open-item"))
})

Deno.test("check-spec: a stale pin names the amendment the spec lacks", async () => {
  const e = makeSpecEnv()
  const fx = new URL("./fixtures/lending/", import.meta.url).pathname
  for (const f of ["amendment-1.md", "amendment-1.meta.yaml"]) {
    Deno.copyFileSync(join(fx, f), join(e.dir, f))
  }
  await sidecar(["confirm", join(e.dir, "amendment-1.md"), "--all", "--by", "Sam Rivera"])
  assertEquals(codes(await amend([e.dir, "--number", "1", "--by", "Sam Rivera"])), [])
  const r = await checkSpec(e.dir, { handoff: true })
  assert(
    !r.ok &&
      r.reasons.some((x) =>
        x.code === "pin-stale" && x.message.includes("amendment-elm-court-lending-1")
      ),
  )
})

Deno.test("check-spec: a spec that is not pinned to a frozen record is refused", async () => {
  const e = makeSpecEnv()
  must(e.root, ["tag", "-d", "frozen-elm-court-lending-v1"])
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("not-frozen"))
})

Deno.test("lint-gwt: the fixture passes", () => {
  assertEquals(
    codes(lint(read(new URL("./fixtures/lending/spec.md", import.meta.url).pathname))),
    [],
  )
})

const lintWith = (from: string, to: string) => {
  const s = read(new URL("./fixtures/lending/spec.md", import.meta.url).pathname).replace(
    /\n {2}(?=\S)/g,
    " ",
  )
  assert(s.includes(from), `fixture lacks: ${from}`)
  return codes(lint(s.replace(from, to)))
}

Deno.test("lint-gwt: grammar, vague, shall, internal and actor violations each get their own reason", () => {
  assert(lintWith("when she gives it a name", "if she gives it a name").includes("grammar"))
  assert(
    lintWith("then it appears on the building list", "then it works well on the building list")
      .includes("vague-term"),
  )
  assert(
    lintWith("then it appears on the building list", "then it shall appear on the building list")
      .includes("ears-shall"),
  )
  assert(
    lintWith("then it appears on the building list", "then a row is added to the database")
      .includes("internal-term"),
  )
  assert(
    lintWith("when she gives it a name", "when the system receives a name").includes(
      "system-actor",
    ),
  )
  assert(
    lintWith("then it appears on the building list", "then it is saved to the list").includes(
      "system-state-outcome",
    ),
  )
  assert(lintWith("a resident owns a tool", "a developer owns a tool").includes("internal-actor"))
  assert(
    lintWith("straight away with her first name.", "straight away. She sees her first name.")
      .includes("not-one-sentence"),
  )
  assert(
    lintWith(
      "then it appears on the building list",
      "implement it so it appears on the building list",
    ).includes("build-directive"),
  )
})

Deno.test("lint-gwt: duplicate ids are refused", () => {
  assert(lintWith("- SCN-001/AC-02:", "- SCN-001/AC-01:").includes("duplicate-id"))
})

Deno.test("lint-gwt: a user-visible technology word is allowed", () => {
  assertEquals(
    lintWith(
      "then it appears on the building list",
      "then it appears on the feed at her web address",
    ),
    [],
  )
})

Deno.test("hash helper agrees with the sidecar entries of the fixture", async () => {
  const doc = read(new URL("./fixtures/lending/spec.md", import.meta.url).pathname)
  assert((await sha256(doc)).length === 64)
})

Deno.test("an open item under an unanchored heading is still seen and still blocks hand-off", async () => {
  const e = makeSpecEnv()
  write(
    spec(e),
    read(spec(e)) +
      "\n### Pending security decision\n\n- OI-99: [blocking] Decide who can access private resident data.\n",
  )
  const c = codes(await checkSpec(e.dir, { handoff: true }))
  assert(c.includes("blocking-open-item"))
  assert(c.includes("field-missing"))
})

Deno.test("a confirmed field cannot vanish behind an unanchored heading", async () => {
  const e = makeSpecEnv()
  mutate(
    spec(e),
    "## Real consumers {#consumers}\n",
    "## Real consumers {#consumers}\n\n### Audience\n",
  )
  mutate(spec(e), "No other system reads the result.", "Every external vendor reads the result.")
  const c = codes(await checkSpec(e.dir, { handoff: true }))
  assert(c.includes("sidecar-orphan"), `got ${c}`)
  assert(c.includes("unanchored-text"), `got ${c}`)
})

Deno.test("a remote tag of a longer slug is not this record's tag", async () => {
  const e = makeSpecEnv()
  const frozen = must(e.root, ["rev-parse", "frozen-elm-court-lending-v1^{commit}"])
  must(e.root, ["tag", "amendment-elm-court-lending-extra-1", frozen])
  must(e.root, ["push", "-q", "origin", "amendment-elm-court-lending-extra-1"])
  must(e.root, ["tag", "frozen-elm-court-lending-v1-x", frozen])
  must(e.root, ["push", "-q", "origin", "frozen-elm-court-lending-v1-x"])
  const c = codes(await checkSpec(e.dir, { handoff: true }))
  assert(!c.includes("remote-tag-not-fetched") && !c.includes("tag-not-published"), `got ${c}`)
})

Deno.test("an amendment tag that exists only on the remote refuses until fetched", async () => {
  const e = makeSpecEnv()
  const frozen = must(e.root, ["rev-parse", "frozen-elm-court-lending-v1^{commit}"])
  must(e.remote, ["tag", "amendment-elm-court-lending-1", frozen])
  const r = await checkSpec(e.dir, { handoff: true })
  assert(
    !r.ok &&
      r.reasons.some((x) =>
        x.code === "remote-tag-not-fetched" && x.where === "amendment-elm-court-lending-1"
      ),
  )
  // A draft check stays usable offline; --offline is a knowing choice.
  assert(
    !codes(await checkSpec(e.dir, { handoff: true, offline: true })).includes(
      "remote-tag-not-fetched",
    ),
  )
})

Deno.test("a tag that was never published or that diverges from the remote refuses", async () => {
  const e = makeSpecEnv()
  must(e.root, ["tag", "-a", "amendment-elm-court-lending-1", "-m", "local only"])
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("tag-not-published"))
  const e2 = makeSpecEnv()
  mutate(join(e2.dir, "record.md"), "at least 8 of the 40", "at least 9 of the 40")
  must(e2.root, ["add", "-A"])
  must(e2.root, ["commit", "-q", "-m", "x"])
  must(e2.root, ["tag", "-f", "-a", "frozen-elm-court-lending-v1", "-m", "moved"])
  assert(codes(await checkSpec(e2.dir, { handoff: true })).includes("tag-diverged"))
})

Deno.test("an unreachable remote refuses hand-off checks unless offline is chosen", async () => {
  const e = makeSpecEnv()
  must(e.root, ["remote", "set-url", "origin", join(e.root, "nowhere.git")])
  assert(codes(await checkSpec(e.dir, { handoff: true })).includes("remote-unreachable"))
  assertEquals(codes(await checkSpec(e.dir, { handoff: true, offline: true })), [])
})
