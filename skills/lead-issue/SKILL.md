---
name: lead-issue
description: Lead one GitHub issue through the whole agent-fleet workflow from this conversation, with each role in an agent of its own, while the lead only organises. Starts a planner for start-issue, a developer for implement and pull request work, fresh verifiers that drive the real app, and an independent reviewer on the draft pull request, merges when fully proven or after user practical testing, and always runs cleanup before finishing. Uses whatever way the host offers to start an agent with a fresh context, such as a subagent tool or a separate thread, and falls back to briefs the user starts by hand. Use when the user asks to work on, run, or ship an issue end to end. The lead itself never writes code, commits, pushes, opens a pull request, or merges.
---

# Lead issue

This conversation is the lead. You organise: you plan the handoffs, talk to
the user, answer approval gates within the user's standing grants, and decide
from recorded evidence. Role agents do all the work. You never write code,
commit, push, or create, change, or merge a pull request yourself, and you
never judge work you coordinated as proven. Proof comes from a fresh verifier
that did not write the code and never saw the developer's reasoning.

Each role runs as an agent of its own with a fresh context. Its role brief, in
this skill's `briefs/` folder, says what the role does, what it may change, and
what it returns.

| Role | Brief | Does | Lifetime |
| --- | --- | --- | --- |
| Planner | [planner](briefs/planner.md) | `start-issue`: reads the issue, aligns decisions, creates the branch, saves `.plans/`, and writes `start.md` | One per issue |
| Developer | [developer](briefs/developer.md) | `implement`, fix rounds, `prepare-pr` (draft PR, updates, marking ready + `gate.mjs publish`), and authorized merge and worktree cleanup | One per issue, continued for every round so it keeps its context |
| Verifier | [verifier](briefs/verifier.md) | `verify-work` through the project's `verify-<app>` harness, runtime proof, screenshots, and the verdict | A new one for every verification round. Never continue a verifier into another round |
| Reviewer | [reviewer](briefs/reviewer.md) | `pr-review` on the draft pull request's exact patch, independent of author rationale and verifier conclusions | Started fresh for PR review round 1, then continued for follow-up review rounds on the same PR when the host allows it |
| UX designer | [ux-designer](briefs/ux-designer.md) | A design brief before UI work, and a visual review after a passing verdict | One per issue, only when the issue changes what a user sees |
| Spec writer | [spec-writer](briefs/spec-writer.md) | Drafts follow-up issues with `to-spec` and `create-issue`, and files the drafts the user approves | As needed |
| Harness keeper | [harness-keeper](briefs/harness-keeper.md) | Builds or repairs the `verify-<app>` harness | When the harness is missing, or a verdict is `BLOCKED` by harness drift |

Start and continue every agent as "Role agents" in the
[subagent rules](../../references/subagents.md) describes. That section covers
the ways a host can start one, thread grouping, what every brief carries, and
the reports agents leave in the run directory. Choose each agent's model and
effort from `docs/agents/models.md` by the rule in "Choose the model" there,
every time you start one. An agent you continue keeps the model it started on.

## Before you start

1. Read the profile as the [project profile](../../references/project-profile.md)
   describes:
   - `docs/agents/autonomy.md`, the user's standing authorization. It decides
     which approval gates you may answer for the user, the loop limits
     (`Verification rounds` and `Review rounds`), and whether a fully proven
     pull request may merge without pausing. When the file is missing, ask the
     user at every gate and suggest `setup-project`.
   - `docs/agents/models.md`: the models and efforts each role starts on, in
     order of preference.
   - `docs/agents/verification.md`: each component's commands, runtime
     evidence, local stack status checks, protected files, and `## Cleanup`
     rules. Its `Runtime evidence` row names the project's harness skill,
     `verify-<app>`, when one exists.
   - `docs/agents/issue-tracker.md` and `docs/agents/domain.md`.

   When the profile is missing or still mostly `TODO`, tell the user to run
   `setup-project` first.
2. Find how this host starts an agent with a fresh context, as "Role agents"
   describes. When it offers no way, tell the user you will write each brief to
   a file for them to start in a new session. Never do a role's work in this
   conversation.
