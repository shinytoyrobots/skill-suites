// Creates a new draft record folder from the template.
//   init-record.ts [<records-dir>] --slug <kebab-slug> --situation greenfield|feature|pivot
//                  --title "<one line in plain words>" [--date YYYY-MM-DD] [--follows <slug>]
// Writes records-dir/<date>-<slug>/record.md and an empty record.meta.yaml. Refuses if the folder
// exists, so a draft is never overwritten. <records-dir> defaults to records/ at the root of the
// repository the command is run in, so records live in the product's own repository.
import { join } from "@std/path"
import { parseArgs, templatePath, today } from "./lib-args.ts"
import { setFrontmatter } from "./lib-parse.ts"
import { repoRoot } from "./lib-git.ts"
import { finish, ok, refuse, type Result } from "./lib-refusal.ts"

const SITUATIONS = ["greenfield", "feature", "pivot"]
const TEMPLATE = templatePath("record.md")

export function run(argv: string[]): Result {
  const { pos, flags } = parseArgs(argv)
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  let root = pos[0]
  if (!root) {
    const top = repoRoot(Deno.cwd())
    if (!top) {
      return fail(
        "not-a-git-repo",
        "this folder is not a git repository, so there is nowhere to keep the record; run init-product.ts first",
      )
    }
    root = join(top, "records")
  }
  const slug = flags.slug
  if (typeof slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return fail("slug-invalid", "--slug must be short lowercase words joined by hyphens")
  }
  const situation = flags.situation
  if (typeof situation !== "string" || !SITUATIONS.includes(situation)) {
    return fail(
      "situation-invalid",
      "--situation must be greenfield, feature or pivot; other situations are not designed yet",
    )
  }
  const title = flags.title
  if (
    typeof title !== "string" || title.trim() === "" || title.includes("\n") || title.includes("{#")
  ) {
    return fail("title-required", "--title must be one line in plain words")
  }
  const date = typeof flags.date === "string" ? flags.date : today()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date-invalid", "--date must be YYYY-MM-DD")
  const dir = join(root, `${date}-${slug}`)
  try {
    Deno.statSync(dir)
    return fail("exists", `${dir} already exists; resume it instead of starting over`)
  } catch { /* free to create */ }

  let doc = Deno.readTextFileSync(TEMPLATE)
  doc = doc.replace(/^# <<fill:[^>]*>>$/m, `# ${title.trim()}`)
  doc = setFrontmatter(doc, "slug", slug)
  doc = setFrontmatter(doc, "situation", situation)
  doc = setFrontmatter(doc, "created", date)
  if (typeof flags.follows === "string") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(flags.follows)) {
      return fail("follows-invalid", "--follows must be the slug of an earlier record")
    }
    doc = setFrontmatter(doc, "follows", flags.follows)
  }
  Deno.mkdirSync(dir, { recursive: true })
  Deno.writeTextFileSync(join(dir, "record.md"), doc)
  Deno.writeTextFileSync(join(dir, "record.meta.yaml"), `document: record.md\nfields: {}\n`)
  return ok([dir])
}

if (import.meta.main) finish(run(Deno.args), "init-record")
