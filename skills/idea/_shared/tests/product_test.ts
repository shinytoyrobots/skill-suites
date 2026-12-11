import { assert, assertEquals } from "@std/assert"
import { join } from "@std/path"
import { run as initProduct } from "../init-product.ts"
import { run as initRecord } from "../init-record.ts"
import { run as freeze } from "../freeze.ts"
import { git, repoRoot } from "../lib-git.ts"
import { codes, makeEnv, must, read } from "./helpers/repo.ts"

const tmp = () => Deno.realPathSync(Deno.makeTempDirSync({ prefix: "i2s-product-" }))

function inFolder<T>(dir: string, fn: () => T): T {
  const before = Deno.cwd()
  Deno.chdir(dir)
  try {
    return fn()
  } finally {
    Deno.chdir(before)
  }
}

const ARGS = [
  "--slug",
  "kim-digest",
  "--situation",
  "greenfield",
  "--title",
  "A digest Kim returns to",
  "--date",
  "2026-10-01",
]

Deno.test("init-product: an empty folder becomes a repository, and running it again changes nothing", () => {
  const dir = tmp()
  assertEquals(repoRoot(dir), null)
  const r = initProduct([dir])
  assert(r.ok)
  assertEquals(repoRoot(dir), dir)
  assertEquals(git(dir, ["symbolic-ref", "--short", "HEAD"]).out, "main")
  const again = initProduct([dir])
  assert(again.ok && again.notes?.some((n) => n.includes("already a git repository")))
})

Deno.test("init-product: a folder inside another repository is refused unless a separate one is wanted", () => {
  const parent = tmp()
  must(parent, ["init", "-q", "-b", "main"])
  const child = join(parent, "product")
  Deno.mkdirSync(child)
  assertEquals(codes(initProduct([child])), ["inside-another-repo"])
  assertEquals(repoRoot(child), parent)
  assert(initProduct([child, "--nested"]).ok)
  assertEquals(repoRoot(child), child)
})

Deno.test("init-record: with no records folder named, the record goes in records/ at the repository root", () => {
  const dir = tmp()
  assert(initProduct([dir]).ok)
  const sub = join(dir, "notes")
  Deno.mkdirSync(sub)
  const r = inFolder(sub, () => initRecord(ARGS))
  assert(r.ok)
  const rec = join(dir, "records", "2026-10-01-kim-digest", "record.md")
  assert(/^slug: kim-digest/m.test(read(rec)))
})

Deno.test("init-record: outside any repository it says where to start instead of writing anywhere", () => {
  const dir = tmp()
  const r = inFolder(dir, () => initRecord(ARGS))
  assertEquals(codes(r), ["not-a-git-repo"])
  assertEquals([...Deno.readDirSync(dir)].length, 0)
})

Deno.test("freeze: a repository with no remote is refused in plain terms before anything changes", async () => {
  const e = makeEnv({ draft: true })
  must(e.root, ["remote", "remove", "origin"])
  assertEquals(codes(await freeze([e.dir, "--by", "Sam Rivera"])), ["no-remote"])
  assert(/^status: draft/m.test(read(join(e.dir, "record.md"))))
})
