# Branch protection

Changes to `main` go through pull requests. One check is required,
`Lint and Test`: the last job of PR Checks. It runs unconditionally and fails
unless every job it needs succeeded or was gated off, so a skipped job cannot
slip through as a pass (`scripts/ci/required-check.mjs`).

## Setup

With the [GitHub CLI](https://cli.github.com/) authenticated:

```bash
bash .github/scripts/setup-branch-protection.sh      # Linux, macOS
.\.github\scripts\setup-branch-protection.ps1        # Windows PowerShell
```

The script sets these rules on `main`; set the same ones by hand under
**Settings** → **Branches** if preferred.

- Pull request required, 1 approval, stale approvals dismissed on new commits.
- Required status check: `Lint and Test`, with the branch up to date with `main`.
- Conversations resolved before merging.
- Enforced for administrators; no force pushes, no branch deletion.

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
