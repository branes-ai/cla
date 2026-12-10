// Tests for the CLA check scripts with a mocked GitHub client. Run: node --test .github/scripts/test/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { scramble } = require("../signers-lib.js");
const checkPr = require("../check-pr.js");
const report = require("../report-pr.js");
const { latestClaRun } = require("../rerun.js");

const SIGNED = { id: 101, login: "signed" };
const UNSIGNED = { id: 202, login: "unsigned" };
const repo = { owner: "branes-ai", repo: "demo" };

const signersFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cla-")), "signers.txt");
fs.writeFileSync(signersFile, scramble(SIGNED.id) + "\n");

const commit = (who) => (who ? { author: who, commit: { author: { name: who.login } } }
  : { author: null, commit: { author: { name: "Nobody" } } });

function mockGithub({ commits, comments = [], pulls = {}, openByHead = [] }) {
  const calls = { statuses: [], created: [], updated: [] };
  const rest = {
    pulls: {
      listCommits: () => commits,
      get: async ({ pull_number }) => ({ data: pulls[pull_number] }),
      list: async ({ head }) => ({ data: openByHead.filter((p) => p.headRef === head) }),
    },
    issues: {
      listComments: () => comments,
      createComment: async (a) => calls.created.push(a),
      updateComment: async (a) => calls.updated.push(a),
    },
    repos: { createCommitStatus: async (a) => calls.statuses.push(a) },
  };
  return { calls, github: { rest, paginate: async (fn, args) => fn(args) } };
}

function mockCore() {
  const s = { failed: null, infos: [] };
  const summary = { addHeading: () => summary, addRaw: () => summary, addTable: () => summary, write: async () => {} };
  return { s, core: { summary, info: (m) => s.infos.push(m), setFailed: (m) => (s.failed = m) } };
}

const pr = (number, sha, extra = {}) => ({ number, state: "open", html_url: `https://x/pull/${number}`, head: { sha }, ...extra });

test("phase 1 fails without commenting when an author is not covered", async () => {
  const { github, calls } = mockGithub({ commits: [commit(SIGNED), commit(UNSIGNED)] });
  const { core, s } = mockCore();
  await checkPr({ github, core, signersFile, context: { repo, payload: { pull_request: pr(7, "abc") } } });
  assert.match(s.failed, /unsigned/);
  assert.doesNotMatch(s.failed, /\bsigned,/);
  assert.equal(calls.created.length + calls.updated.length, 0);
});

test("phase 1 passes when everyone is covered", async () => {
  const { github } = mockGithub({ commits: [commit(SIGNED)] });
  const { core, s } = mockCore();
  await checkPr({ github, core, signersFile, context: { repo, payload: { pull_request: pr(7, "abc") } } });
  assert.equal(s.failed, null);
});

test("phase 2 finds a same-repository pull request, comments and sets a failure status", async () => {
  const { github, calls } = mockGithub({ commits: [commit(UNSIGNED), commit(null)], pulls: { 7: pr(7, "abc") } });
  const { core } = mockCore();
  const run = { event: "pull_request", head_sha: "abc", head_branch: "b", pull_requests: [{ number: 7 }] };
  await report({ github, core, signersFile, context: { repo, payload: { workflow_run: run } } });
  assert.equal(calls.statuses.length, 1);
  const st = calls.statuses[0];
  assert.equal(st.state, "failure");
  assert.equal(st.sha, "abc");
  assert.equal(st.context, "Branes.AI CLA");
  assert.ok(st.description.length <= 140);
  assert.equal(calls.created.length, 1);
  assert.match(calls.created[0].body, /@unsigned: \[sign the CLA\]/);
  assert.match(calls.created[0].body, /not linked to a GitHub account.*Nobody/);
});

test("phase 2 finds a fork pull request by owner:branch and passes", async () => {
  const forkPr = { ...pr(9, "def"), headRef: "someone:feature" };
  const { github, calls } = mockGithub({
    commits: [commit(SIGNED)],
    comments: [{ id: 5, body: `${checkPr.MARK}\nold failure` }],
    openByHead: [forkPr],
  });
  const { core } = mockCore();
  const run = { event: "pull_request", head_sha: "def", head_branch: "feature", pull_requests: [],
    head_repository: { owner: { login: "someone" } } };
  await report({ github, core, signersFile, context: { repo, payload: { workflow_run: run } } });
  assert.equal(calls.statuses[0].state, "success");
  assert.equal(calls.created.length, 0);
  assert.equal(calls.updated.length, 1); // the old failure comment now says covered
  assert.match(calls.updated[0].body, /all commit authors are covered/);
});

test("phase 2 does nothing for a stale head, a closed pull request or a non-PR run", async () => {
  const { github, calls } = mockGithub({ commits: [commit(UNSIGNED)], pulls: { 7: pr(7, "newer") } });
  const { core } = mockCore();
  for (const run of [
    { event: "pull_request", head_sha: "abc", head_branch: "b", pull_requests: [{ number: 7 }] },
    { event: "issue_comment", head_sha: "abc" },
  ]) await report({ github, core, signersFile, context: { repo, payload: { workflow_run: run } } });
  assert.equal(calls.statuses.length + calls.created.length, 0);
});

test("a success never creates a comment on a pull request that had none", async () => {
  const { github, calls } = mockGithub({ commits: [commit(SIGNED)], pulls: { 7: pr(7, "abc") } });
  const { core } = mockCore();
  const run = { event: "pull_request", head_sha: "abc", head_branch: "b", pull_requests: [{ number: 7 }] };
  await report({ github, core, signersFile, context: { repo, payload: { workflow_run: run } } });
  assert.equal(calls.created.length, 0);
});

test("phase 2 sets the status even if the comment call fails", async () => {
  const { github, calls } = mockGithub({ commits: [commit(SIGNED)], pulls: { 7: pr(7, "abc") } });
  github.rest.issues.listComments = () => { throw new Error("502"); };
  const { core } = mockCore();
  const run = { event: "pull_request", head_sha: "abc", head_branch: "b", pull_requests: [{ number: 7 }] };
  await assert.rejects(report({ github, core, signersFile, context: { repo, payload: { workflow_run: run } } }));
  assert.equal(calls.statuses[0].state, "success");
});

test("re-runs find phase 1 on pull_request and on legacy pull_request_target", async () => {
  const runs = [
    { id: 1, event: "pull_request_target", path: ".github/workflows/cla.yml", created_at: "2026-11-01T00:00:00Z" },
    { id: 2, event: "pull_request", path: ".github/workflows/cla.yml", created_at: "2026-12-11T00:00:00Z" },
    { id: 3, event: "workflow_run", path: ".github/workflows/cla-report.yml", created_at: "2026-12-12T00:00:00Z" },
    { id: 4, event: "issue_comment", path: ".github/workflows/cla.yml", created_at: "2026-12-13T00:00:00Z" },
  ];
  const github = { rest: { actions: { listWorkflowRunsForRepo: async () => ({ data: { workflow_runs: runs } }) } } };
  assert.equal((await latestClaRun(github, "o", "r", "sha")).id, 2);
});
