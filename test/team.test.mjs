import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import * as checks from "../lib/check-skills.mjs";
import { agentNames, desiredFiles, ROOT, skillNames } from "../lib/install.mjs";
import { configuredCommand, findWorkspace, patternsInMember, protectedPaths } from "../lib/second-opinion.mjs";

/** Mark a folder as an agent-fleet installation, with the manifest fields the workspace lookup reads. */
function install(root, fields = {}) {
  fs.mkdirSync(path.join(root, ".agents"), { recursive: true });
  fs.writeFileSync(path.join(root, ".agents/agent-fleet.json"), JSON.stringify({ fleet: "agent-fleet", ...fields }));
}

/** The workspace root findWorkspace() finds around a repository, or null. */
const workspaceRoot = (root) => findWorkspace(root)?.root ?? null;

/** Run second-opinion.mjs on a repository and return its output and the patch it wrote. */
function secondOpinion(dir, base, repo) {
  const out = path.join(dir, "evidence", "second-opinion.md");
  const result = spawnSync(process.execPath, [path.join(ROOT, "lib/second-opinion.mjs"), base, repo, "https://example.com/1", out],
    { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const patchFile = path.join(dir, "evidence", "second-opinion.patch");
  return { stdout: result.stdout, reply: fs.existsSync(out) ? fs.readFileSync(out, "utf8") : null,
    patch: fs.existsSync(patchFile) ? fs.readFileSync(patchFile, "utf8") : "" };
}

const AGENTS = agentNames();
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");
// A file's text with line breaks and runs of spaces collapsed, for matching a sentence across wrapped lines.
const flat = (relative) => read(relative).replace(/\s+/g, " ");
const field = (frontmatter, key) => {
  const raw = Object.fromEntries(frontmatter)[key];
  return raw === undefined ? undefined : checks.scalar(raw);
};
const GATE_HOOKS = ["bash-guard", "session-env", "state-guard", "verifier-start", "verifier-stop", "observe-only", "authorize-record", "write-scope", "agent-scope"];
const BRIEFS = checks.listFiles(path.join(ROOT, "skills/lead-issue/briefs")).map((file) => file.replace(/\.md$/, ""));
const LEAD_FILES = ["skills/lead-issue/SKILL.md", ...BRIEFS.map((name) => `skills/lead-issue/briefs/${name}.md`)];
// Vendors, products and accounts that no shipped file may name.
const VENDORS = /\b(Figma|Slack|Discord|Teams|Codex|OpenAI|GPT|Grok|Gemini|Linear|Jira|chustert|Playwright|Cypress|xcrun|adb)\b/;

describe("agent team", () => {
  test("every agent has a name that matches its file and a description", () => {
    assert.ok(AGENTS.includes("engineering-lead") && AGENTS.includes("verifier"));
    for (const name of AGENTS) {
      const [frontmatter] = checks.splitFrontmatter(read(`agents/${name}.md`));
      assert.equal(field(frontmatter, "name"), name);
      assert.ok(field(frontmatter, "description")?.length > 40, name);
    }
  });

  test("the lead may spawn only agents that exist", () => {
    const [frontmatter] = checks.splitFrontmatter(read("agents/engineering-lead.md"));
    const allowed = /Agent\(([^)]*)\)/.exec(field(frontmatter, "tools"))[1].split(",").map((name) => name.trim());
    const builtIn = new Set(["Explore"]);
    assert.deepEqual(allowed.filter((name) => !AGENTS.includes(name) && !builtIn.has(name)), []);
  });

  test("preloaded skills exist in the fleet", () => {
    const skills = new Set(skillNames());
    for (const name of AGENTS) {
      const text = read(`agents/${name}.md`);
      const block = /^skills:\n((?:\s+- .+\n)+)/m.exec(text)?.[1] ?? "";
      for (const [, skill] of block.matchAll(/- (\S+)/g)) assert.ok(skills.has(skill), `${name}: ${skill}`);
    }
  });

  test("the skills the agents name exist", () => {
    const skills = new Set(skillNames());
    for (const name of AGENTS) {
      for (const [, skill] of read(`agents/${name}.md`).matchAll(/\.agents\/skills\/([a-z-]+)\//g)) {
        assert.ok(skills.has(skill), `${name}: ${skill}`);
      }
    }
  });

  test("hooks call gate subcommands that exist, and scripts the installer ships", () => {
    const gate = read("lib/gate.mjs");
    const texts = [...AGENTS.map((name) => read(`agents/${name}.md`)), read("agents/settings.json")];
    for (const text of texts) {
      for (const [, sub] of text.matchAll(/gate\.mjs hook ([a-z-]+)/g)) {
        assert.ok(GATE_HOOKS.includes(sub), sub);
        assert.ok(gate.includes(`"${sub}"(`), `gate.mjs implements ${sub}`);
      }
      for (const [, script] of text.matchAll(/\.agents\/scripts\/([a-z-]+\.mjs)/g)) {
        assert.ok(fs.existsSync(path.join(ROOT, "lib", script)), script);
      }
    }
  });

  test("the team settings are valid and gate ready pull requests", () => {
    const settings = JSON.parse(read("agents/settings.json"));
    assert.ok(settings.permissions.ask.includes("Bash(gh pr merge)"));
    assert.ok(settings.permissions.ask.includes("Bash(gh pr merge *)"));
    assert.ok(settings.permissions.ask.includes("Bash(gh issue create *)"));
    assert.ok(settings.permissions.deny.includes("Bash(git push --force *)"));
    const commands = JSON.stringify(settings.hooks);
    for (const sub of ["bash-guard", "state-guard", "session-env", "verifier-start", "verifier-stop"]) assert.ok(commands.includes(`hook ${sub}`), sub);
  });

  test("the team names no vendor, product or account", () => {
    const files = [...AGENTS.map((name) => `agents/${name}.md`), "agents/settings.json",
      ...checks.listFiles(path.join(ROOT, "agents/automations")).map((file) => `agents/automations/${file}`),
      ...["proof-standards", "create-verification-harness", "maintain-verification-harness", "triage-report"]
        .map((name) => `skills/${name}/SKILL.md`)];
    const found = files.flatMap((file) => read(file).split("\n").map((line, index) => [file, index + 1, line]))
      .filter(([, , line]) => VENDORS.test(line)).map(([file, line, text]) => `${file}:${line}: ${text.trim()}`);
    assert.deepEqual(found, []);
  });

  test("the autonomy template asks first by default for the second opinion", () => {
    const text = read("skills/setup-project/templates/autonomy.md");
    assert.equal(configuredCommand(text), null);
    for (const heading of ["## The lead may", "## Always ask the user", "## Loop limits", "## Cross-model review"]) {
      assert.ok(text.includes(heading), heading);
    }
    assert.doesNotMatch(text, /^## Dispatch/m, "models live in models.md");
  });
});

describe("models", () => {
  const template = read("skills/setup-project/templates/models.md");
  /** The first-column cells of the table under a heading of the models template. */
  const rows = (heading) => {
    const section = template.slice(template.indexOf(heading)).split(/\n## /)[0];
    return [...section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)].map(([, name, value]) => ({ name, value }))
      .filter(({ name }) => name !== "---" && !/^(Role|Task)$/.test(name));
  };
  const named = (text) => [...text.matchAll(/the\s+`([^`]+)`\s+row\s+of\s+`docs\/agents\/models\.md`/g)].map(([, row]) => row);

  test("the template has a row for every role and helper task, defaulting to the lead's model", () => {
    const roles = rows("## Roles");
    const helpers = rows("## Helper subagents");
    assert.deepEqual(roles.map(({ name }) => name),
      ["Planner", "Developer", "Verifier", "Reviewer", "UX designer", "Spec writer", "Harness keeper"]);
    for (const brief of BRIEFS) {
      const role = brief === "ux-designer" ? "UX designer" : brief[0].toUpperCase() + brief.slice(1).replace("-", " ");
      assert.ok(roles.some(({ name }) => name === role), `${brief} has a row`);
    }
    assert.ok(helpers.length >= 4);
    for (const { name, value } of [...roles, ...helpers]) assert.equal(value, "Same as the lead", name);
  });

  test("every skill that starts a subagent names a row the template has, and every helper row is used", () => {
    const all = new Set([...rows("## Roles"), ...rows("## Helper subagents")].map(({ name }) => name));
    const used = new Set();
    for (const skill of skillNames()) {
      const text = read(`skills/${skill}/SKILL.md`);
      const startsOne = /subagents\.md/.test(text) && skill !== "lead-issue";
      const rowsNamed = named(text);
      if (startsOne) assert.ok(rowsNamed.length > 0, `${skill} starts a subagent but names no models.md row`);
      for (const row of rowsNamed) {
        assert.ok(all.has(row), `${skill}: no row ${row}`);
        used.add(row);
      }
    }
    for (const file of LEAD_FILES) for (const row of named(read(file))) assert.ok(all.has(row), `${file}: no row ${row}`);
    for (const { name } of rows("## Helper subagents")) assert.ok(used.has(name), `no skill uses ${name}`);
  });

  test("the subagent rules define how to choose a model", () => {
    const rules = read("references/subagents.md");
    assert.match(rules, /^## Choose the model$/m);
    for (const phrase of ["`docs/agents/models.md`", "Same as the lead", "stop and ask the user", "Record the choice"]) {
      assert.ok(rules.includes(phrase), phrase);
    }
    assert.match(read("skills/lead-issue/SKILL.md"), /Choose the model/);
  });

  test("the models.md row decides a role's model, and lead-issue never starts a role as a team agent type", () => {
    const rules = flat("references/subagents.md");
    const section = (start, end) => {
      const from = rules.indexOf(start);
      const to = rules.indexOf(end, from);
      assert.ok(from >= 0 && to > from, start);
      return rules.slice(from, to);
    };
    // A team agent type carries its own instructions, which differ from the role briefs, and runs only the models its
    // definition allows. So a lead-issue role starts from its brief alone, on the model its row chose.
    const roles = section("### Ways to start one", "### What every brief carries");
    assert.match(roles, /When `lead-issue` starts a role agent, start it from its role brief alone, never as an agent type the project defines for the same role/);
    assert.match(flat("skills/lead-issue/briefs/verifier.md"), /start it from that brief alone, never as the project's `reviewer` agent type/);
    // An agent whose own definition limits the types it may start, as the team's verifier's does, counts only those
    // as available. The example stays true only while the team's verifier is limited that way.
    const choose = section("## Choose the model", "## Write a self-contained brief");
    assert.match(choose, /Find what the host can start now\..*limits the agent types you may start, as the agent team's verifier's does, count only the ways that start those types\. 3\./);
    assert.match(read("agents/verifier.md"), /gate\.mjs hook agent-scope reviewer Explore"/);
    // The old rule kept a project agent type and dropped every entry it could not run, so a role meant for another
    // provider ran on the type's model. No shipped file may bring back a narrowing by the type, or starting a role as
    // the type, outside the team's own agent definitions.
    const typeFirst = [
      /\b(only|just) (from )?(the )?(entries|models)\b[^.]{0,60}\b(types?|agent) (can run|runs|supports?)\b/i,
      /\b(only|just) (from )?(the )?(entries|models)\b[^.]{0,30}\b(supported|allowed) by\b[^.]{0,30}\btype\b/i,
      /must (run as|use) (a project agent type|its type)/i,
      /\b(start|spawn|run)\b(?:(?!\bnever\b)[^.]){0,40}\bas (the|that|its) (project's )?(`\w+` )?(agent )?type\b/i,
    ];
    const files = [["README.md", flat("README.md")]];
    for (const [destination, { content }] of desiredFiles([])) {
      if (destination.endsWith(".md") && !destination.startsWith(".claude/agents/")) files.push([destination, String(content).replace(/\s+/g, " ")]);
    }
    assert.ok(files.some(([destination]) => destination.endsWith("references/subagents.md")), "the scan covers the references");
    for (const [file, text] of files) for (const pattern of typeFirst) assert.doesNotMatch(text, pattern, file);
  });

  test("models.md supports Selection Mode and per-run overrides", () => {
    const selection = template.slice(template.indexOf("## Selection")).split(/\n## /)[0];
    assert.match(selection, /^\| Mode \| `Use defaults` \|$/m);
    for (const mode of ["`Use defaults`", "`Ask at issue start`", "`Follow lead`"]) {
      assert.ok(selection.includes(mode), `template documents ${mode}`);
    }
    const rules = read("references/subagents.md");
    assert.ok(rules.includes("Run override and selection mode"), "subagents.md defines run overrides");
    assert.ok(rules.includes("`Follow lead`"), "subagents.md handles Follow lead");
    const lead = read("skills/lead-issue/SKILL.md");
    assert.ok(lead.includes("`Ask at issue start`"), "lead-issue handles Ask at issue start");
    assert.ok(lead.includes("run-level model override"), "lead-issue passes run override to verifier");
    assert.ok(read("skills/lead-issue/briefs/verifier.md").includes("run-level model override"), "verifier applies run override");
    assert.ok(read("skills/setup-project/SKILL.md").includes("`Selection` `Mode`"), "setup-project configures Selection Mode");
  });
});

describe("lead-issue", () => {
  test("the skill links every role brief, and every link has a brief", () => {
    const linked = [...read("skills/lead-issue/SKILL.md").matchAll(/\]\(briefs\/([a-z-]+)\.md\)/g)].map(([, name]) => name);
    assert.deepEqual([...new Set(linked)].sort(), [...BRIEFS].sort());
    for (const role of ["planner", "developer", "verifier", "reviewer", "ux-designer", "spec-writer", "harness-keeper"]) {
      assert.ok(BRIEFS.includes(role), role);
    }
  });

  test("each brief names the skills its role runs, and they exist", () => {
    const skills = new Set(skillNames());
    const runs = {
      planner: ["start-issue"],
      developer: ["implement", "tdd", "diagnosing-bugs", "prepare-pr"],
      verifier: ["verify-work", "proof-standards"],
      reviewer: ["pr-review"],
      "spec-writer": ["to-spec", "create-issue"],
      "harness-keeper": ["create-verification-harness", "maintain-verification-harness"],
    };
    for (const [role, names] of Object.entries(runs)) {
      const text = read(`skills/lead-issue/briefs/${role}.md`);
      for (const name of names) {
        assert.ok(skills.has(name), `${role}: ${name} is a skill`);
        assert.ok(text.includes(`\`${name}\``), `${role} names ${name}`);
      }
    }
    for (const file of LEAD_FILES) {
      for (const [, skill] of read(file).matchAll(/\.agents\/skills\/([a-z-]+)\//g)) assert.ok(skills.has(skill), `${file}: ${skill}`);
    }
  });

  test("the gate commands and scripts it names exist, and ship without Claude Code", () => {
    const gate = read("lib/gate.mjs");
    const shipped = desiredFiles([]);
    for (const file of LEAD_FILES) {
      const text = read(file);
      for (const [, sub] of text.matchAll(/gate\.mjs ([a-z-]+)/g)) {
        assert.ok(gate.includes(`  ${sub}(`) || gate.includes(`"${sub}"(`), `${file}: gate.mjs ${sub}`);
      }
      for (const [, script] of text.matchAll(/\.agents\/scripts\/([a-z-]+\.mjs)/g)) {
        assert.ok(shipped.has(`.agents/scripts/${script}`), `${file}: ${script}`);
      }
    }
  });

  test("the workspace steps are named where they're needed, in the skill and in the team", () => {
    for (const file of ["skills/lead-issue/SKILL.md", "agents/engineering-lead.md"]) {
      assert.ok(flat(file).includes("node .agents/scripts/gate.mjs workspace set <path>..."), `${file}: workspace set`);
      assert.ok(flat(file).includes("set-base <base-commit> --repo <path>"), `${file}: set-base --repo`);
    }
    for (const file of ["skills/lead-issue/briefs/verifier.md", "agents/verifier.md", "skills/lead-issue/briefs/developer.md"]) {
      assert.ok(flat(file).includes("workspace root"), `${file}: gate commands from the workspace root`);
    }
    assert.ok(flat("skills/start-issue/SKILL.md").includes("worktree add -b <branch> <this-checkout>/<child-path> <base-commit>"));
    assert.ok(flat("skills/lead-issue/briefs/verifier.md").includes("`Local check`"));
  });

  test("it names no coding tool, vendor, product or account", () => {
    const tools = /\b(Claude|Anthropic|T3|Cursor|Kiro|OpenCode)\b/;
    const found = LEAD_FILES.flatMap((file) => read(file).split("\n").map((line, index) => [file, index + 1, line]))
      .filter(([, , line]) => VENDORS.test(line) || tools.test(line))
      .map(([file, line, text]) => `${file}:${line}: ${text.trim()}`);
    assert.deepEqual(found, []);
  });

  test("verifiers record Screenshots header and leads handle P3 findings inline", () => {
    for (const file of ["skills/lead-issue/briefs/verifier.md", "agents/verifier.md"]) {
      assert.match(read(file), /^   Screenshots:/m, `${file}: Screenshots header`);
      assert.match(read(file), /^   Started services:/m, `${file}: Started services header`);
    }
    for (const file of ["skills/lead-issue/SKILL.md", "agents/engineering-lead.md"]) {
      const text = flat(file);
      assert.ok(text.includes("every in-scope P3 finding"), `${file}: piggybacks P3 on FAIL`);
      assert.ok(text.includes("at most one P3-only polish pass"), `${file}: caps P3 polish pass`);
      assert.ok(text.includes("`Screenshots` header"), `${file}: surfaces Screenshots in final report`);
      assert.doesNotMatch(text, /Collect the P3 findings/, `${file}: does not send P3s to spec-writer`);
    }
  });

  test("lead-issue and agent team stay in parity on planning, draft-PR review, conditional merge, and cleanup", () => {
    const lead = flat("skills/lead-issue/SKILL.md");
    const teamLead = flat("agents/engineering-lead.md");
    assert.ok(lead.includes("Issue #<number> - <title>"), "lead-issue groups threads");
    assert.ok(lead.includes("for specific roles"), "lead-issue supports per-role overrides");
    assert.ok(lead.includes("have the developer turn the pull request back into a draft"), "lead-issue delegates draft revert to developer");
    for (const [label, text] of [["lead-issue", lead], ["engineering-lead", teamLead]]) {
      assert.ok(text.includes("Open draft PR"), `${label}: opens draft PR before review`);
      assert.ok(text.includes("review/review-r1.md"), `${label}: unified review report path`);
      assert.ok(text.includes("Check `docs/agents/autonomy.md` for standing grants to commit and push draft-PR review fixes"), `${label}: gates draft-PR fix commits/pushes on autonomy.md`);
      assert.ok(text.includes("gate.mjs check` and `node .agents/scripts/gate.mjs check --committed`"), `${label}: checks working tree and committed patch before Step 6`);
      assert.ok(text.includes("`round-<next>`"), `${label}: increments verification round directories monotonically`);
      assert.ok(text.includes("pr-packet.md` via `prepare-pr` Stage 1"), `${label}: refreshes pr-packet.md after post-review fixes`);
      assert.ok(text.includes("`Human-only checks` is `none`"), `${label}: checks Human-only checks before auto-merge`);
      assert.ok(text.includes("`--squash`, `--merge`, or `--rebase`") && text.includes("without `--delete-branch`"), `${label}: merges with explicit strategy and without --delete-branch`);
      assert.ok(text.includes("no merge grant applies"), `${label}: separates missing merge grant from practical testing`);
      assert.ok(text.includes("git -C <main-checkout>/<child-path> worktree remove <child-worktree>"), `${label}: removes workspace child worktrees first`);
      assert.ok(text.includes("Cleanup (always run)"), `${label}: has always-run Cleanup step`);
      assert.ok(text.includes("df -h ~"), `${label}: reports free disk space`);
    }
    assert.ok(teamLead.includes("pass only the start grants that `docs/agents/autonomy.md` lists"), "engineering-lead checks autonomy.md before passing planner grants");
    for (const file of ["skills/lead-issue/briefs/developer.md", "agents/developer.md"]) {
      assert.ok(flat(file).includes("Started services:"), `${file}: records developer-started services for cleanup`);
    }
    assert.ok(flat("skills/lead-issue/briefs/developer.md").includes("without `--delete-branch`"), "briefs/developer.md omits --delete-branch on merge");
    for (const file of ["skills/lead-issue/briefs/reviewer.md", "agents/reviewer.md"]) {
      const reviewer = flat(file);
      assert.ok(reviewer.includes("`git fetch`") && reviewer.includes("`git worktree add --detach`") && reviewer.includes("`gh pr checkout`"),
        `${file}: instructs git fetch + detached worktree instead of gh pr checkout`);
    }
    assert.ok(flat("skills/lead-issue/briefs/reviewer.md").includes("This is a local review: post nothing to GitHub."), "briefs/reviewer.md stays local-only");
    assert.ok(lead.includes("continue the same reviewer thread"), "lead-issue continues the reviewer across follow-up rounds");
    assert.ok(teamLead.includes("resume `review-<issue>`"), "engineering-lead resumes the reviewer across follow-up rounds");
    assert.ok(flat("agents/planner.md").includes("gate.mjs paths"), "agents/planner.md discovers run directory via gate.mjs paths");
    assert.ok(flat("agents/planner.md").includes("## Memory"), "agents/planner.md documents local memory");
    assert.ok(flat("agents/developer.md").includes("`.plans/`"), "agents/developer.md updates .plans/");
    assert.ok(flat("agents/reviewer.md").includes("review-r<round>.md"), "agents/reviewer.md writes unified review report path");
    assert.ok(!flat("agents/reviewer.md").includes("next to the verifier's evidence"), "agents/reviewer.md does not write into verifier round dir");
    const subagents = flat("references/subagents.md");
    assert.ok(subagents.includes("Issue #<number> - <title>"), "subagents.md defines thread grouping");
    assert.ok(subagents.includes("continue the existing reviewer thread"), "subagents.md permits continuing PR reviewer");
    const autonomy = read("skills/setup-project/templates/autonomy.md");
    assert.ok(autonomy.includes("Verification rounds") && autonomy.includes("Review rounds"), "autonomy template splits verification and review caps");
    assert.ok(autonomy.includes("During PR review rounds on an open draft PR"), "autonomy template allows draft-PR review fix commits");
    const verification = read("skills/setup-project/templates/verification.md");
    assert.match(verification, /^## Cleanup$/m, "verification template includes Cleanup section");
    assert.ok(verification.includes("| Service status check before start |"), "Cleanup uses Setting table");
  });
});

