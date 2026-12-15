# Local issue plans

A local issue plan carries a started issue's working specification, confirmed
user decisions, software-quality decisions, test seams, slice plan, and
progress across threads, model switches, and context resets.

Skills link this file instead of restating the path, exclusion, and lookup
rules.

## Authority

A local plan file is working state, not a source of truth and not a parallel
backlog. The GitHub issue, its newer comments, and any explicitly approved
issue-linked specification remain authoritative.

- Always check the GitHub issue when resuming work. Reconcile newer issue
  edits or comments against the local plan file.
- Never require a local plan file to exist. Every downstream skill must still
  work on a branch started without one.
- Never write secret values, tokens, credentials, or contents of protected
  files listed in `docs/agents/verification.md` into a plan file.

## Where plan files live and how they are named

Store each plan file under `.plans/` at the root of the affected Git
repository's active worktree (`git -C <repo> rev-parse --show-toplevel`).

Pick the filename from the issue tracker that owns the issue:

- When the issue belongs to that repository's own GitHub tracker (for example,
  `acme/web#151` inside `web`), use `.plans/issue-<number>.md`.
- When the branch tracks an issue from another repository's tracker (for
  example, an `acme/product#42` umbrella without a child issue inside `web`),
  or when `.plans/issue-<number>.md` already exists in that worktree for a
  different issue URL, use `.plans/<tracker-repo-lowercase>-<number>.md` (for
  example, `.plans/product-42.md`).

For multi-repository work:

- Save a plan file in each affected repository's active worktree so every
  repository stays self-contained when opened standalone.
- When separate child issues exist (such as `acme/web#151` and
  `acme/mobile#393`), name each repository's file after its own child issue
  and link the umbrella and companion issues inside the file.
- When one umbrella issue spans several repositories without child issues,
  save `.plans/<tracker-repo-lowercase>-<number>.md` in each affected
  repository's worktree, list all slices with their owning component and
  repository, and note the companion worktrees that hold sibling copies. Each
  repository owns and updates its own slices in its local copy. Before
  editing, when companion repositories are accessible in the same workspace,
  check their sibling plan files for newer shared
  `User decisions and alignment` entries or boundary contract changes, and
  propagate newly confirmed shared decisions to accessible sibling copies (or
  record any inaccessible companion repository in the progress log).

## Exclude `.plans/` locally without touching `.gitignore`

Never add `.plans/` to `.gitignore`, never stage or commit `.plans/`, and never
force-add it with `git add -f`.

Do not hardcode `.git/info/exclude`. In a linked Git worktree, `.git` is a
regular file rather than a directory, so writing to `.git/info/exclude` fails.
Resolve the exclude file through Git with `--path-format=absolute` (Git 2.31+)
so the command works from any working directory, in both primary checkouts and
linked worktrees:

```bash
exclude_file=$(git -C <repo> rev-parse --path-format=absolute --git-path info/exclude)
mkdir -p "$(dirname "$exclude_file")"
if [ ! -f "$exclude_file" ] || ! tr -d '\r' < "$exclude_file" | grep -Eq '^/?\.plans/?$'; then
  if [ -s "$exclude_file" ] && [ "$(tail -c 1 "$exclude_file" | wc -l)" -eq 0 ]; then
    printf '\n' >> "$exclude_file"
  fi
  printf '/.plans/\n' >> "$exclude_file"
fi
git -C <repo> check-ignore -q ':/.plans/'
```

Run this before creating `.plans/` or writing a plan file.

- In a linked worktree, `--git-path info/exclude` resolves to
  `<git-common-dir>/info/exclude`, which Git applies to the primary checkout
  and every linked worktree of that repository.
- Use Git's top-level pathspec `':/.plans/'` in `check-ignore` so the check
  resolves against the repository root even when `<repo>` points to a nested
  subdirectory.
- If `git -C <repo> check-ignore -q ':/.plans/'` exits non-zero, stop and
  report the failure instead of writing an unignored file into the worktree.
- Because `/.plans/` is ignored before the file is created, writing or updating
  a plan file keeps `git status` clean and does not trigger dirty-worktree
  checks.
- To verify that nothing under `.plans/` is tracked, staged, or unignored from
  any directory inside `<repo>`, run both commands below and require empty
  output from each:

```bash
git -C <repo> ls-files -- ':/.plans'
git -C <repo> status --porcelain=v1 --untracked-files=all -- ':/.plans'
```

## Branch description link

When `start-issue` records metadata in the local Git branch description
(`git -C <repo> config "branch.<branch>.description"`), include the plan path
relative to that repository's worktree root:

```text
Issue: <full GitHub issue URL>
Base: <base-ref> (<base-commit-sha>)
Plan: .plans/<filename>.md
```

