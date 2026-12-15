# Phase 5 campaign recovery checks

15 December 2026

The [Phase 5 implementation](2026-12-14-phase-5-shared-battles.md) reached main in 27 groups. The last merge, [#3645](https://github.com/SwiggitySwerve/MekStation/pull/3645), has Git tree `a45113a827d449d95875c9d3107f820763df272c`. That is also the tree of the closed combined [#3630](https://github.com/SwiggitySwerve/MekStation/pull/3630). The comparison covers all 2,797 changed paths, including deletions.

The recorded trials and checks on the exact merges agreed for all 27 groups. Each side recorded 18,857 Jest, 142 Python, 45 Node and five browser verification passes. These are test executions across groups. Some suites ran more than once. The two skipped cases would write the economy and maintenance scenario packs.

## Recovery after a reload

[The browser save fix](https://github.com/SwiggitySwerve/MekStation/pull/3650) lets the browser recognize the edit it wrote when the server retained the campaign's house rules. The [reload checks](../../e2e/campaign-unload-adoption.spec.ts) exercised dates and battle outcomes separately. Both the trial and merge `ae2c750eed` retained all 100 date edits and all 100 battle outcomes. The trial controls lost 99 date edits and 96 battle outcomes. The controls on the merge lost all 100 of each. These results apply to Chromium under the tested shutdown delays.

## Recovery from stopped copies

- [Solo operations](../../src/services/persistence/cutover/histories/__tests__/soloOperationInspection.test.ts) used snapshot and journal saves before completion, after completion and after settlement. A missing or replaced match ID on a surviving encounter passed inspection even though live recovery refused it. Both readers now apply the [same rule](../../src/lib/campaign/battle/soloEncounterLink.ts). A completed history can still survive deletion of the encounter. A suspended battle must keep the original link.
- [An older journal](../../src/services/persistence/cutover/rehearsal/__tests__/rehearseCutover.test.ts) survived deletion of its campaign without a creation receipt. The journal itself verified, and the rehearsal previously reported that the copy could be activated. The check now reconciles campaign journals with the campaign inventory.
- A deliberate delete and a missing campaign row can leave the same kind of creation receipt. A [settled solo battle](../../src/services/persistence/cutover/rehearsal/__tests__/soloPilotCareers.test.ts) can also outlive its campaign. A revoked credential alone cannot establish the owner's intent. The report keeps the blocker and lists each missing campaign with its referencing table or journal.
- [Hosted match checks](../../src/services/persistence/cutover/rehearsal/__tests__/recordedBattles.test.ts) cover a reference from the match store alone and malformed metadata. The [link inventory](../../src/services/persistence/cutover/links/__tests__/sqliteLinkInventory.test.ts) now checks the registration as well as the mission when both identify a campaign. A conflicting registration previously went undetected. Invalid IDs now block without exposing their contents. Inventory hashes stayed identical for a valid mission and for a registration that repeated the same campaign ID.

The [offline command](../../scripts/phase5/rehearse.ts) ran against the same disposable copies before and after the change. With only the older journal left, the command at `ae2c750eed` returned 0. The updated command returned 2 and identified `earlier-journal` and `campaign-journal`. For a second copy with one owner deletion and one lost campaign row, both versions returned 2. The updated report named both campaign IDs and the source of each reference. The input hashes stayed unchanged, each report matched its proof hash and the supplied test credential appeared in neither the reports nor the console output.

The checks used disposable stores. The [operator guide](../../src/services/persistence/cutover/rehearsal/README.md) covers verification, investigation and rollback. An unresolved identity prevents activation. No live player data was migrated, and no replay fixture or stored digest was rewritten.
