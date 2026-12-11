// A refusal always names its reason (design section 6, "refuse with named reasons").

export type Reason = { code: string; message: string; where?: string }

export type Result = { ok: true; notes?: string[] } | {
  ok: false
  reasons: Reason[]
}

export const ok = (notes?: string[]): Result => ({ ok: true, notes })

export const refuse = (
  code: string,
  message: string,
  where?: string,
): Reason => ({
  code,
  message,
  where,
})

export function fromReasons(reasons: Reason[]): Result {
  return reasons.length === 0 ? ok() : { ok: false, reasons }
}

export function formatReason(r: Reason): string {
  return `REFUSED ${r.code}${r.where ? ` [${r.where}]` : ""}: ${r.message}`
}

export const formatReasonList = (rs: Reason[]): string[] => rs.map(formatReason)

/** Prints the outcome the way every script does and exits non-zero on a refusal. */
export function finish(result: Result, label: string): never {
  if (result.ok) {
    for (const n of result.notes ?? []) console.log(n)
    console.log(`OK ${label}`)
    Deno.exit(0)
  }
  for (const r of result.reasons) console.error(formatReason(r))
  Deno.exit(1)
}