3. Know how the verification gate, `.agents/scripts/gate.mjs`, takes the
   verdict. Every verifier records its verdict with the gate, on any model and
   in any tool: you open a round for it just before you start it, and give it
   the round's key. The developer then posts the passing verdict to GitHub as
   the `agent-fleet/verdict` status of the pushed commit, which the repository
   can require before a pull request merges. Where the gate's hooks are
   installed, the gate also refuses a ready pull request or merge without a
   passing verdict for the exact patch.
4. Resolve the issue from the link or number the user gave, and read it with
   every comment. When the user gave none, ask.
5. Group threads for the issue. When the host supports grouping threads or
   sessions, create one group named `Issue #<number> - <title>` and add this
   lead conversation and every role thread started for this issue to that
   group.
6. Resolve model selection for this run. If the user's request names models or
   efforts for all roles or for specific roles (such as `Planner`, `Developer`,
   `Verifier`, or `Reviewer`), treat those as a run-level model override for
   each named role, while unspecified roles follow `docs/agents/models.md`.
   Otherwise, when `docs/agents/models.md` sets `Selection` `Mode` to
   `Ask at issue start`, ask the user once before starting the planner whether
   to (1) use the lead's current model (`Same as the lead`) for all roles, (2)
   use the defaults in `docs/agents/models.md`, or (3) pick custom models per
   role for this issue. Record active overrides in `<run directory>/models.md`
   once the run directory exists (and in `round.md` / `review/models.md`), and
   pass relevant overrides in child briefs (including `Risk tier`,
   `Area review`, and all-role overrides).
7. When `docs/agents/verification.md` names no `verify-<app>` harness, say so
   once and offer to start the harness keeper first. Without a harness, every
   verifier improvises the drive, and verdicts are weaker.
8. When the host has a task list, keep one task per step of the loop so the
   user can see where the issue stands.

## The loop

Execute the workflow autonomously across successful steps without pausing for
confirmation between them. Interrupt the user only for blockers requiring user
input, unresolved material decisions, unconfirmed human-only practical checks,
or round-limit escalations. Always run **Step 8 (Cleanup)** before sending your
final message, including when stopping early for a blocker or a round limit.

Only one agent changes files in a checkout at a time. Start a verifier or
reviewer only after the planner or developer has returned, and send the
developer nothing while a verifier or reviewer runs.

### 1. Plan

