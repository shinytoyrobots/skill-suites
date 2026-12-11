import { assert } from "@std/assert"
import { extractFields } from "../lib-parse.ts"
import { join } from "@std/path"

// Phase 1 guard: each hand-filled fixture has every section id its template defines, and no blanks.
const root = new URL("..", import.meta.url).pathname
const read = (p: string) => Deno.readTextFileSync(join(root, p))
const headingIds = (text: string) => [...text.matchAll(/\{#([A-Za-z0-9-]+)\}/g)].map((m) => m[1])

// Ids that repeat per item in a template, so a fixture need not carry the template's example.
const ITEM_ID = /^(SCN|MC|change)-\d+$/

for (
  const [name, template, fixture] of [
    ["record", "./record.md", "tests/fixtures/lending/record.md"],
    ["spec", "./spec.md", "tests/fixtures/lending/spec.md"],
    ["amendment", "./amendment.md", "tests/fixtures/lending/amendment-1.md"],
  ]
) {
  Deno.test(`${name} fixture has every section of its template`, () => {
    const have = new Set(headingIds(read(fixture)))
    for (const id of headingIds(read(template))) {
      if (ITEM_ID.test(id)) continue
      assert(have.has(id), `${fixture} lacks section {#${id}}`)
    }
  })
  Deno.test(`${name} fixture has no unfilled blanks`, () => {
    assert(!read(fixture).includes("<<fill:"), `${fixture} still has a blank`)
  })
}

Deno.test("templates mark every blank the same way", () => {
  for (const t of ["record", "spec", "amendment"]) {
    const text = read(`./${t}.md`)
    assert(text.includes("<<fill:"), `${t} template has no blanks`)
    assert(!/\bTODO\b|\bTBD\b/.test(text), `${t} template uses a non-standard blank`)
  }
})

Deno.test("spec fixture: every measurement criterion serves a verdict row that exists", () => {
  const rec = read("tests/fixtures/lending/record.md")
  const spec = read("tests/fixtures/lending/spec.md")
  const verdicts = new Set([...rec.matchAll(/^\| (V-\d+) \|/gm)].map((m) => m[1]))
  for (const m of spec.matchAll(/\*\*Serves:\*\* (.+)/g)) {
    for (const v of m[1].match(/V-\d+/g) ?? []) assert(verdicts.has(v), `unknown verdict ${v}`)
  }
})

Deno.test("no template or fixture uses a bare blank", () => {
  for (
    const p of [
      "./record.md",
      "./spec.md",
      "./amendment.md",
      "./meta.yaml",
    ]
  ) {
    assert(!/<<fill>>/.test(read(p)), `${p} has a bare <<fill>>`)
    for (const m of read(p).matchAll(/<<fill(?!: [^>])/g)) {
      assert(false, `${p}: bad blank at ${m.index}`)
    }
  }
})

Deno.test("open items put the marker after the colon", () => {
  for (const p of ["./spec.md", "tests/fixtures/lending/spec.md"]) {
    const items = [...read(p).matchAll(/^- OI-\d+.*$/gm)].map((m) => m[0])
    assert(items.length > 0, `${p} has no open item`)
    for (const l of items) assert(/^- OI-\d+: \[(non-)?blocking\] /.test(l), `bad OI line: ${l}`)
  }
})

Deno.test("amendment fixture: old text equals the record field it replaces", () => {
  const rec = read("tests/fixtures/lending/record.md")
  const am = read("tests/fixtures/lending/amendment-1.md")
  const field = /\*\*Field:\*\* `([a-z-]+)`/.exec(am)![1]
  const heading = new RegExp(`^## .*\\{#${field}\\}\\s*$`, "m").exec(rec)!
  const rest = rec.slice(heading.index + heading[0].length)
  const body = rest.slice(0, rest.search(/^#{1,6} /m)).trim()
  const old = /```old\n([\s\S]*?)\n```/.exec(am)![1].trim()
  assert(body === old, "amendment old text differs from the record field")
  assert(/```new\n[\s\S]+?\n```/.test(am), "amendment has no new text")
})

Deno.test("fixture traceability covers every PRH, NFR, MC and AC", () => {
  const spec = read("tests/fixtures/lending/spec.md")
  const trace = spec.slice(spec.indexOf("{#traceability}"), spec.indexOf("{#pin}"))
  const ids = [...spec.matchAll(/^(?:### |- )((?:MC|PRH|NFR)-\d+|SCN-\d+\/AC-\d+)\b/gm)].map((m) =>
    m[1]
  )
  assert(ids.length === 15, `expected 15 ids, found ${ids.length}`)
  for (const id of ids) {
    assert(new RegExp(`\\|\\s*${id}\\s*\\|`).test(trace), `no traceability row for ${id}`)
  }
})

Deno.test("fixture verdict coverage: every V row is served and every quantity is recorded", () => {
  const rec = read("tests/fixtures/lending/record.md")
  const spec = read("tests/fixtures/lending/spec.md")
  for (const row of rec.matchAll(/^\| (V-\d+) \|.*\| (`[^|]+`) +\|$/gm)) {
    const [, id, qs] = row
    const mcs = spec.split(/^### MC-/m).slice(1).filter((b) =>
      b.match(/\*\*Serves:\*\* (.+)/)![1].includes(id)
    )
    assert(mcs.length > 0, `${id} is served by no MC`)
    for (const q of qs.match(/`[^`]+`/g)!) {
      assert(
        mcs.some((b) => /\*\*Recorded:\*\* (.+)/.exec(b)![1].includes(q)),
        `${id}: ${q} not recorded`,
      )
    }
  }
})

Deno.test("each fixture sidecar covers exactly the parsed fields, minus the exempt ones", async () => {
  const { parse } = await import("@std/yaml")
  const exempt: Record<string, string[]> = {
    "record": ["amendments", "outcome"],
    "spec": ["how-to-read", "pin"],
    "amendment-1": [],
  }
  for (const name of Object.keys(exempt)) {
    const doc = read(`tests/fixtures/lending/${name}.md`)
    const meta = parse(read(`tests/fixtures/lending/${name}.meta.yaml`)) as {
      fields: Record<string, { author: string }>
    }
    const want = extractFields(doc).map((f) => f.id).filter((id) => !exempt[name].includes(id))
    const have = Object.keys(meta.fields)
    assert(
      JSON.stringify([...want].sort()) === JSON.stringify([...have].sort()),
      `${name}: sidecar keys differ from parsed fields. missing=${
        want.filter((x) => !have.includes(x))
      } extra=${have.filter((x) => !want.includes(x))}`,
    )
    for (const f of Object.values(meta.fields)) assert(["human", "agent"].includes(f.author))
  }
})

Deno.test("manipulation checks declare no outcome of their own", () => {
  for (const p of ["./record.md", "tests/fixtures/lending/record.md"]) {
    const body = read(p).split("{#manipulation-checks}")[1].split(/^## /m)[0]
    assert(!/verdict is/i.test(body), `${p}: manipulation checks declare an outcome`)
    assert(/V-/.test(body), `${p}: manipulation checks cite no V row`)
  }
})

Deno.test("a scenario that serves nothing must be build-side with an approver", () => {
  const spec = read("tests/fixtures/lending/spec.md")
  const trace = spec.slice(spec.indexOf("{#traceability}"), spec.indexOf("{#pin}"))
  for (const block of spec.split(/^### (?=SCN-\d+:)/m).slice(1)) {
    const id = /^(SCN-\d+)/.exec(block)![1]
    const serves = /^Serves: (.+)$/m.exec(block)![1]
    if (/^build-side/.test(serves)) {
      const row = trace.split("\n").find((l) => new RegExp(`\\|\\s*${id}\\s*\\|`).test(l))!
      assert(/build-side/.test(row) && /,\s*\d{4}-\d{2}-\d{2}/.test(row), `${id}: no approver`)
    } else assert(/^CI key task/.test(serves), `${id}: bad Serves line`)
  }
})
