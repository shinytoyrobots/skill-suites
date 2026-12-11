# idea — from a product idea to an approved spec

The `idea-` suite takes one product idea from a hypothesis you write to a product spec you approve. You write the claim and the result that would prove it wrong. The agent asks questions, records your answers word for word, drafts the spec, and has a separate reviewer read it. Scripts check the mechanical conditions at each stage, such as complete fields, matching ids and a pushed tag, and refuse with a named reason. The approved spec is plain Markdown in Given/When/Then form and names no build tool, so you can hand `spec.md` to any team or coding agent.

Here is a short extract from the worked example in [`_shared/tests/fixtures/lending/`](_shared/tests/fixtures/lending/). The idea: neighbors in one apartment building lend tools through a shared list.

> **Kill condition:** Fewer than 3 households list anything in the first 7 days.
>
> **SCN-001/AC-01:** Given a resident owns a tool she rarely uses, when she gives it a name and a one-line description and lists it, then it appears on the building list straight away with her first name.

| Skill | Does |
|---|---|
| `idea-open` | Interviews you into a hypothesis record, one question per turn, and freezes it as a git tag pushed to your remote. Resumes an unfinished record. Changes a frozen one only by recorded amendment. |
| `idea-spec` | Derives a spec from the frozen record, checks it, has a separate reviewer judge it, and records your approval of that exact revision. Revises the spec after review, and re-derives it after an amendment. |

```text
  idea-open                          idea-spec
  ---------                          ---------
  1. Interview -> record.md          3. Draft -> spec.md
     (you confirm each field)           (you confirm each field)
                                     4. A separate reviewer reads it
  2. PAUSE: you approve the freeze.  5. PAUSE: you approve this exact
     The tag is pushed and verified.    revision (spec.approval.yaml)
```

The two pauses cannot be skipped. A record that is not frozen cannot become a spec, and approval refuses without a current review of exactly this spec.

## Rules the suite enforces

- **You write three things:** the claim, the kill condition and the learning sentence. The agent is instructed never to offer wording for them. Scripts record who wrote each field and refuse to freeze a field you have not confirmed.
- **Freezing is a git tag.** The tag is `frozen-<slug>-v<N>`. The commit holds only the record folder and is pushed to `origin` with the tag, then verified there. If any step fails, the commit, the tag and the edits are rolled back.
- **Later changes are amendments**, tagged `amendment-<slug>-<n>`. An amendment makes the spec stale until it is re-derived and approved again.
- **The record wins.** If the spec and the record disagree, the record is right.
- **Approval is a file, not a tag.** `spec.approval.yaml` pins the spec's revision and content hash. Any later edit voids it.
- **The reviewer is not the author.** A separate subagent reviews the spec without seeing the drafter's reasoning. It reads READY, MINOR REVISIONS or BLOCKING REVISIONS. A blocking review cannot be accepted. If the host cannot launch a subagent, the review runs inline, the record says so, and approval needs your explicit acceptance.
- **Judgment, not proof.** Scripts prove ids, copied text and numbers. They cannot prove a scenario is the right one, and the reviewer's findings are a reading.

## Where it writes

- `records/<date>-<slug>/` in the product's own repository, started from the repository root. A record folder holds `record.md` and `record.meta.yaml` (who wrote and confirmed each field), `amendment-<n>.md` and its meta file, `spec.md`, `spec.meta.yaml`, `spec.review.yaml` and `spec.approval.yaml`.
- Git commits and tags in that repository. Freezing and amendments push to the remote named `origin` that you add yourself; the suite never creates a remote. Spec files are committed and pushed only if you say yes.
- Nothing in your home directory, and no environment variables to set.

## What the host needs

- A host that can run shell commands and, for the independent review, launch a subagent.
- [Deno](https://deno.com) 2 and git on the path. Scripts run with scoped permissions: read and write files, and only `git` as a subprocess, with no network access of their own. On first use Deno downloads two standard-library modules from JSR and caches them, and `git` does the pushing.
- A git remote you can push to, such as an empty private repository.

## Install

```sh
claude plugin marketplace add shinytoyrobots/skill-suites
claude plugin install skill-suites-idea@skill-suites
```

Or install the skills on their own with `npx skills add shinytoyrobots/skill-suites --skill idea-open --skill idea-spec`. `idea-spec` needs a record that `idea-open` froze, and each skill carries its own copy of the scripts it runs.

## First run

1. Make a folder for the product, such as `my-idea`, and start your host inside it. An empty folder is right for a new idea.
2. Ask for `idea-open new`. It checks that the folder is a git repository root, and offers to make it one if it is not. It then asks what exists today: nothing, a product you want to change, or a product changing direction.
3. Answer the interview. Early on you pick a short name for the idea, such as `elm-court-lending`. That is the `<slug>` in later requests. If you stop partway, ask for `idea-open resume <slug>`.
4. Before you freeze, add your remote: `git remote add origin <your-repository-url>`. The skill refuses to freeze without a reachable `origin`.
5. Approve the freeze when asked. You should see a note that `frozen-<slug>-v1` was pushed and verified.
6. Ask for `idea-spec new <slug>`, confirm each field, take the review, then `idea-spec approve <slug>`. You should see `spec.approval.yaml` in the record folder.

## Not included

- **No learning loop.** There is no outcome capture or verdict step after the build.
- **One entry route.** You write the hypothesis yourself. Agent-researched hypotheses are not built.
- **Three situations.** New ideas, features and pivots. Rewrites, removals and replatforming are refused. Only a new idea has been run end to end.
- **No converters.** The approved spec is the tool-neutral deliverable. Nothing reshapes it for a particular build tool.
- **Thin evidence.** One end-to-end run, on one new idea. Whether an unfamiliar team can build from the spec has not been tested, and neither has the design's hunch that user-focused specs make better products.

## License

Apache-2.0. See the repository [LICENSE](../../LICENSE).
