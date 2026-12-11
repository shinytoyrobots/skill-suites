// Test scaffolding: a temp git repo with a bare remote and a copy of the lending fixtures.
import { join } from "@std/path"
import { git } from "../../lib-git.ts"

const FIXTURES = new URL("../fixtures/lending/", import.meta.url).pathname
export const SCRIPTS = new URL("../../", import.meta.url).pathname

export type Env = { root: string; remote: string; dir: string }

export function must(cwd: string, args: string[]): string {
  const r = git(cwd, args)
  if (!r.ok) throw new Error(`git ${args.join(" ")} failed: ${r.err}`)
  return r.out
}

/** A repo with the record folder copied in and committed (still as the frozen fixture says). */
export function makeEnv(opts: { files?: string[]; draft?: boolean } = {}): Env {
  const base = Deno.makeTempDirSync({ prefix: "i2s-" })
  const remote = join(base, "remote.git")
  const root = join(base, "work")
  Deno.mkdirSync(remote)
  must(remote, ["init", "-q", "--bare", "-b", "main"])
  Deno.mkdirSync(root)
  must(root, ["init", "-q", "-b", "main"])
  must(root, ["config", "user.name", "Test Person"])
  must(root, ["config", "user.email", "test@example.com"])
  must(root, ["config", "commit.gpgsign", "false"])
  must(root, ["config", "tag.gpgsign", "false"])
  must(root, ["remote", "add", "origin", remote])
  const dir = join(root, "records", "2026-09-01-elm-court-lending")
  Deno.mkdirSync(dir, { recursive: true })
  for (const f of opts.files ?? ["record.md", "record.meta.yaml"]) {
    Deno.copyFileSync(join(FIXTURES, f), join(dir, f))
  }
  Deno.writeTextFileSync(join(root, "README.md"), "test repo\n")
  if (opts.draft) makeDraft(join(dir, "record.md"))
  must(root, ["add", "-A"])
  must(root, ["commit", "-q", "-m", "fixtures"])
  must(root, ["push", "-q", "-u", "origin", "main"])
  return { root, remote, dir }
}

/** Turns the frozen fixture record into an unfrozen draft. */
export function makeDraft(recordPath: string): void {
  let s = Deno.readTextFileSync(recordPath)
  s = s.replace(/^status: frozen/m, "status: draft")
    .replace(/^frozen-on: .*$/m, "frozen-on: null")
    .replace(/^frozen-tag: .*$/m, "frozen-tag: null")
    .replace(/^approved-by: .*$/m, "approved-by: null")
  Deno.writeTextFileSync(recordPath, s)
}

export const read = (p: string) => Deno.readTextFileSync(p)
export const write = (p: string, s: string) => Deno.writeTextFileSync(p, s)

/** Replace text in a file and fail loudly if it was not there (so a mutation cannot silently no-op). */
export function mutate(path: string, from: string | RegExp, to: string): void {
  const s = read(path)
  const t = s.replace(from, to)
  if (s === t) throw new Error(`mutation did not change ${path}: ${from}`)
  write(path, t)
}

export function codes(r: { ok: boolean; reasons?: { code: string }[] }): string[] {
  return r.ok ? [] : r.reasons!.map((x) => x.code)
}

export const SPEC_FILES = ["record.md", "record.meta.yaml", "spec.md", "spec.meta.yaml"]

/** An environment whose frozen fixture record carries its freeze tag, ready for spec checks. */
export function makeSpecEnv(): Env {
  const e = makeEnv({ files: SPEC_FILES })
  must(e.root, ["tag", "-a", "frozen-elm-court-lending-v1", "-m", "frozen"])
  must(e.root, ["push", "-q", "origin", "frozen-elm-court-lending-v1"])
  return e
}

import { run as reviewRun } from "../../review.ts"

/** Records an isolated READY review of the current spec, as the reviewer agent would. */
export async function reviewed(dir: string, verdict = "READY", isolated = "yes") {
  const r = await reviewRun([
    "record",
    dir,
    "--verdict",
    verdict,
    "--reviewer",
    "idea-spec-reviewer",
    "--isolated",
    isolated,
  ])
  if (!r.ok) throw new Error(`review failed: ${JSON.stringify(r)}`)
}
