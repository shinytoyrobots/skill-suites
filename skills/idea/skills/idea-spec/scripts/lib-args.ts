import { dirname, fromFileUrl, join } from "@std/path"

// Minimal flag parser: `--key value`, `--flag`, and positionals.
export function parseArgs(argv: string[], bool: string[] = []): {
  pos: string[]
  flags: Record<string, string | true>
} {
  const pos: string[] = []
  const flags: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith("--")) {
      const k = a.slice(2)
      if (
        bool.includes(k) || i + 1 >= argv.length || argv[i + 1].startsWith("--")
      ) flags[k] = true
      else flags[k] = argv[++i]
    } else pos.push(a)
  }
  return { pos, flags }
}

export const today = () => new Date().toISOString().slice(0, 10)

/**
 * Path of a bundled template. Installed, templates sit in the skill's assets/ folder beside scripts/.
 * In the suite's own source, _shared keeps them next to the scripts, which is the fallback.
 */
export function templatePath(name: string): string {
  const here = dirname(fromFileUrl(import.meta.url))
  const installed = join(here, "..", "assets", name)
  try {
    Deno.statSync(installed)
    return installed
  } catch {
    return join(here, name)
  }
}
