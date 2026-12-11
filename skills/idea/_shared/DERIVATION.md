# Derivation: idea

Ported from a private repository's `idea-to-spec` plugin (version 0.1.0-dev, its `main` at commit 5865a3b). Edited here from now on; the two are allowed to diverge.

## Deliberate differences

- **Two skills, not three.** `idea-convert` and its two converters (one for a build tool outside this repository, one for a third-party product-spec layout drawn from public pages and never confirmed by that vendor) are not shipped. The approved spec is the deliverable. The converter preflight step and the converter-specific wording in `idea-spec` were removed with them.
- **Self-contained skills.** The source kept one `scripts/` folder at the plugin root with a `lib/` subfolder. Here the scripts live flat in `_shared/` (`lib-*.ts` for the former `lib/`) and are vendored into each skill that runs them, with `deno.json` and `deno.lock`. Templates live in each skill's `assets/`; `lib-args.ts` finds them there and falls back to the folder beside the scripts when the suite's own tests run.
- **The reviewer is a reference file.** The source registered `idea-spec-reviewer` as a plugin agent. Here its instructions are `references/idea-spec-reviewer.md`, and `idea-spec` launches a fresh read-only subagent with them, or follows them inline and says so.
- **No plugin-root variable.** Skills locate their scripts from the folder that holds `SKILL.md`.
- **License** is Apache-2.0 here (MIT in the source; same author).

## Tests

`_shared/tests/` holds the Deno tests and the lending-example fixtures. Run them from the repository root:

```sh
deno test --config skills/idea/_shared/tests/deno.json --allow-read --allow-write --allow-run=git,deno --deny-net skills/idea/_shared/tests/
```

They are not installed with any skill.
