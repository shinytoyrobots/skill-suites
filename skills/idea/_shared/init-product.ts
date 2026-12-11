// Starts the suite from inside a product's own folder: makes the folder a git repository if it is
// not one yet, so records and specs live beside the product they describe.
//   init-product.ts [<dir>] [--nested]
// <dir> defaults to the current folder. A folder that is already the root of a repository is left
// alone. A folder inside some other repository is refused, because records would silently land in
// the wrong repository; --nested says the person knowingly wants a separate repository here.
import { join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { git, repoRoot } from "./lib-git.ts"
import { finish, ok, refuse, type Result } from "./lib-refusal.ts"

export function run(argv: string[]): Result {
  const { pos, flags } = parseArgs(argv)
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  let dir: string
  try {
    dir = Deno.realPathSync(pos[0] ?? Deno.cwd())
  } catch {
    return fail("no-folder", `${pos[0]} does not exist`)
  }
  const root = repoRoot(dir)
  if (root === dir) {
    return ok([`${dir} is already a git repository; records go in ${join(dir, "records")}`])
  }
  if (root && flags.nested !== true) {
    return fail(
      "inside-another-repo",
      `${dir} sits inside the repository ${root}, so records would be saved there. Start from the product's own folder, or pass --nested to make a separate repository here`,
    )
  }
  const init = git(dir, ["init", "-q", "-b", "main"])
  if (!init.ok) return fail("git-failed", `git init failed: ${init.err}`)
  return ok([
    `made ${dir} a git repository on branch main; records go in ${join(dir, "records")}`,
    "freezing a record needs a private GitHub repository added as the remote named origin",
  ])
}

if (import.meta.main) finish(run(Deno.args), "init-product")
