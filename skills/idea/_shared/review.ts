// Records the verdict of the independent spec review, bound to the exact spec it reviewed, and
// verifies that a review still applies. Approval requires a current, non-blocking review.
//   review.ts record <record-dir> --verdict READY|MINOR|BLOCKING --reviewer <name> --isolated yes|no
//   review.ts accept <record-dir> --by "Name" --findings-file <file>
//   review.ts verify <record-dir> [--accept-inline]
// A MINOR review can be accepted knowingly: the person names the findings they carry (one per line,
// each also written into the spec as a non-blocking open item) and the acceptance is bound to the
// spec as it stands then. Edits after the acceptance void it; a BLOCKING review is never accepted.
import { join } from "@std/path"
import { parse, stringify } from "@std/yaml"
import { parseArgs, today } from "./lib-args.ts"
import { effectiveRecord, isReason, type Layout, layout } from "./lib-record.ts"
import { pinCommits, specDigest } from "./lib-digest.ts"
import { finish, ok, type Reason, refuse, type Result } from "./lib-refusal.ts"

type Review = {
  verdict?: string
  reviewer?: string
  isolated?: boolean
  date?: string
  "spec-sha256"?: string
  "record-commits"?: Record<string, string>
  accepted?: {
    by: string
    date: string
    "spec-sha256": string
    "record-commits": Record<string, string>
    findings: string[]
  }
}

export async function verifyReview(l: Layout, acceptInline = false): Promise<Result> {
  let r: Review
  try {
    r = parse(Deno.readTextFileSync(join(l.dir, "spec.review.yaml"))) as Review
  } catch {
    return {
      ok: false,
      reasons: [
        refuse(
          "review-missing",
          "no independent review of this spec is recorded; run the reviewer first",
        ),
      ],
    }
  }
  const reasons: Reason[] = []
  const eff = effectiveRecord(l)
  const digest = await specDigest(join(l.dir, "spec.md"))
  const commits = JSON.stringify(pinCommits(l, eff.pin))
  const reviewedThis = r["spec-sha256"] === digest &&
    JSON.stringify(r["record-commits"]) === commits
  const a = r.accepted
  const acceptedThis = r.verdict === "MINOR REVISIONS" && !!a && a["spec-sha256"] === digest &&
    JSON.stringify(a["record-commits"]) === commits
  if (!reviewedThis && !acceptedThis) {
    reasons.push(
      refuse(
        "review-stale",
        "the spec or the record changed after it was reviewed; review it again, or, if the review was MINOR, accept its findings knowingly (review.ts accept)",
      ),
    )
  }
  if (reviewedThis && r.verdict === "MINOR REVISIONS" && !acceptedThis) {
    reasons.push(
      refuse(
        "review-minor-unaccepted",
        "the review found minor revisions that were neither fixed nor knowingly accepted; fix them and review again, or accept the findings (review.ts accept)",
      ),
    )
  }
  if (r.verdict === "BLOCKING") {
    reasons.push(
      refuse("review-blocking", "the review found blocking revisions; revise and review again"),
    )
  }
  if (r.isolated !== true && !acceptInline) {
    reasons.push(
      refuse(
        "review-not-isolated",
        "the review was run by the author, not a separate reader; pass --accept-inline-review only if the person knowingly accepts that",
      ),
    )
  }
  const notes = [
    `review ${r.verdict} by ${r.reviewer} on ${r.date}${r.isolated ? "" : " (not isolated)"}`,
  ]
  if (!reviewedThis && acceptedThis && a) {
    notes.push(
      `the MINOR review was accepted knowingly by ${a.by} on ${a.date}, with ${a.findings.length} finding(s) carried`,
    )
  }
  return reasons.length ? { ok: false, reasons } : ok(notes)
}

async function acceptReview(l: Layout, flags: Record<string, string | true>): Promise<Result> {
  const fail = (code: string, msg: string): Result => ({ ok: false, reasons: [refuse(code, msg)] })
  const by = flags.by
  if (typeof by !== "string" || by.trim() === "" || /[\n\r]/.test(by)) {
    return fail("approver-required", "--by must name the person who accepts the findings")
  }
  if (typeof flags["findings-file"] !== "string") {
    return fail("usage", "--findings-file <file> is required: one carried finding per line")
  }
  let findings: string[]
  try {
    findings = Deno.readTextFileSync(flags["findings-file"]).split("\n").map((x) => x.trim())
      .filter(Boolean)
  } catch {
    return fail("usage", `cannot read ${flags["findings-file"]}`)
  }
  if (!findings.length) {
    return fail("findings-required", "name at least one finding; a review with none is READY")
  }
  const path = join(l.dir, "spec.review.yaml")
  let r: Review
  try {
    r = parse(Deno.readTextFileSync(path)) as Review
  } catch {
    return fail("review-missing", "no review is recorded; run the reviewer first")
  }
  if (r.verdict !== "MINOR REVISIONS") {
    return fail(
      "accept-not-minor",
      `only a MINOR review can be accepted; this one is ${r.verdict}. A blocking review must be revised, and a READY one needs no acceptance`,
    )
  }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  r.accepted = {
    by: by.trim(),
    date: today(),
    "spec-sha256": await specDigest(join(l.dir, "spec.md")),
    "record-commits": pinCommits(l, eff.pin),
    findings,
  }
  Deno.writeTextFileSync(path, stringify(r as Record<string, unknown>))
  return ok([
    `accepted the MINOR review with ${findings.length} finding(s) carried, as ${by.trim()}`,
  ])
}

export async function run(argv: string[]): Promise<Result> {
  const { pos, flags } = parseArgs(argv, ["accept-inline"])
  const [cmd, dir] = pos
  const l = layout(dir ?? ".")
  if (isReason(l)) return { ok: false, reasons: [l] }
  if (cmd === "verify") return await verifyReview(l, flags["accept-inline"] === true)
  if (cmd === "accept") return await acceptReview(l, flags)
  if (cmd !== "record") {
    return {
      ok: false,
      reasons: [refuse("usage", "review.ts <record|accept|verify> <record-dir>")],
    }
  }
  const verdict =
    { READY: "READY", MINOR: "MINOR REVISIONS", BLOCKING: "BLOCKING" }[String(flags.verdict)]
  if (!verdict) {
    return {
      ok: false,
      reasons: [refuse("verdict-invalid", "--verdict must be READY, MINOR or BLOCKING")],
    }
  }
  if (typeof flags.reviewer !== "string" || (flags.isolated !== "yes" && flags.isolated !== "no")) {
    return {
      ok: false,
      reasons: [refuse("usage", "--reviewer <name> and --isolated yes|no are required")],
    }
  }
  const eff = effectiveRecord(l)
  if (eff.reasons.length) return { ok: false, reasons: eff.reasons }
  const review: Review = {
    verdict,
    reviewer: flags.reviewer,
    isolated: flags.isolated === "yes",
    date: today(),
    "spec-sha256": await specDigest(join(l.dir, "spec.md")),
    "record-commits": pinCommits(l, eff.pin),
  }
  Deno.writeTextFileSync(
    join(l.dir, "spec.review.yaml"),
    stringify(review as Record<string, unknown>),
  )
  return ok([`recorded ${verdict}`])
}

if (import.meta.main) finish(await run(Deno.args), "review")
