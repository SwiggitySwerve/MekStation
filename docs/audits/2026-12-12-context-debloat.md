# MekStation instruction cleanup, 12 December 2026

Compared with `b8cd84784`, the cleanup removed 46 Markdown files. The root instructions fell by 44%. The three remaining directory guides cover components, scripts and OpenSpec. Sizes use the bytes stored in Git. A session only needs the directory guides that apply to its work.

| Instructions     |   Before |    After |  Removed |
| ---------------- | -------: | -------: | -------: |
| Root             | 14,872 B |  8,329 B |  6,543 B |
| Directory guides | 21,374 B |  4,584 B | 16,790 B |
| Combined         | 36,246 B | 12,913 B | 23,333 B |

## What changed

- Removed 36 obsolete planning drafts and notepads, six outdated guides and validation reports, and four redundant directory instruction files.
- Replaced stale counts, directory maps and repeated command lists with short guidance. Kept route compatibility and Electron security in the root. Moved browser project selection and capture rules to the [browser checklist](../../e2e/TESTING_CHECKLIST.md).
- Fixed stale paths and commands in live documentation. Preserved application code, tests, catalogs, active requirements, historical evidence and the complete working invariants, including 5a.

## Verification and limits

The 15 numbered invariants and 5a match the original bytes. The repository invariant checker passed on 9,519 files and all 25 of its tests passed. The reference scan found no live links to the 46 removed files. The unfiltered baseline check exits 1. It flags 22 references to deleted paths in five prior evaluation documents and three dated audits, including the relative link in the [October project review](2026-10-18-project-review.md). Those records describe the old tree and remain unchanged. The raw dead-reference count fell from 806 to 780.

This was a deterministic cleanup. No new blinded trials ran. The inventory recorded no guide reads in the available trace data, which cannot establish that a guide went unused. The [earlier evaluation](../agent-text-eval/scorecard.md) used a different branch and different instructions. These measurements establish a smaller text footprint. They do not measure changes in task success, turns or spend.
