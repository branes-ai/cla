// Branes.AI CLA check: shared logic for both phases.
//   Phase 1 (check-pr.js default export, event pull_request): read-only. Explains the
//     result on the run page and fails the job if someone is not covered. A fork can edit
//     the calling workflow in its own pull request, so this result is advisory only.
//   Phase 2 (report-pr.js, event workflow_run): trusted code from main with the base
//     repository's token. Recomputes the result, comments and sets the "Branes.AI CLA"
//     commit status, which is the signal to require.
// Uses no secrets: only the repository's GITHUB_TOKEN.
"use strict";
const fs = require("fs");
const { scramble, readList } = require("./signers-lib.js");

const MARK = "<!-- branes-cla-check -->";
const SIGN = "https://branes-ai.github.io/cla/sign/";
const CLA = "https://github.com/branes-ai/cla";

// Who on the pull request is not covered. Commit authors only; no pull request code runs.
async function evaluate(github, repo, number, signersFile) {
  const covered = readList(fs.readFileSync(signersFile, "utf8"));
  const commits = await github.paginate(github.rest.pulls.listCommits,
    { ...repo, pull_number: number, per_page: 100 });
  const people = new Map();
  const unlinked = new Set();
  for (const c of commits) {
    if (c.author && c.author.id) people.set(c.author.id, c.author.login);
    else unlinked.add((c.commit.author && c.commit.author.name) || "unknown");
  }
  const missing = [...people].filter(([id]) => !covered.has(scramble(id))).map(([, login]) => login);
  return { missing, unlinked: [...unlinked], ok: missing.length === 0 && unlinked.size === 0 };
}

function commentBody({ missing, unlinked, ok }, prUrl) {
  if (ok) return `${MARK}\n**Contributor License Agreement: all commit authors are covered.** Thank you.`;
  const lines = [MARK, "**A contributor license agreement is needed before this pull request can be merged.**", ""];
  if (missing.length) {
    lines.push("Not yet covered: " + missing.map((l) => `@${l}`).join(", "), "");
    lines.push("**Outside contributor?** Sign once on the signing page (about 2 minutes; your details stay private). This check then re-runs by itself within a few minutes. One signature covers every Branes.AI repository.");
    for (const l of missing) lines.push(`- @${l}: [sign the CLA](${SIGN}?login=${encodeURIComponent(l)}&pr=${encodeURIComponent(prUrl)})`);
    lines.push("",
      "**Joining Branes.AI as an employee, contractor or intern?** Do not sign. Your onboarding agreement covers you: ask your Branes.AI contact to add your GitHub username to the CLA allowlist. This check re-runs by itself within 15 minutes of that.",
      "",
      `**Contributing as part of your job at another company, or at a university?** Sign on the page above, and your employer or institution must also sign the [Corporate CLA](${CLA}/blob/main/CCLA.md). Contact kishore.kondapi@branes.ai.`,
      "");
  }
  if (unlinked.length) {
    lines.push(`**Commits not linked to a GitHub account** (author: ${unlinked.join(", ")}). The email address on these commits is not on any GitHub account, so they cannot be matched to a signature. Set your Git email to an address on your GitHub account (\`git config --global user.email\`), amend the commits and push again, or add that email in GitHub Settings → Emails.`, "");
  }
  lines.push(`To run this check again by hand, comment \`recheck\`. Agreements and instructions: ${CLA}`);
  return lines.join("\n");
}

// Updates our comment if there is one; creates one only when asked (failures).
async function upsertComment(github, repo, number, body, create) {
  const comments = await github.paginate(github.rest.issues.listComments,
    { ...repo, issue_number: number, per_page: 100 });
  const mine = comments.find((c) => c.body && c.body.includes(MARK));
  if (mine) {
    if (mine.body !== body) await github.rest.issues.updateComment({ ...repo, comment_id: mine.id, body });
  } else if (create) {
    await github.rest.issues.createComment({ ...repo, issue_number: number, body });
  }
}

async function writeSummary(core, result, prUrl) {
  if (result.ok) {
    core.summary.addHeading("Contributor License Agreement: all commit authors are covered", 2);
    return core.summary.write();
  }
  return core.summary
    .addHeading("Contributor License Agreement not yet accepted", 2)
    .addRaw(`At least one commit author on [this pull request](${prUrl}) is not yet covered by a Branes.AI contributor agreement, so the merge is blocked. This is expected, not a build error. The comment on the pull request has a personal signing link for each person.`, true)
    .addTable([
      [{ data: "Who you are", header: true }, { data: "What to do", header: true }],
      ["Outside contributor", `Sign on the <a href="${SIGN}">signing page</a>; this check re-runs by itself`],
      ["Branes.AI employee, contractor or intern", "Do not sign. Ask your Branes.AI contact to add you to the CLA allowlist"],
      ["Contributing for an employer or university", `Sign on the page, and your organization signs the <a href="${CLA}/blob/main/CCLA.md">Corporate CLA</a>`],
    ])
    .write();
}

function failureText(result) {
  return `Contributor License Agreement not yet accepted by: ${[...result.missing, ...result.unlinked].join(", ")}`;
}

// Phase 1: read-only. The comment and the commit status come from phase 2.
async function checkPr({ github, context, core, signersFile }) {
  const pr = context.payload.pull_request;
  if (!pr) return core.info("Not a pull request event; nothing to check.");
  const result = await evaluate(github, context.repo, pr.number, signersFile);
  await writeSummary(core, result, pr.html_url);
  if (result.ok) return core.info("All commit authors are covered by the Branes.AI CLA.");
  core.setFailed(`${failureText(result)}. See ${pr.html_url}`);
}

module.exports = checkPr;
Object.assign(module.exports, { evaluate, commentBody, upsertComment, writeSummary, failureText, MARK, SIGN });