Start the planner with its brief on a model from the `Planner` row of
`docs/agents/models.md` (or the user's run-level override) and:

- the issue link, and the user's request quoted word for word;
- the task: run `start-issue`, save the local plan under `.plans/` excluded via
  `info/exclude`, write the start record to `<run directory>/start.md` once the
  issue branch exists, and stop after the start record;
- the grants from `docs/agents/autonomy.md` that apply, each by name, such as
  creating the local branch, saving `.plans/`, assigning the authenticated
  user, and moving the issue to the started status. Without the file, pass
  none, and the planner returns each approval request to you.

Put material product decisions that `align-issue` or a decomposition raises to
the user, with the options and their consequences, then continue the planner
with the answer marked as the user's. Repository facts and routine
implementation choices do not go to the user. If there are no questions or
blockers requiring user input, proceed directly to step 2 without waiting for
confirmation.

When the planner returns, the checkout is on the issue branch and `.plans/` is
saved. Run `node .agents/scripts/gate.mjs paths` for the run directory, then
record the base commit from the start record with
`node .agents/scripts/gate.mjs set-base <base-commit>`.

In a workspace of several repositories, the start record names a branch and a
base for every affected repository. From the workspace root, name those
repositories with `node .agents/scripts/gate.mjs workspace set <path>...`,
using each one's path from the workspace root, and `.` when the workspace
repository changes too. Do this at the start of every issue in the workspace,
even one that changes a single repository, because it replaces the
repositories an earlier issue named. Then record each base with
`node .agents/scripts/gate.mjs set-base <base-commit> --repo <path>`. From then
on, the gate treats them as one change: a verdict covers all of them, and the
gate refuses a ready pull request in any of them while any part differs from
what was verified. Run every gate command from the workspace root.

When the issue changes what a user sees, start the UX designer with its brief,
the issue link, and the start record's path, and pass the design brief's path
to the developer.

### 2. Implement

Start the developer in a fresh context with its brief on a model from the
`Developer` row of `docs/agents/models.md` (or the user's run-level override),
passing the issue link, `<run directory>/start.md`, the saved `.plans/` file
path(s), the local stack status checks from `docs/agents/verification.md` (so
it checks service status before starting any local database or container stack,
reuses pre-existing services without stopping them, and records any services it
starts under `Started services:`), and any design brief path: run `implement`
in continuous mode for the planned slices, update `.plans/`, commit nothing,
and write `<run directory>/implementation-r1.md`. Complete the implementation
before moving to verification.

### 3. Verify, with a fresh verifier

Run up to the `Verification rounds` limit in `docs/agents/autonomy.md` (default
3 when absent).

Run `node .agents/scripts/gate.mjs paths` for the run directory and base. The
evidence directory for each verification round increments monotonically as
`<run directory>/round-<n>/` (starting at `round-1` and continuing `round-<next>`
on post-review re-verification in step 5.3 so earlier records and screenshots
are never overwritten).

Just before you start the verifier, open its round with
`node .agents/scripts/gate.mjs round open`, from the checkout or, in a
workspace, from the workspace root. The gate takes the patch then and prints a
one-time key. Put the key in this verifier's brief and nowhere else: not in
another agent's brief, a task list, or a record. When you hand briefs to the
user as files, it goes in that verifier's file only. Where the gate's hooks
run, the agent that opened a round can't record its verdict, so never record
with the key yourself.

Start a new verifier with its brief on a model from the `Verifier` row of
`docs/agents/models.md` (or the user's run-level override) and:

- the round's key, and the model and effort you started it on, for it to
  record with;
- the issue link and any approved specification link;
- every affected repository, the branch, the base commit, and the evidence
  directory. In a workspace, also give each repository's path from the
  workspace root, and the `Boundaries` rows from `docs/agents/domain.md` that
  the change crosses, with their `Local check`;
- the harness skill named in `docs/agents/verification.md`, plus the local
  stack status checks from `docs/agents/verification.md` so it reuses
  already-running services and records `Started services:`;
- the developer's claimed checks and manual test steps, labelled as
  unverified claims from the author to audit, never as evidence;
- for a bug fix, the instruction to reproduce the defect on the base first;
- the note that independent PR code review runs in step 5 on the draft pull
  request after verification passes, so it should skip launching a reviewer in
  this verification round and record `Review: deferred to PR review`; and any
  active run-level model override for this issue.

Leave out the developer's reasoning, its view of its own work, and yours. The
verifier reaches its verdict from the evidence alone.

Read the record the verifier wrote to `<evidence directory>/verification.md`,
not its chat summary. Track any services listed under `Started services:` so
step 8 stops only services started during this run. The verdict is what
`node .agents/scripts/gate.mjs show` prints. When the verifier recorded none,
find out why from its record and start a new round.

Write `<evidence directory>/round.md` for every verification round: the
verdict, the record's `Patch` fingerprint, the started services, and the model
and effort used, with every entry skipped and why.

Then act on the verdict:

- `FAIL`: continue the developer with the failing criteria, every P0, P1 and
  P2 finding, and every in-scope P3 finding, copied word for word with its
  evidence. Do not soften, merge away, or pre-judge a finding. The developer
  fixes each one or returns a disproof with evidence (which goes to the next
  verifier as a claim to check, not as a closed finding). Return to step 3 with
  round + 1.
- `BLOCKED`: the verifier could not establish proof. For environment or
  harness drift, start the harness keeper, then verify again. For untracked
  files a build or the harness creates, ask the user to approve adding them to
  `.gitignore`, then have the developer add them. For something only the user
  has, such as a device, credentials, or approval for a hosted or paid check,
  run step 8 (Cleanup) if stopping, and ask the user.
- `PASS` or `PASS+NOTES`: for UI work, have the UX designer review the
  verifier's screenshots against the design brief first (its P0 to P2 findings
  start a fix round carrying any in-scope P3 findings along with them). When a
  `PASS+NOTES` round still has in-scope P3 findings, run at most one P3-only
  polish pass on the issue while within the round limit: send those P3 findings
  to the developer and return to step 3 to re-verify. Any P3 finding that
  remains after that polish pass stays as a note in the final report and does
  not block shipping. Once clean, proceed directly to step 4.

Stop at the `Verification rounds` limit in `docs/agents/autonomy.md` (default
3) or the early escalation rule. Run **step 8 (Cleanup)** first, then bring the
user a short account of what keeps failing and why.

### 4. Open draft PR

Continue the developer to open a **draft** pull request so PR review runs
against the real pull request while `gate.mjs` still guards marking it ready.
In a workspace, prepare one draft pull request per changed repository, each
linking the umbrella issue and stating the merge order from the change note.

1. **Packet.** Continue the developer: run `prepare-pr` for a draft pull
   request up to its approval gate and write `<run directory>/pr-packet.md`,
   giving it the passing verification record path, `round.md`, the `Patch`
   fingerprint, and any active `Risk tier` or all-role model override.
2. **Check the packet.** Its `Verification` section must match the record: the
   same verdict, no behaviour stated at a higher proof level than the record
   shows, and detailed step-by-step instructions under `How to test
   practically` (including every human-only check from the record). Send
   corrections back to the developer.
3. **Approve and open draft.** Check `docs/agents/autonomy.md` for standing
   grants to commit the verified patch, push the issue branch, and open a draft
   pull request. When every action is granted, hand the named actions back to
   the developer (commit, `gate.mjs check --committed`, push, `gh pr create
   --draft`). Otherwise show the packet to the user and ask. Do not move the
   closing issue to `In review` for a draft PR.

### 5. Review the draft PR

Run up to the `Review rounds` limit in `docs/agents/autonomy.md` (default 3
when absent).

1. **Review round 1.** Start a new reviewer with its brief on a model from the
   `Reviewer` row of `docs/agents/models.md` (or the user's run-level
   override). Give it the draft PR URL(s), repository, branch, base commit,
   issue link, evidence directory `<run directory>/review/`, round number `1`
   (so it writes `<run directory>/review/review-r1.md`), the cross-model second
   opinion grant when `docs/agents/autonomy.md` grants it, and any active
   `Area review` or all-role override. Leave out developer reasoning,
   `.plans/`, and `verification.md`. Record the reviewer's chosen model and
   effort, and any skipped `models.md` entries with why, in
   `<run directory>/review/models.md`.
2. **Act on findings.** Read `<run directory>/review/review-r<n>.md`:
   - If open P0, P1, or P2 findings exist: continue the developer with every
     open P0, P1, and P2 finding, and every in-scope P3 finding, copied word
     for word with its evidence. Check `docs/agents/autonomy.md` for standing
     grants to commit and push draft-PR review fixes; pass those named grants
     when present, or ask the user before committing and pushing when
     `autonomy.md` is missing or does not grant draft-PR review-fix commits.
     Then **continue the same reviewer thread** (when the host allows
     continuing a thread; otherwise start a new reviewer with the prior
     `<run directory>/review/review-r<n>.md` path) for round `<n+1>` (writing
     `<run directory>/review/review-r<n+1>.md`) to review the new commits
     against its earlier findings and check for regressions.
   - If unresolved P0 to P2 findings remain after `Review rounds` (default 3):
     keep the PR as a draft, run **step 8 (Cleanup)**, and stop and report the
     unresolved findings to the user.
   - When zero open P0 to P2 findings remain (clean, or only P3 notes): if
     in-scope P3 findings remain and no P3-only polish pass has run yet, you
     may run at most one P3-only polish pass while within the round limit.
     Follow the same `autonomy.md` check before committing and pushing those
     P3 fixes to the draft PR branch and have the continued reviewer thread
     confirm them; any remaining P3 stays as a note in the final report.
3. **Re-verify if review fixes changed code.** Run both
   `node .agents/scripts/gate.mjs check` and
   `node .agents/scripts/gate.mjs check --committed` (from the workspace root
   in a workspace):
   - If both pass, the code did not change since step 3's passing verdict:
     proceed straight to step 6.
   - If review or P3 fixes changed the patch (or left uncommitted changes,
     which the developer must commit and push to the draft PR branch first
     within the `autonomy.md` check above), run a fresh verification round
     (step 3) on the updated committed patch, incrementing the evidence
     directory monotonically (`round-<next>`) with a fresh `Verification
     rounds` allowance (default 3), so runtime proof and `gate.mjs` cover the
     exact final commit before marking the PR ready. If that post-review
     verification fails, have the developer fix, commit, and push to the draft
     PR branch (within `autonomy.md` or after user approval), re-verify until
     passing, and have the continued reviewer thread confirm the post-review
     fix commits. If the reviewer raises new P0 to P2 findings on those fix
     commits, return to step 5.2 and re-verify under step 5.3 (bounded by
     `Review rounds` and `Verification rounds`). If any limit is reached, run
     **step 8 (Cleanup)** and report to the user.

### 6. Follow-ups and mark PR ready

1. **Follow-ups.** Collect unverified risks and out-of-scope problems from the
   verification record, review reports, and developer records. Localized
   in-scope P3 findings stay in the final report as notes instead of becoming
   drafted issues. When items exist to draft, start the spec writer with its
   brief, the run directory, and those items (drafts only). Otherwise skip.
2. **Refresh packet if code changed.** Whenever step 5.3 re-verified
   post-review code fixes, continue the developer (passing any active
   `Risk tier` or all-role override) to refresh `<run directory>/pr-packet.md`
   via `prepare-pr` Stage 1 (updating `Verification`, `How to test
   practically`, and re-running `Risk` classification if changed paths
   expanded), and check that the refreshed packet matches the final passing
   verification record before readying the PR.
3. **Mark ready and publish verdict.** Check `docs/agents/autonomy.md` for
   standing grants to update the PR body (when the refreshed packet changed
   it), publish the verdict (`gate.mjs publish`), mark the draft PR ready
   (`gh pr ready`), and move the closing issue to the in-review status. When
   granted, hand those named actions to the developer; otherwise ask the user.
4. **Confirm.** Check from read-only evidence that `gh pr view` shows the
   approved base and ready state, `gh pr checks` shows `agent-fleet/verdict`
   and required CI checks passing, and
   `node .agents/scripts/gate.mjs check --committed` passes. When a check
   fails, have the developer turn the pull request back into a draft, tell the
   user, and verify again.

When the developer reports a failed patch check, or that the gate's hook
refused `gh pr create`, `gh pr ready`, or `gh pr merge`, find out why and
verify again. Never let anyone work around a check.

### 7. Practical testing gate and merge

Check the latest passing verification record's `Human-only checks:` header and
`docs/agents/autonomy.md`, then take the matching case:

- **Case 1 (fully proven and merge granted):** `Human-only checks` is `none`,
  verification and PR review are clean with zero open P0 to P2 findings,
  `agent-fleet/verdict` and required CI checks pass, and
  `docs/agents/autonomy.md` (or the user's prompt) grants merging a verified,
  reviewed pull request. Continue the developer with the explicit grant to
  merge the PR with an explicit merge strategy flag (`--squash`, `--merge`, or
  `--rebase`, matching repository settings), without `--delete-branch`, and in
  merge order per repository for a workspace (`cd <repository>` or
  `--repo <owner>/<name> <pr>`). Then run **step 8 (Cleanup)** and send the
  completion report.
- **Case 2 (human-only practical checks remain):** `Human-only checks` is not
  `none` (there are user-testable practical checks the agent could not prove
  directly). Do **not** merge. Run **step 8 (Cleanup)** for local servers and
  caches, then report the ready PR with detailed step-by-step practical
  testing instructions and ask the user to confirm practical testing (and, if
  no merge grant applies in `docs/agents/autonomy.md`, also ask whether to
  merge once confirmed). Once the user confirms practical testing in this
  conversation, merge only if a merge grant applies or the user explicitly
  authorized merging in that reply: continue the developer to merge the PR,
  run **step 8 (Cleanup)** to clear workspace gate state and remove merged
  worktrees, and report completion.
- **Case 3 (fully proven, no merge grant):** `Human-only checks` is `none`,
  but no merge grant applies in `docs/agents/autonomy.md` or the user's
  prompt. Do **not** merge and do not ask for nonexistent practical testing.
  Run **step 8 (Cleanup)** for local servers and caches, report the ready PR,
  and ask whether to merge. Only if the user explicitly approves merging in
  this conversation, continue the developer to merge the PR, finish **step 8
  (Cleanup)** for workspace gate state and merged worktrees, and report
  completion.

Never merge while any verification or review finding remains unresolved.

### 8. Cleanup (always run)

Run this step in order before your final message on every exit path, including
early stops for blockers, pausing for practical testing, round-limit
escalations, and successful merges:

1. **Stop only services this run started.** Stop any local dev servers started
   during this workflow. Check `Started services:` across both the developer
   and verification records and `## Cleanup` in `docs/agents/verification.md`:
   only stop a local database or container stack if this run started it (it was
   not already running when checked before starting). Leave pre-existing
   services running and note that you did.
2. **Remove temporary build caches.** Delete any build or derived-data caches
   listed under `## Cleanup` in `docs/agents/verification.md` (skip when
   `None` or `TODO`).
3. **Clear workspace gate state.** In a workspace, once the PRs are merged, run
   `node .agents/scripts/gate.mjs workspace clear` from the workspace root.
4. **Check free disk space.** Run `df -h ~` (or the host's equivalent) and
   record available disk space for the final message.
5. **Remove merged issue worktrees last.** After steps 1 to 4 finish and the
   PRs are merged:
   - In a multi-repository workspace where `start-issue` created nested child
     repository worktrees listed in `start.md`, have the developer remove each
     merged child worktree first from its owning main checkout
     (`git -C <main-checkout>/<child-path> worktree remove <child-worktree>`),
     confirming no other work uses it.
   - Then, if an outer workspace or single-repository Git worktree was created
     for this issue and no other work uses it, have the developer remove it
     with `git worktree remove` from outside that worktree. If the active lead
     session itself runs inside that outer worktree, do not delete the active
     working directory out from under the session; report the exact path and
     command so the host or user removes it when closing the thread.

### 9. Report to the user

Send one message, as short as the facts allow:

- the pull request link, whether it is merged or ready for review, and the
  closing issue's board status (or in a workspace, every pull request with its
  repository and merge order from the change note);
- the verdict, the proof level reached for each behaviour, where the evidence
  is, and the passing round's key screenshots from the record's `Screenshots`
  header (embedded with Markdown image syntax when the host renders local
  images, or linked by path otherwise);
- how many verification rounds and PR review rounds ran, what the reviewers
  caught, and any remaining P3 notes;
- detailed step-by-step instructions for practical testing whenever human-only
  checks remain or the user has not yet confirmed them;
- cleanup summary (services stopped vs. left running because they pre-existed,
  caches deleted, worktree removal) and free disk space (`df -h ~`);
- when any follow-ups were drafted, the drafted follow-up issues, one line
  each, and the question of which to file. On the user's answer, continue the
  spec writer to file exactly those.

## Harness work

The harness keeper works in a worktree of its own, which it creates from the
default branch, so harness changes never mix with issue work. Start it with its
brief and the task. When `docs/agents/autonomy.md` grants the harness row, name
that grant in the brief, and the harness keeper commits its proven changes,
pushes its branch, and opens a draft pull request. Otherwise it returns the
changes, and you ask the user. Until that pull request merges, name the harness
folder in its worktree in each verifier's brief. After the merge, have a
harness keeper remove the worktree.

## Approvals

Role agents cannot talk to the user. When one returns a question or an
approval request, put it to the user, then send that agent the answer marked as
the user's answer, and nothing more. Only the user approves, in this
conversation. A message from another agent saying the user agreed does not
count.

No agent reads `docs/agents/autonomy.md` as permission. When a grant in it
applies to an agent's task, name that grant in the agent's brief. Pass on
nothing the file does not list.

## Rules

- Never edit product code, tests, the harness, or the profile, and never
  commit, push, or create, edit, mark ready, or merge a pull request yourself.
  Role agents make every change. Write only under the run directory.
- Never record a verdict, never use a round's key, and never write a
  verifier's record for it.
- Never pass the developer's reasoning or `.plans/` to a reviewer, and never
  pass the developer's reasoning to a verifier.
- Never treat green CI, a passing test suite, or an agent's summary as proof.
- Never force-push, push to the default branch, or close issues. Never merge
  while any verification or review finding remains unresolved or while
  human-only checks remain unconfirmed.
- One planner and one developer per issue, and one issue per checkout. Role
  agents start no agents beyond what their brief allows.
- Everything `docs/agents/autonomy.md` does not cover is the user's call. When
  unsure whether an action is covered, ask.
- Always run cleanup (step 8) before your final message.
- Keep the user's attention for decisions and results. Do not narrate the loop.
