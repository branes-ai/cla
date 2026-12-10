# Branes.AI Contributor License Agreements

Contributions to Branes.AI open-source projects are accepted under these agreements.

| Agreement | Who accepts it | How |
| --- | --- | --- |
| [Individual CLA](ICLA.md) ([fillable PDF](pdf/BranesAI_Individual_CLA.pdf)) | Every contributor | Sign on the [signing page](https://branes-ai.github.io/cla/sign/) (details kept private). Signed the PDF instead? Send it to kishore.kondapi@branes.ai |
| [Corporate CLA](CCLA.md) ([fillable PDF](pdf/BranesAI_Corporate_CLA.pdf)) | Employers and universities whose people contribute | Signed once by an authorized signatory; send to kishore.kondapi@branes.ai |

## Joining Branes.AI as an employee, contractor or intern

You do not sign the Individual CLA on GitHub. Your onboarding agreement covers your work. Before your first pull request, your Branes.AI contact adds your GitHub username to the CLA allowlist, so the CLA check passes automatically. If the bot asks you to sign anyway, ask your contact to add you; the check re-runs by itself within 15 minutes.

## Filling in the PDFs

The PDFs are fillable: open them in any PDF reader, type into the shaded fields, then sign. Write dates as **DD Month YYYY** (for example, 10 November 2026) so they read the same in the US and Europe.

See [CONTRIBUTING.md](https://github.com/branes-ai/cla/blob/main/CONTRIBUTING.md) for step-by-step instructions.

Agreement texts are versioned. If a text changes, it gets a new version and a new signature store, and contributors are asked to accept the new version.

## Adding the check to a repository

Copy both files from [`callers/`](callers) into the repository's `.github/workflows/`:

| File | Event | What it does |
| --- | --- | --- |
| `cla.yml` (name `CLA`) | `pull_request`, `issue_comment` | Phase 1: checks the commit authors with a read-only token and explains the result on the run page. Comment `recheck` on a pull request to run it again. |
| `cla-report.yml` | `workflow_run` of `CLA` | Phase 2: recomputes the result with trusted code from `main` of this repository, comments on the pull request and sets the **`Branes.AI CLA`** commit status. |

To make the agreement a merge requirement, require the `Branes.AI CLA` status in the branch rule, not the `CLA` job: a pull request from a fork can edit its own copy of `cla.yml`, but not `cla-report.yml`, which always runs from the default branch.

Neither workflow uses `pull_request_target`, which GitHub blocks in public repositories by default since December 2026, and neither checks out or runs pull request code.

**Migrating from the single-file check:** once the two-phase version is on `main` here (the callers use `@main`), replace `.github/workflows/cla.yml` with `callers/cla.yml`, add `callers/cla-report.yml`, and merge both to the default branch. The phase 2 report starts working once `cla-report.yml` is on the default branch.

Tests for the scripts: `node --test .github/scripts/test/*.test.js` (Node 20 or later, no dependencies).
