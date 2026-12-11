// Thin git wrapper. Scripts only ever shell out to `git` (deno.json grants --allow-run=git).

export type GitResult = { ok: boolean; out: string; err: string }

export function git(cwd: string, args: string[]): GitResult {
  const p = new Deno.Command("git", {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).outputSync()
  const td = new TextDecoder()
  return {
    ok: p.success,
    out: td.decode(p.stdout).trim(),
    err: td.decode(p.stderr).trim(),
  }
}

export function repoRoot(dir: string): string | null {
  const r = git(dir, ["rev-parse", "--show-toplevel"])
  return r.ok ? r.out : null
}

export function hasRemote(cwd: string, name: string): boolean {
  const r = git(cwd, ["remote"])
  return r.ok && r.out.split("\n").includes(name)
}

export function tagExists(cwd: string, tag: string): boolean {
  return git(cwd, ["rev-parse", "-q", "--verify", `refs/tags/${tag}`]).ok
}

export function tagsMatching(cwd: string, pattern: string): string[] {
  const r = git(cwd, ["tag", "--list", pattern])
  return r.ok && r.out ? r.out.split("\n") : []
}

/** File content at a tag, or null when the tag or path does not exist. */
export function showAt(
  cwd: string,
  tag: string,
  repoPath: string,
): string | null {
  const r = git(cwd, ["show", `${tag}:${repoPath}`])
  return r.ok ? r.out + "\n" : null
}

export function relPath(root: string, abs: string): string {
  return abs.startsWith(root + "/") ? abs.slice(root.length + 1) : abs
}

/** Repo-relative paths of the given files that exist, for staging exactly those and nothing else. */
export function existingPaths(root: string, files: string[]): string[] {
  return files.filter((f) => {
    try {
      Deno.statSync(f)
      return true
    } catch {
      return false
    }
  }).map((f) => relPath(root, f))
}
