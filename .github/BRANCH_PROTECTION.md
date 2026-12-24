# Branch protection

Changes to `main` go through pull requests. One check is required,
`Lint and Test`: the last job of PR Checks. It runs unconditionally and fails
unless every job it needs succeeded or was gated off, so a skipped job cannot
slip through as a pass (`scripts/ci/required-check.mjs`).

## Settings

Set by hand on GitHub under **Settings** → **Branches**, for `main`:

- Pull request required, no approvals needed; an approval goes stale on new commits.
- Required status check: `Lint and Test`. The branch need not be up to date with `main`.
- Conversations resolved before merging.
- No force pushes, no branch deletion.
- Administrators may bypass these rules.

## When the check does not arrive

- **"Expected" on a draft.** A draft skips the browser, simulation and build
  jobs, and its last job is named `Draft checks (mark ready to run the rest)`.
  Mark the pull request ready for review.
- **"Guard: PR Checks run … missing Lint and Test".** GitHub finished a run
  without creating the job, so `lint-and-test-guard.yml` posted a failed status
  on the commit. Re-run PR Checks; the failure clears when the real job passes.
- **"Pending" and never finishes.** A `Lint and Test` status left on an old
  commit by another workflow blocks merging. Merge `origin/main` into the branch
  and push; the new commit carries only the job's own result.