describe("second opinion", () => {
  test("reads the configured command and the protected paths", () => {
    assert.equal(configuredCommand("| Command | `cli exec -o \"$OUT\" \"$PROMPT\"` |\n"), 'cli exec -o "$OUT" "$PROMPT"');
    assert.equal(configuredCommand("| Command | TODO: such as `cli` |\n"), null);
    const verification = "## Protected files\n\n- `config/secrets.yml`, `TODO: more`\n- `.env.local`\n\n## Review worktree setup\n\n- `node_modules`\n";
    assert.deepEqual(protectedPaths(verification), ["config/secrets.yml", ".env.local"]);
  });

  test("sends the patch without protected files and writes the reply", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-"));
    try {
      const repo = path.join(dir, "app");
      const git = (...args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
      spawnSync("git", ["init", "-q", "-b", "main", repo]);
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "test");
      fs.mkdirSync(path.join(repo, "docs/agents"), { recursive: true });
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'REVIEW for ' + process.env.PROMPT.length + '\\n');\n");
      fs.writeFileSync(path.join(repo, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      fs.writeFileSync(path.join(repo, "docs/agents/verification.md"), "## Protected files\n\n- `config/secrets.yml`\n");
      fs.writeFileSync(path.join(repo, "a.txt"), "base\n");
      git("add", ".");
      git("commit", "-qm", "init");
      const base = git("rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(repo, "a.txt"), "change\n");
      fs.mkdirSync(path.join(repo, "config"));
      fs.writeFileSync(path.join(repo, "config/secrets.yml"), "pw: hunter2\n");
      fs.writeFileSync(path.join(repo, ".env.local"), "K=1\n");
      const out = path.join(dir, "evidence", "second-opinion.md");
      const result = spawnSync(process.execPath, [path.join(ROOT, "lib/second-opinion.mjs"), base, repo, "https://example.com/1", out],
        { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Second opinion written/);
      assert.match(fs.readFileSync(out, "utf8"), /^REVIEW for \d+/);
      const patch = fs.readFileSync(path.join(dir, "evidence", "second-opinion.patch"), "utf8");
      assert.match(patch, /\+change/);
      assert.doesNotMatch(patch, /hunter2|K=1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a workspace's protected paths are translated into each member", () => {
    assert.deepEqual(patternsInMember("app/config/secrets.yml", "app"), ["config/secrets.yml"]);
    assert.deepEqual(patternsInMember("*/Signing.local", "app"), ["Signing.local"]);
    assert.deepEqual(patternsInMember("other/x", "app"), []);
    // A pattern that matches the member itself protects every file in it; before, it protected none.
    for (const pattern of ["vendor/*", "vendor/**", "vendor/keys", "**"]) {
      assert.deepEqual(patternsInMember(pattern, "vendor/keys"), ["**"], pattern);
    }
    // So does a pattern for a folder around the member.
    for (const pattern of ["vendor", "vendor/", "vendor/keys/", "*"]) {
      assert.deepEqual(patternsInMember(pattern, "vendor/keys/plugin"), ["**"], pattern);
    }
    // Folder names match in any case, as the patch's exclusions do.
    assert.deepEqual(patternsInMember("app/config/secrets.yml", "App"), ["config/secrets.yml"]);
  });

  test("a workspace member without a profile of its own uses the workspace's", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-ws-"));
    try {
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "app");
      const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
      for (const repo of [ws, app]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
        git(repo, "config", "user.email", "test@example.com");
        git(repo, "config", "user.name", "test");
      }
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'WORKSPACE REVIEW\\n');\n");
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      install(ws);
      fs.writeFileSync(path.join(ws, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      // The workspace profile names the file by its path from the workspace root.
      fs.writeFileSync(path.join(ws, "docs/agents/verification.md"), "## Protected files\n\n- `app/config/secrets.yml`\n- `*/Signing.local`\n");
      fs.writeFileSync(path.join(ws, ".gitignore"), "/app/\n");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "init");
      fs.writeFileSync(path.join(app, "a.txt"), "base\n");
      git(app, "add", ".");
      git(app, "commit", "-qm", "init");
      const base = git(app, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(app, "a.txt"), "member change\n");
      fs.mkdirSync(path.join(app, "config"));
      fs.writeFileSync(path.join(app, "config/secrets.yml"), "pw: hunter2\n");
      fs.writeFileSync(path.join(app, "Signing.local"), "key: swordfish\n");
      fs.mkdirSync(path.join(app, "docs"));
      fs.writeFileSync(path.join(app, "docs/secrets.yml"), "public notes\n");
      const out = path.join(dir, "evidence", "second-opinion.md");
      const result = spawnSync(process.execPath, [path.join(ROOT, "lib/second-opinion.mjs"), base, app, "https://example.com/7", out],
        { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Second opinion written/);
      assert.equal(fs.readFileSync(out, "utf8"), "WORKSPACE REVIEW\n");
      const patch = fs.readFileSync(path.join(dir, "evidence", "second-opinion.patch"), "utf8");
      assert.match(patch, /\+member change/);
      assert.doesNotMatch(patch, /hunter2|swordfish/);
      assert.match(patch, /public notes/, "a file that only shares a protected file's name stays in");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a worktree kept inside a member leaves out the workspace's protected files for that member", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-wt-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "app");
      for (const repo of [ws, app]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'REVIEW\\n');\n");
      install(ws);
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(ws, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      fs.writeFileSync(path.join(ws, "docs/agents/verification.md"), "## Protected files\n\n- `app/config/secrets.yml`\n");
      fs.writeFileSync(path.join(ws, ".gitignore"), "/app/\n");
      fs.writeFileSync(path.join(app, ".gitignore"), ".claude/\n");
      fs.writeFileSync(path.join(app, "a.txt"), "base\n");
      git(app, "add", ".");
      git(app, "commit", "-qm", "init");
      const worktree = path.join(app, ".claude", "worktrees", "w");
      assert.equal(git(app, "worktree", "add", "-q", "-b", "w", worktree).status, 0);
      const found = findWorkspace(worktree);
      assert.equal(fs.realpathSync(found.root), fs.realpathSync(ws));
      assert.equal(fs.realpathSync(found.member), fs.realpathSync(app));
      const base = git(worktree, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(worktree, "a.txt"), "worktree change\n");
      fs.mkdirSync(path.join(worktree, "config"));
      fs.writeFileSync(path.join(worktree, "config/secrets.yml"), "pw: hunter2\n");
      const out = path.join(dir, "evidence", "second-opinion.md");
      const result = spawnSync(process.execPath, [path.join(ROOT, "lib/second-opinion.mjs"), base, worktree, "https://example.com/8", out],
        { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const patch = fs.readFileSync(path.join(dir, "evidence", "second-opinion.patch"), "utf8");
      assert.match(patch, /\+worktree change/);
      assert.doesNotMatch(patch, /hunter2/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("only an agent-fleet installation makes a workspace, and a member cloned on its own counts for a repository in it", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-which-"));
    try {
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "app");
      const alone = path.join(dir, "alone");
      const plugin = path.join(alone, "plugin");
      for (const repo of [ws, app, alone, plugin]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      // A .agents folder is how several coding tools find skills, so it alone is no installation.
      fs.mkdirSync(path.join(ws, ".agents/skills/mine"), { recursive: true });
      fs.writeFileSync(path.join(ws, ".agents/skills/mine/SKILL.md"), "---\nname: mine\ndescription: Mine.\n---\n");
      assert.equal(workspaceRoot(app), null);
      install(ws);
      assert.equal(fs.realpathSync(workspaceRoot(app)), fs.realpathSync(ws));
      assert.equal(findWorkspace(app).alone, false);
      install(alone, { workspace: { repository: "acme/ws", path: "alone" } });
      assert.equal(fs.realpathSync(workspaceRoot(plugin)), fs.realpathSync(alone));
      // Its profile applies, but the installer doesn't make the repository a member of a member.
      assert.equal(findWorkspace(plugin).alone, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a repository installed on its own inside a workspace doesn't use the workspace's profile", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-alone-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "app");
      for (const repo of [ws, app]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      install(ws);
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(ws, "docs/agents/autonomy.md"), "| Command | `node ./reviewer.mjs` |\n");
      install(app, { workspace: false });
      fs.writeFileSync(path.join(app, "a.txt"), "base\n");
      git(app, "add", ".");
      git(app, "commit", "-qm", "init");
      const base = git(app, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(app, "a.txt"), "change\n");
      const result = spawnSync(process.execPath, [path.join(ROOT, "lib/second-opinion.mjs"), base, app, "https://example.com/9",
        path.join(dir, "evidence", "out.md")], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /SECOND_OPINION_UNAVAILABLE: no Command/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the workspace root skips an installed member around a repository and a worktree of the repository itself", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-root-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const ws = path.join(dir, "ws");
      const member = path.join(ws, "a");
      const nested = path.join(member, "sub");
      for (const repo of [ws, member, nested]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      install(ws);
      install(member, { workspace: { repository: "acme/ws", path: "a" } });
      const real = (p) => fs.realpathSync(p);
      assert.equal(real(workspaceRoot(nested)), real(ws));
      assert.equal(real(workspaceRoot(member)), real(ws));
      assert.equal(workspaceRoot(ws), null);
      // A worktree kept inside its own main checkout belongs to that repository, not to a workspace around it.
      fs.writeFileSync(path.join(ws, ".gitignore"), "/a/\n.claude/\n");
      git(ws, "add", ".gitignore");
      git(ws, "commit", "-qm", "init");
      const worktree = path.join(ws, ".claude", "worktrees", "w");
      assert.equal(git(ws, "worktree", "add", "-q", "-b", "w", worktree).status, 0);
      assert.equal(workspaceRoot(worktree), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a repository installed on its own inside a workspace still leaves out the workspace's protected files", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-alone-safe-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "app");
      for (const repo of [ws, app]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      install(ws);
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(ws, "docs/agents/verification.md"), "## Protected files\n\n- `app/config/secrets.yml`\n");
      install(app, { workspace: false });
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'OWN REVIEW\\n');\n");
      fs.mkdirSync(path.join(app, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(app, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      fs.writeFileSync(path.join(app, "a.txt"), "base\n");
      git(app, "add", ".");
      git(app, "commit", "-qm", "init");
      const base = git(app, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(app, "a.txt"), "change\n");
      fs.mkdirSync(path.join(app, "config"));
      fs.writeFileSync(path.join(app, "config/secrets.yml"), "pw: hunter2\n");
      const { reply, patch } = secondOpinion(dir, base, app);
      assert.equal(reply, "OWN REVIEW\n");
      assert.match(patch, /\+change/);
      assert.doesNotMatch(patch, /hunter2/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a worktree kept inside its main checkout leaves out the files that checkout's profile protects", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-main-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const app = path.join(dir, "app");
      fs.mkdirSync(app, { recursive: true });
      spawnSync("git", ["init", "-q", "-b", "main", app]);
      install(app);
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'REVIEW\\n');\n");
      fs.mkdirSync(path.join(app, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(app, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      fs.writeFileSync(path.join(app, ".gitignore"), ".claude/\n");
      fs.writeFileSync(path.join(app, "a.txt"), "base\n");
      git(app, "add", ".");
      git(app, "commit", "-qm", "init");
      // The main checkout's profile protects a file that the worktree's commit doesn't list yet.
      fs.writeFileSync(path.join(app, "docs/agents/verification.md"), "## Protected files\n\n- `config/prod.yml`\n");
      const worktree = path.join(app, ".claude", "worktrees", "w");
      assert.equal(git(app, "worktree", "add", "-q", "-b", "w", worktree).status, 0);
      const base = git(worktree, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(worktree, "a.txt"), "worktree change\n");
      fs.mkdirSync(path.join(worktree, "config"));
      fs.writeFileSync(path.join(worktree, "config/prod.yml"), "db: swordfish\n");
      const { patch } = secondOpinion(dir, base, worktree);
      assert.match(patch, /\+worktree change/);
      assert.doesNotMatch(patch, /swordfish/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a protected folder around a repository, and a protected path in another case, stay out of the patch", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-case-"));
    try {
      const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
      const ws = path.join(dir, "ws");
      const app = path.join(ws, "App");
      const lib = path.join(ws, "vendor", "lib");
      for (const repo of [ws, app, lib]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
      }
      const fake = path.join(dir, "fake-reviewer.mjs");
      fs.writeFileSync(fake, "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'REVIEW\\n');\n");
      install(ws);
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(ws, "docs/agents/autonomy.md"), `| Command | \`node ${fake}\` |\n`);
      // The profile names the member's folder and file in lower case, and protects the whole vendor folder.
      fs.writeFileSync(path.join(ws, "docs/agents/verification.md"), "## Protected files\n\n- `app/config/private.txt`\n- `vendor/`\n");
      fs.writeFileSync(path.join(ws, ".gitignore"), "/App/\n/vendor/\n");
      const changed = (repo, file, marker) => {
        fs.writeFileSync(path.join(repo, "a.txt"), "base\n");
        git(repo, "add", ".");
        git(repo, "commit", "-qm", "init");
        const base = git(repo, "rev-parse", "HEAD").stdout.trim();
        fs.appendFileSync(path.join(repo, "a.txt"), "change\n");
        fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
        fs.writeFileSync(path.join(repo, file), `${marker}\n`);
        return base;
      };
      // Every file of a repository inside the protected folder stays out, so its patch is empty.
      const nested = secondOpinion(dir, changed(lib, "keys/token.txt", "s3cret"), lib);
      assert.match(nested.stdout, /SECOND_OPINION_UNAVAILABLE: the patch from \w+ is empty/);
      assert.doesNotMatch(nested.patch, /s3cret/);
      const member = secondOpinion(dir, changed(app, "Config/Private.txt", "hunter2"), app);
      assert.match(member.patch, /\+change/);
      assert.doesNotMatch(member.patch, /hunter2/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a member nested in another member finds the workspace's profile and runs its command from there", { skip: process.platform === "win32" }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-fleet-so-nested-"));
    try {
      const ws = path.join(dir, "ws");
      const outer = path.join(ws, "a");
      const sub = path.join(outer, "sub");
      const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
      for (const repo of [ws, outer, sub]) {
        fs.mkdirSync(repo, { recursive: true });
        spawnSync("git", ["init", "-q", "-b", "main", repo]);
        git(repo, "config", "user.email", "test@example.com");
        git(repo, "config", "user.name", "test");
      }
      // The command is a path relative to the workspace root, where it is installed.
      fs.writeFileSync(path.join(ws, "reviewer.mjs"), "import fs from 'node:fs';\nfs.writeFileSync(process.env.OUT, 'NESTED REVIEW\\n');\n");
      fs.mkdirSync(path.join(ws, "docs/agents"), { recursive: true });
      install(ws);
      fs.writeFileSync(path.join(ws, "docs/agents/autonomy.md"), "| Command | `node ./reviewer.mjs` |\n");
      fs.writeFileSync(path.join(ws, "docs/agents/verification.md"), "## Protected files\n\n- `a/sub/config/secrets.yml`\n");
      fs.writeFileSync(path.join(outer, ".gitignore"), "/sub/\n");
      // The member around it protects a file of its own, which stays out of the patch too.
      install(outer, { workspace: { repository: "acme/ws", path: "a" } });
      fs.mkdirSync(path.join(outer, "docs/agents"), { recursive: true });
      fs.writeFileSync(path.join(outer, "docs/agents/verification.md"), "## Protected files\n\n- `sub/keys/token.txt`\n");
      fs.writeFileSync(path.join(sub, "s.txt"), "base\n");
      git(sub, "add", ".");
      git(sub, "commit", "-qm", "init");
      const base = git(sub, "rev-parse", "HEAD").stdout.trim();
      fs.appendFileSync(path.join(sub, "s.txt"), "nested change\n");
      fs.mkdirSync(path.join(sub, "config"));
      fs.writeFileSync(path.join(sub, "config/secrets.yml"), "pw: hunter2\n");
      fs.mkdirSync(path.join(sub, "keys"));
      fs.writeFileSync(path.join(sub, "keys/token.txt"), "s3cret\n");
      const { stdout, reply, patch } = secondOpinion(dir, base, sub);
      assert.match(stdout, /Second opinion written/);
      assert.equal(reply, "NESTED REVIEW\n");
      assert.match(patch, /\+nested change/);
      assert.doesNotMatch(patch, /hunter2|s3cret/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
