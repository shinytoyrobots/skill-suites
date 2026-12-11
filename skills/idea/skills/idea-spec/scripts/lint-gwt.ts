// Tier-1 grammar lint for acceptance criteria, plus the mechanical part of the internal-leak test
// (quality bar criteria 1 and 11). Reviewer judgment covers what a word list cannot.
//   lint-gwt.ts <spec.md | record-dir>
import { join } from "@std/path"
import { parseArgs } from "./lib-args.ts"
import { body, COMMENT, extractFields } from "./lib-parse.ts"
import { scenarios } from "./lib-spec.ts"
import { finish, fromReasons, type Reason, refuse, type Result } from "./lib-refusal.ts"

// Vague words that make a criterion untestable.
export const VAGUE = [
  "user-friendly",
  "intuitive",
  "easy",
  "easily",
  "quick",
  "quickly",
  "fast",
  "seamless",
  "seamlessly",
  "robust",
  "properly",
  "appropriate",
  "appropriately",
  "good",
  "nice",
  "smooth",
  "smoothly",
  "works well",
  "as needed",
  "as required",
  "reasonable",
  "reasonably",
  "etc",
  "and so on",
]

// Words that name internal implementation, which the user cannot see. User-visible technology that
// is part of the user's task (a web address, a feed, a login) is deliberately not listed.
export const INTERNAL = [
  "database",
  "db",
  "table",
  "row",
  "rows",
  "queue",
  "api",
  "endpoint",
  "backend",
  "back-end",
  "server",
  "schema",
  "sql",
  "json",
  "cache",
  "class",
  "function",
  "method",
  "library",
  "framework",
  "microservice",
  "redis",
  "postgres",
  "sqlite",
  "regex",
  "hash",
  "stored",
  "persisted",
]

const word = (w: string) =>
  new RegExp(
    `(?<![\\w-])${w.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}(?![\\w-])`,
    "i",
  )

export function lint(spec: string): Result {
  const reasons: Reason[] = []
  const add = (code: string, message: string, where: string) =>
    reasons.push(refuse(code, message, where))

  // Duplicate ids anywhere in the spec.
  const seen = new Map<string, number>()
  let fenced = false
  for (const l of body(spec).replace(COMMENT, "").split("\n")) {
    if (l.startsWith("```")) fenced = !fenced
    if (fenced) continue
    const id = /\{#([A-Za-z0-9-]+)\}\s*$/.exec(l)?.[1] ??
      /^- ([A-Z]+-\d+(?:\/[A-Z]+-\d+)?):/.exec(l)?.[1]
    if (id) seen.set(id, (seen.get(id) ?? 0) + 1)
  }
  for (const [id, n] of seen) {
    if (n > 1) add("duplicate-id", `id ${id} is used ${n} times`, id)
  }

  const fields = new Map(extractFields(spec).map((f) => [f.id, f]))
  for (const sc of scenarios(spec)) {
    if (sc.criteria.length === 0) {
      add("scenario-no-criteria", `${sc.id} has no acceptance criteria`, sc.id)
    }
    for (const ac of sc.criteria) {
      const where = ac.id
      const f = fields.get(ac.id)!
      // Hard-wrapping is formatting, not structure: continuation lines join into one statement.
      if (
        f.text.split("\n").slice(1).some((l) => /^\s*([-*]|\d+\.)\s/.test(l))
      ) {
        add(
          "not-one-line",
          "a criterion is one statement; nested lines or lists are not allowed",
          where,
        )
      }
      const t = ac.text
      if (/[.!?]\s+[A-Z]/.test(t)) {
        add(
          "not-one-sentence",
          "a criterion is one sentence; split extra sentences into their own criteria",
          where,
        )
      }
      const g = /^Given\b/.exec(t),
        w = /,\s*when\b/.exec(t),
        th = /,\s*then\b/.exec(t)
      if (!g || !w || !th || !(w.index < th.index) || !/\.$/.test(t)) {
        add(
          "grammar",
          "write one line: Given <context>, when <actor event>, then <observable outcome>.",
          where,
        )
      } else {
        if (
          (t.match(/,\s*when\b/g) ?? []).length > 1 ||
          (t.match(/,\s*then\b/g) ?? []).length > 1
        ) {
          add(
            "not-one-behavior",
            "more than one when or then; split into separate criteria",
            where,
          )
        }
        const whenClause = t.slice(w.index, th.index)
        if (
          /\b(the )?(system|app|application|server|backend|service)\b/i.test(
            whenClause,
          )
        ) {
          add(
            "system-actor",
            "the when-clause must be something a person does, not the system",
            where,
          )
        }
        if (
          /\b(is|are|gets|get) (stored|saved|persisted|written|inserted|logged)\b/i
            .test(
              t.slice(th.index),
            )
        ) {
          add(
            "system-state-outcome",
            "the then-clause must be something a person can observe, not a system-state change",
            where,
          )
        }
      }
      if (/\bshall\b/i.test(t)) {
        add(
          "ears-shall",
          "'shall' belongs to derived requirements, not to the scenario line",
          where,
        )
      }
      if (/\b(implement|implementation|refactor)\b/i.test(t)) {
        add(
          "build-directive",
          "scenario lines describe behavior, not build instructions",
          where,
        )
      }
      if (/\b(developer|tester|qa|engineer)\b/i.test(t)) {
        add(
          "internal-actor",
          "a developer or tester is not an actor in a user scenario",
          where,
        )
      }
      for (const v of VAGUE) {
        if (word(v).test(t)) {
          add(
            "vague-term",
            `"${v}" cannot be tested; state a pass condition`,
            where,
          )
        }
      }
      for (const v of INTERNAL) {
        if (word(v).test(t)) {
          add(
            "internal-term",
            `"${v}" names internal implementation; say what the user sees`,
            where,
          )
        }
      }
    }
  }
  return fromReasons(reasons)
}

export const specPathOf = (arg: string) => arg.endsWith(".md") ? arg : join(arg, "spec.md")

if (import.meta.main) {
  const { pos } = parseArgs(Deno.args)
  finish(lint(Deno.readTextFileSync(specPathOf(pos[0] ?? "."))), "lint-gwt")
}
