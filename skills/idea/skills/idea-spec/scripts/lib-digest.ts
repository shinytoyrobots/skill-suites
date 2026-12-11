// Digests that bind approvals and reviews to the exact files they were given for.
import { sha256 } from "./lib-parse.ts"
import { sidecarPath } from "./lib-sidecar.ts"
import { git } from "./lib-git.ts"
import type { Layout } from "./lib-record.ts"

/** SHA-256 over the whole spec file plus its sidecar. Any edit, deletion or reordering changes it. */
export async function specDigest(specPath: string): Promise<string> {
  const spec = Deno.readTextFileSync(specPath)
  let sc = ""
  try {
    sc = Deno.readTextFileSync(sidecarPath(specPath))
  } catch { /* an absent sidecar digests as empty and fails check-spec separately */ }
  return await sha256(`${spec}\n---sidecar---\n${sc}`)
}

/** The commit each pinned record tag points at right now. */
export function pinCommits(
  l: Layout,
  pin: { base: string; amendments: string[] },
): Record<string, string> {
  return Object.fromEntries(
    [pin.base, ...pin.amendments].map((t) => [t, git(l.root, ["rev-parse", `${t}^{commit}`]).out]),
  )
}
