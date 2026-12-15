# Autonomy policy

The lead reads this file: the conversation that runs the `lead-issue` skill, or, with the agent team, the engineering lead in `.claude/agents/engineering-lead.md`. It is the user's standing authorization: the workflow skills stop at approval gates and ask the user, and the lead answers a gate on the user's behalf only for an action the `The lead may` table lists. Everything else goes to the user. No other agent reads this file as permission; the lead names the specific grant in an agent's brief.

Without this file, the lead asks the user at every gate. `setup-project` writes it from this template after the user confirms each row. Edit it to give the lead more or less room. `TODO` marks a value nobody has confirmed. `None` means the project deliberately does without it.

## The lead may

| Action | Conditions |
| --- | --- |
| Start an issue: create the local branch, save the local plan under `.plans/`, assign the authenticated user, move the issue to the started status | As `start-issue` describes |
| Local edits on the issue branch, through the developer | Within the issue's scope |
| Local verification: builds, tests, the `verify-<app>` harness, local services, seeded disposable data | Never against hosted, staging or production systems |
| Commit to the issue branch | Before opening a draft PR or marking a PR ready, commit only content the latest passing verdict covers (`node .agents/scripts/gate.mjs check --committed` passes). During PR review rounds on an open draft PR, committing review fixes before the final re-verification round is allowed; the final patch must still pass verification before marking the PR ready |
| Push the issue branch to `origin` | Normal push; never force, never the default branch |
| Open a draft pull request | Any time, so CI runs alongside the work |
| Create a ready-for-review pull request, or mark a draft ready | Only when the committed patch matches the latest passing verdict, as for a commit, and the commit is pushed. This includes updating the draft pull request description from the refreshed packet and posting the verdict as the commit's `agent-fleet/verdict` status with `node .agents/scripts/gate.mjs publish`. The packet is saved to the run directory as the record |
| Move the closing issue to the in-review status | After the ready pull request is created, as `prepare-pr` describes |
| Merge a verified, reviewed pull request and remove its issue worktree | Only when verification and PR review are clean with zero open P0 to P2 findings, `agent-fleet/verdict` and required CI checks pass for the exact committed patch, and either `Human-only checks` is `none` (the agent proved every criterion directly) or the user explicitly confirmed practical testing in this conversation |
| Draft issues with the spec writer | Drafts only; filing needs the user |
| Send the patch for the cross-model second opinion | Only through `.agents/scripts/second-opinion.mjs`, which leaves protected files out, and only when the `Command` row below names a command |
| Commit, push and open a draft pull request for harness changes | Only the harness keeper's proven changes to the `verify-<app>` skill folder and its adapters, on a `chore/harness-*` branch. Never ready for review: the user reviews and merges |

## Always ask the user

- Filing, editing or closing a GitHub issue, beyond the assignment and status change of a start. With the agent team, `.claude/settings.json` also asks before `gh issue create`.
- Product decisions that `align-issue` or a decomposition raises.
- Merging a pull request while human-only practical checks remain unconfirmed, while any verification or PR review finding remains unresolved, or whenever the merge grant above is absent. With the agent team, `.claude/settings.json` also asks before `gh pr merge`, and `gate.mjs` refuses merging without a passing verdict for the exact pushed commit.
- Any hosted, staging, production or paid service, including sandboxes that send real messages or cost money.
- Installing, adding or upgrading a dependency the issue doesn't require.
- Changes to CI, branch protection, or any check: disabling, skipping or loosening a test, lint rule or gate.
- Edits to `docs/agents/`, `AGENTS.md`, `CLAUDE.md`, `.gitignore`, or the files `.agents/agent-fleet.json` records, except the harness pull requests above.
- Anything irreversible: deleting branches, rewriting pushed history, migrations against a non-local database, publishing a release or package.
- Opening, printing or copying a protected file.

## Loop limits

| Setting | Value |
| --- | --- |
| Verification rounds | 3. After this many verification rounds without a pass, stop, run cleanup, and escalate to the user. |
| Review rounds | 3. After this many PR review rounds with unresolved P0 to P2 findings, stop, run cleanup, and escalate to the user. |
| Escalate early | When the same finding fails two rounds in a row, or a verdict is `BLOCKED` twice. |
| Issues at once | 1 per checkout. Use a Git worktree, with its own lead, for each further issue. |

## Cross-model review

The reviewer asks a model from another family for a second opinion through `.agents/scripts/second-opinion.mjs`, which reads the `Command` row. When `docs/agents/models.md` already puts the reviewer on another family than the developer, the second opinion adds less. The command must run read-only. The script sets `PROMPT`, the review request, which names the patch file, and `OUT`, the file the reply must end up in, and runs the command in a POSIX shell from the project root: the repository root, or the workspace root when a repository of a workspace uses the workspace's profile.

| Setting | Value |
| --- | --- |
| Second model | TODO: the model family and CLI, or `None` for single-model reviews. |
| Command | TODO: such as `<cli> exec -o "$OUT" "$PROMPT"`, or `None`. |
