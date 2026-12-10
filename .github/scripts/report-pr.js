// Phase 2 of the Branes.AI CLA check: runs on workflow_run after the "CLA" workflow
// (phase 1, event pull_request) completes. This code and the workflow that runs it come
// from main of branes-ai/cla and the base repository's default branch, never from the
// pull request, so a fork cannot change them. It ignores phase 1's result, recomputes
// from the GitHub API, comments, and sets the "Branes.AI CLA" commit status.
"use strict";
const { evaluate, commentBody, upsertComment, writeSummary, failureText, SIGN } = require("./check-pr.js");

const STATUS_CONTEXT = "Branes.AI CLA";

// The open pull request whose head is the run's commit. workflow_run.pull_requests is
// empty for pull requests from forks, so fall back to the fork's owner:branch.
async function findPullRequest(github, repo, run) {
  for (const p of run.pull_requests || []) {
    const { data } = await github.rest.pulls.get({ ...repo, pull_number: p.number });
    if (data.state === "open" && data.head.sha === run.head_sha) return data;
  }
  const owner = run.head_repository && run.head_repository.owner && run.head_repository.owner.login;
  if (!owner || !run.head_branch) return null;
  const { data } = await github.rest.pulls.list(
    { ...repo, state: "open", head: `${owner}:${run.head_branch}`, per_page: 100 });
  return data.find((p) => p.head.sha === run.head_sha) || null;
}

module.exports = async ({ github, context, core, signersFile }) => {
  const run = context.payload.workflow_run;
  if (!run || run.event !== "pull_request") return core.info("Not a pull request run; nothing to report.");
  const pr = await findPullRequest(github, context.repo, run);
  // The pull request moved on or closed: the run for its new head reports instead.
  if (!pr) return core.info(`No open pull request has head ${run.head_sha}; nothing to report.`);

  const result = await evaluate(github, context.repo, pr.number, signersFile);
  const description = result.ok ? "All commit authors are covered" : failureText(result);
  await github.rest.repos.createCommitStatus({
    ...context.repo,
    sha: run.head_sha,
    state: result.ok ? "success" : "failure",
    context: STATUS_CONTEXT,
    description: description.length > 140 ? description.slice(0, 137) + "..." : description,
    target_url: result.ok ? pr.html_url : SIGN,
  });
  // After the status: a failed comment call must not leave a stale status behind.
  await upsertComment(github, context.repo, pr.number, commentBody(result, pr.html_url), !result.ok);
  await writeSummary(core, result, pr.html_url);
  if (result.ok) return core.info(`#${pr.number}: all commit authors are covered.`);
  core.info(`#${pr.number}: ${failureText(result)}.`); // phase 1 already failed; the status blocks the merge
};

module.exports.findPullRequest = findPullRequest;
module.exports.STATUS_CONTEXT = STATUS_CONTEXT;
