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

## Follow-up after [#3651](https://github.com/SwiggitySwerve/MekStation/pull/3651)

The comparison build was `174a12cde8`. These checks used disposable copies, isolated browser databases and production bundles with the test bridge enabled.

### Edits across two reloads

The [pending-write journey](../../e2e/campaign-pending-write-adoption.spec.ts) let the first save land, failed the next document's read, advanced another day and reloaded again. Chromium, Firefox and WebKit all replaced the second date with the first on the comparison build. All three kept the later date and saved it once with the fix. The unchanged control sent no second write. This checks document reloads within a profile. It does not measure disk durability after a hard crash.

The [store tests](../../src/stores/campaign/__tests__/campaignPendingOutcomeAdoption.test.ts) also reload the separately persisted roster. They cover salaries of zero and 5,000, a later edit and another save. A missing or null salary uses the role default. The [same roster projection](../../src/stores/campaign/campaignRosterStore.helpers.ts) now supplies saves and fast-forward packs. No pack was regenerated.

The [pending-edit tests](../../src/stores/campaign/__tests__/campaignPendingWriteAdoption.test.ts) also covered a missing roster key and a key naming a different campaign while the server still held the original revision. The next save omitted the roster in both cases. Recovery now retains the verified roster from that revision, or from the browser's own landed flush. An existing local roster wins, including an empty one.

When the verified row had no roster, both a clean cache hit and a pending edit could show the previous campaign's units. The browser now initializes an empty roster for the loaded campaign if it has none of its own. The clean read sends no write. A guarded refresh stops if changing the roster invalidates the request.

### Browser differences

- Firefox returned a newer contract offline even with service workers blocked. The [reader gate](../../src/pages-modules/api/campaignLifecycleGate.ts) now prevents HTTP storage as well as varying by reader level. [Browser validation](../../src/instrumentation-client.ts) avoids Zod's dynamic-code probe under the existing content security policy.
- WebKit exposed labels on SVG elements without a permitted role. The [overlay tests](../../src/components/gameplay/overlays/__tests__/FiringArcOverlay.test.tsx) check accessible names and roles, including the combat summary. The native radio test moves to the previous option without depending on wraparound.
- The [solo journey](../../e2e/campaign-solo-operations.spec.ts) blocks service workers for its request interception and requires proof that the committed response was actually withheld. The [offline test](../../e2e/campaign-lifecycle-sw-vary.spec.ts) still requires the production worker to control the page.
- WebKit returned a successful warm response while its worker was still activating. The [shared wait](../../e2e/helpers/campaignUnload.ts) now checks activation before offline or unload requests. Chromium timed out waiting for network inactivity on the [ten-contract journey](../../e2e/campaign-long-browser-signoff.spec.ts). The trace showed a single campaign read per document and no save loop. The test waits for the reloaded stores and rendered history. A control with only nine roster missions failed the ten-mission assertion.

### Evidence after deletion or loss

The [replica](../../src/services/persistence/cutover/rehearsal/__tests__/replicaJournal.test.ts) and [retained-record](../../src/services/persistence/cutover/rehearsal/__tests__/retainedCampaigns.test.ts) tests exercise missing owners, paired and unpaired streams, private grant IDs and surviving rows. A source journal and a replica for the same missing campaign are reported separately. No receipt can establish deletion intent.

The rehearsal also checks assignments, delivery epochs and generations, committed actions, detached journal references and saved battle openings. A journal with only a command batch left previously passed, as did an empty journal that still recorded a prior commit. Both now block. The report names a campaign only when its identity can be established. Rejected requests and private session keys alone do not establish a campaign reference.

The offline command ran twice against each of six stopped databases, reusing the same verified backup within each pair. The healthy campaign and replica returned 0 with identical reports and proof hashes. On the comparison build, a replica, replacement receipt, public applied view or authority migration left alone returned 0, as did all four together. The updated command returned 2 in all five cases. The combined report named the campaign and all four sources. The source bytes, history hashes and link hashes matched within every pair. Separate new backups include their creation time and therefore have different backup hashes.

The [registration test](../../src/services/persistence/cutover/links/__tests__/campaignCreationLinks.test.ts) used the match creation route. An initial GM seat and two creation claims previously produced five dangling references. Matching registration now establishes the session before its first revision. The reader still blocks an unknown force, ordinary claim on an absent mission, missing GM binding, ambiguous reserved mission ID or mismatched registration.

### Co-op preview limits

The [accepted-request checks](../../src/__tests__/integration/coopMissionLaunchCheckpoint.test.ts) start with synchronized contributions. The page that sent a request can repeat it after a lost reply. Once the campaign checkpoint lands, another page can reuse the recorded encounter.

A separate route experiment dropped the reply after a real HTTP 201 and before the checkpoint. The campaign journal advanced from revision 3 to 4. A fresh launch attempt first received `CAMPAIGN_NOT_CONVERGED`. After both participant cursors caught up, only the requested head revision differed and the server returned `COOP_MISSION_IDENTITY_CONFLICT`. Repeating the original request still recovered the same match. This test supplied synchronized contributions and replaced the page's in-memory launch owner. It did not reload a browser or test a server restart.

In Chromium, two test identities joined through the co-op pages and reviewed the same rules. The control used an empty campaign and placeholder mission IDs. The second campaign used two test missions saved through the mission store and a roster unit on the root force. The server record confirmed both mission IDs. At that point the host saw both missions and the unit. The guest saw the same root force with no units or missions.

In each campaign the host opened one launch page first and the guest opened the other first. Both clients sent the same force in all four cases. The [participation check](../../src/lib/multiplayer/server/authorizeCampaignParticipation.ts) refused the second claim with `foreign-force`. When the guest opened first, the host received the guest's verified player ID, but the [launch page](../../src/pages/gameplay/campaigns/[id]/missions/[missionId]/launch.tsx) looked up a role label. Changing the guest's choice also returned `conflicting-choice`. Launch remained disabled. This experiment did not observe a completed battle in the browser.

In a separate server experiment, a player concession, journal-enabled concession, server opponent concession and reconnect timeout all completed a hosted mission. None advanced the campaign journal, changed its state digest or wrote a campaign outcome receipt, including after recovery. The opponent concession was injected and the timeout used a test clock. A synthetic host reconciliation applied once and a repeat did nothing. Delivery to a process listener alone did not establish campaign settlement.

The [cross-stream delivery change](../../openspec/changes/add-cross-stream-effect-receipts/tasks.md) proposes the missing durable handoff. Work has not started. It needs evidence for each terminal path, including outcomes with no campaign consequences. The separate [co-op day retry limitations](../../src/stores/campaign/coopDayAdvance.ts) also remain open. No change in this follow-up enables live cutover or removes a campaign ownership check.