## Finding an existing plan

Follow this lookup order inside the target repository:

1. Read the current branch description with
   `git -C <repo> config --get "branch.<branch>.description"` to note any
   recorded `Plan:` relative path.
2. Scan the current worktree (`<worktree-root>/`) and every other worktree
   listed by `git -C <repo> worktree list --porcelain` for candidate plan files
   matching the recorded `Plan:` path, `.plans/issue-<number>.md`, or
   `.plans/<tracker-repo-lowercase>-<number>.md` whose `Issue:` URL matches the
   exact resolved GitHub issue. Ignore copies marked `Superseded by:` unless no
   active copy exists.
3. When more than one active copy matches across worktrees, compare their
   `Updated:` ISO-8601 timestamps (falling back to file modification time and
   the `Progress log` when timestamps are equal or absent):
   - If one copy is strictly newer and cleanly extends the older copy, prefer
     the newer copy.
   - If two active copies contain conflicting user decisions or diverging slice
     statuses, stop and ask the user to reconcile them before editing.
4. Use the selected active copy according to the workflow:
   - Read-only skills (`verify-work`, `prepare-pr`) read the selected copy in
     place without copying or editing it.
   - Editing workflows (`start-issue`, `implement`, `implement-slice`) ensure
     `/.plans/` is excluded, copy the selected plan into the current worktree's
     `.plans/` path when it came from another worktree, update the local copy's
     `Updated:` timestamp going forward, and add a
     `Superseded by: <current-worktree-path> (<ISO-8601 timestamp>)` line to
     the header of the old copy (when writable) so future lookups do not treat
     it as a competing active copy.
5. Reconcile the selected plan with any in-thread handoff and with the live
   GitHub issue. Newer GitHub issue edits and comments override stale local
   plan text.

## Required plan sections

Keep the plan concise, plain, and self-contained. Link GitHub objects per the
[GitHub reference rules](github-references.md).

```markdown
# <owner>/<repo>#<number>: <title>

- Issue: <full GitHub issue URL>
- Repository: <owning repository>
- Branch: `<branch-name>`
- Base: `<base-ref>` (`<base-commit-sha>`)
- Related: <umbrella, parent, child, or blocking issue links, or None>
- Updated: <YYYY-MM-DDTHH:MM:SSZ>

## User decisions and alignment

- <Each decision confirmed by the user during align-issue or implementation, with rationale>
- Explicit non-goals: <items and reasons>
- Deferred decisions: <item, owner, and revisit condition>

## Working specification

- Motivation and current behaviour: ...
- Desired behaviour: ...
- Acceptance criteria:
  - [sourced] ...
  - [proposed] ...
- Routing and component ownership: ...
- Boundary contracts, rollout, and rollback: ...

## Software-quality decisions

- <Characteristic>: <criterion, design constraint, test seam, or deferral with reason>

## Test seams and verification

- Seams: ...
- Commands: ...
- Prerequisites: ...

## Slice plan

| ID | Slice | Component | Repository | Status | Depends on |
| --- | --- | --- | --- | --- | --- |
| S1 | <title> | <component> | <repo> | pending | None |

### S1: <title>

- Outcome and acceptance criteria: ...
- Likely files (estimate): ...
- Test seam and verification commands: ...
- Review checkpoint and manual test: ...

## Progress log

- <YYYY-MM-DDTHH:MM:SSZ> `start-issue`: Created branch and initial plan.
```

## Updating and safety rules by workflow

| Workflow | Reads `.plans/` | Writes `.plans/` | Rule |
| --- | --- | --- | --- |
| `start-issue` | Yes | Yes | Look up any existing plan before drafting the spec or running `align-issue`. Ensure `/.plans/` is excluded before writing, and preserve prior user decisions and completed slice statuses when resuming. |
| `implement` | Yes | Yes | Look up read-only on preflight; save a new or copied `.plans/` file only after confirming the repository, branch, and safe-start state. Record completed steps, verification results, and new user decisions made during implementation. |
| `implement-slice` | Yes | Yes | Load on slice selection; if absent, establish and save it after passing `implement`'s preflight stop. Update slice status, check results, next pending slice, and new user decisions after each slice. |
| `verify-work` | Yes | No | Read when present for confirmed decisions, quality deferrals, and test seams. Never create or edit `.plans/`. |
| `prepare-pr` | Yes | No | Read when present for decisions, non-goals, and rollout notes. Require empty output from both `git -C <repo> ls-files -- ':/.plans'` and `git -C <repo> status --porcelain=v1 --untracked-files=all -- ':/.plans'`. |
| `pr-review` | No | No | Independent review must not read author rationale, progress logs, or verification conclusions from `.plans/` (see [subagent rules](subagents.md)). |
