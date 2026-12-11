// Commit, tag and push as one step that either completes or leaves nothing behind.
import { git, tagExists } from "./lib-git.ts"
import { refuse, type Result } from "./lib-refusal.ts"

export type PublishPlan = {
  root: string
  /** Files to stage and commit, relative to the repo root. Nothing else is touched. */
  paths: string[]
  message: string
  tag: string
  tagMessage: string
  remote: string
  /** Files edited before publishing, with their original text, restored if publishing fails. */
  originals: Map<string, string>
}

/**
 * Commits only `rel`, creates an annotated tag, and pushes the commit and tag atomically. If any
 * step before the push is verified fails, the local commit, tag and edited files are rolled back,
 * so a retry starts from a clean draft. (A rejected atomic push publishes nothing.)
 */
export function publish(p: PublishPlan): Result {
  // HEAD may not exist yet (a repository with no commit): remember that, and the index as the person left it.
  const head0 = git(p.root, ["rev-parse", "-q", "--verify", "HEAD"])
  const index0 = git(p.root, ["write-tree"])
  const rollback = () => {
    if (tagExists(p.root, p.tag)) git(p.root, ["tag", "-d", p.tag])
    if (head0.ok) git(p.root, ["reset", "-q", "--mixed", head0.out])
    else git(p.root, ["update-ref", "-d", "HEAD"])
    // Put back the staged state exactly, including partly staged files; the working tree is not touched.
    if (index0.ok) git(p.root, ["read-tree", index0.out])
    for (const [path, text] of p.originals) Deno.writeTextFileSync(path, text)
  }
  const fail = (code: string, msg: string): Result => {
    rollback()
    return {
      ok: false,
      reasons: [
        refuse(
          code,
          `${msg}. Nothing was kept: the record is back to its draft state.`,
        ),
      ],
    }
  }
  for (
    const step of [
      ["add", "--", ...p.paths],
      ["commit", "-q", "-m", p.message, "--", ...p.paths],
      ["tag", "-a", p.tag, "-m", p.tagMessage],
    ]
  ) {
    const r = git(p.root, step)
    if (!r.ok) return fail("git-failed", `git ${step[0]} failed: ${r.err}`)
  }
  const push = git(p.root, ["push", "-q", "--atomic", p.remote, "HEAD", p.tag])
  if (!push.ok) {
    return fail(
      "push-failed",
      `the push to ${p.remote} was rejected: ${push.err}`,
    )
  }
  const local = git(p.root, ["rev-parse", `${p.tag}^{}`]).out
  const remoteRef = git(p.root, ["ls-remote", p.remote, `refs/tags/${p.tag}^{}`]).out.split(
    /\s+/,
  )[0]
  if (!remoteRef || remoteRef !== local) {
    return {
      ok: false,
      reasons: [
        refuse(
          "remote-tag-missing",
          `${p.tag} was pushed but ${p.remote} does not show it at the frozen commit; check the remote before continuing`,
        ),
      ],
    }
  }
  return { ok: true, notes: [`tag ${p.tag} verified on ${p.remote}`] }
}
