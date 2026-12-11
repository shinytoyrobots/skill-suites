// Records a person's approval of a named spec revision, or verifies that the spec still matches it.
//   approve.ts <record-dir> --by "Name" [--date YYYY-MM-DD]
//   approve.ts <record-dir> --verify
// The digest covers the whole spec file plus its sidecar, so any edit, deletion or reordering
// voids the approval even when every per-field confirmation still passes.
import { join } from "@std/path"
import { parse, stringify } from "@std/yaml"
import { parseArgs, today } from "./lib-args.ts"
import { frontmatter } from "./lib-parse.ts"
import { effectiveRecord, isReason, layout } from "./lib-record.ts"
import { pinCommits, specDigest } from "./lib-digest.ts"
import { verifyReview } from "./review.ts"
import { git } from "./lib-git.ts"
import { checkSpec } from "./check-spec.ts"
import { lint } from "./lint-gwt.ts"
import { finish, ok, type Reason, refuse, type Result } from "./lib-refusal.ts"

export async function verifyApproval(dir: string): Promise<Result> {
  const l = layout(dir)
  if (isReason(l)) return { ok: false, reasons: [l] }
  let approval: {
    "record-commits"?: Record<string, string>
    "spec-sha256"?: string
    approver?: string
    date?: string
    revision?: number
  }
  try {
    approval = parse(
      Deno.readTextFileSync(join(l.dir, "spec.approval.yaml")),
    ) as typeof approval
  } catch {
    return {
      ok: false,
      reasons: [
        refuse(
          "not-approved",
          "no spec.approval.yaml: nobody has approved this spec",
        ),
      ],
    }
  }
  let digest: string
  try {
    digest = await specDigest(join(l.dir, "spec.md"))
  } catch {
    return { ok: false, reasons: [refuse("no-spec", "spec.md is missing")] }
  }
  // The tags the spec was approved against must still point at the same commits.
  for (const [tag, sha] of Object.entries(approval["record-commits"] ?? {})) {
    const now = git(l.root, ["rev-parse", "-q", "--verify", `${tag}^{commit}`]).out
    if (now !== sha) {
      return {
        ok: false,
        reasons: [
          refuse(
            "record-tag-moved",
            `tag ${tag} pointed at ${
              sha.slice(0, 8)
            } when the spec was approved and now points at ${
              now ? now.slice(0, 8) : "nothing"
            }; the record behind this spec has changed`,
          ),
        ],
      }
    }
  }
  if (approval["spec-sha256"] !== digest) {
    return {
      ok: false,
      reasons: [
        refuse(
          "spec-changed-since-approval",
          `the spec or its sidecar changed after ${approval.approver} approved revision ${approval.revision} on ${approval.date}; revise, recheck and re-approve`,
        ),
      ],
    }
  }
  // The record must not have gained a tag (a new amendment or freeze) since the approval.
  const eff = effectiveRecord(l)
  const now0 = [eff.pin.base, ...eff.pin.amendments].filter(Boolean).sort()
  const was0 = Object.keys(approval["record-commits"] ?? {}).sort()
  if (now0.join(",") !== was0.join(",")) {
    return {
      ok: false,
      reasons: [
        refuse(
          "record-amended",
          `the record now has ${now0.join(", ")} but this spec was approved against ${
            was0.join(", ")
          }; re-derive the spec, then review and approve it again`,
        ),
      ],
    }
  }
  return ok([
    `approved by ${approval.approver} on ${approval.date}, revision ${approval.revision}`,
  ])
}

export async function run(argv: string[]): Promise<Result> {
  const { pos, flags } = parseArgs(argv, ["verify", "offline", "accept-inline-review"])
  const dir = pos[0] ?? "."
  if (flags.verify === true) return await verifyApproval(dir)
  const l = layout(dir)
  if (isReason(l)) return { ok: false, reasons: [l] }
  const by = flags.by
  if (typeof by !== "string" || by.trim() === "") {
    return {
      ok: false,
      reasons: [
        refuse(
          "approver-required",
          "--by must name the person approving this revision",
        ),
      ],
    }
  }
  const specPath = join(l.dir, "spec.md")
  let spec: string
  try {
    spec = Deno.readTextFileSync(specPath)
  } catch {
    return { ok: false, reasons: [refuse("no-spec", "spec.md is missing")] }
  }
  const review = await verifyReview(l, flags["accept-inline-review"] === true)
  if (!review.ok) return review
  const checked = await checkSpec(l.dir, { handoff: true, offline: flags.offline === true })
  const linted = lint(spec)
  const reasons: Reason[] = [
    ...(checked.ok ? [] : checked.reasons),
    ...(linted.ok ? [] : linted.reasons),
  ]
  if (reasons.length) return { ok: false, reasons }

  const fm = frontmatter(spec)
  const eff = effectiveRecord(l)
  let reviewDoc: { verdict?: string; accepted?: { by: string; findings: string[] } } = {}
  try {
    reviewDoc = parse(Deno.readTextFileSync(join(l.dir, "spec.review.yaml"))) as typeof reviewDoc
  } catch { /* verifyReview already required it */ }
  const carried = reviewDoc.verdict === "MINOR REVISIONS" ? reviewDoc.accepted : undefined
  const approval = {
    approver: by,
    date: typeof flags.date === "string" ? flags.date : today(),
    revision: fm.revision,
    "record-pin": eff.pin,
    "record-commits": pinCommits(l, eff.pin),
    "spec-sha256": await specDigest(specPath),
    "review-verdict": reviewDoc.verdict,
    ...(carried ? { "review-accepted-by": carried.by, "carried-findings": carried.findings } : {}),
  }
  Deno.writeTextFileSync(
    join(l.dir, "spec.approval.yaml"),
    stringify(approval),
  )
  return ok([
    `approved revision ${fm.revision} as ${by}`,
    ...(carried ? [`with ${carried.findings.length} accepted review finding(s) carried`] : []),
  ])
}

if (import.meta.main) finish(await run(Deno.args), "approve")
