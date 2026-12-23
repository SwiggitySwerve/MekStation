# MekStation rework

**Status · 16 December 2026.** Phases 0–4 met the development checks recorded under each phase. Solo campaign battles run from the campaign wizard through launch, play, recovery and settlement. Phase 5 delivered shared rules review, recorded battle inputs and an offline conversion rehearsal. Co-op mission launch, hosted settlement and the live switch remain open. The [editor and printing checks](../../docs/audits/2026-12-16-phase-6-customizer.md) and [desktop playthrough](../../docs/audits/2026-12-16-mekstation-playthrough.md) cover local builds based on `28d9de78d3`. The playthrough includes four settled battles across two solo campaigns, an interactive skirmish and two automatic battles. No production path has been retired, and no published rules edition has been checked independently. [Open work](#open-work) lists what stands between this state and the Done-when lines.

## Decisions · 12 December 2026

- Follow clear published tabletop rules, including applicable errata. Cite edition and page. Where unclear, use the [pinned MegaMek reference](../../config/reference-policy/derivation.json) with revision and file lines. Record intentional differences beside the owning rule with an example. If neither settles a case, mark it unresolved.
- Keep the app. Build the replacement inside this repository behind the existing points where the app loads units and submits actions. Share only facts that mean the same thing across unit families. A design, a campaign unit and its state during battle have different lifetimes.
- Make **one production cutover**. Compare old and new behavior offline during development. Convert required records once. Ship one active format and one engine. A failed conversion leaves the original usable. Never invent missing facts or rewrite historical outcomes to make them fit.
- Support [campaign house rules](CAMPAIGN-HOUSE-RULES.md). Start from versioned defaults. The GM can change supported settings for future battles. Players see the differences before deployment. Each battle keeps the rules it started with.
- This thread integrates each wave. Use short, parallel Opus tasks for independent work within it. Finish the wave before starting the next. End each phase with a fresh independent check of the combined result. Record revision, checks, discrepancies and retired paths here. Any unexplained difference keeps that phase open. Keep mechanical refactors separate from rule corrections.

## Open work

Checked against the working tree on 16 December 2026. Items 4 and 10 were rechecked on 19 December. Items marked **decision** need an owner ruling before code changes.

1. **Co-op mission launch (Phase 5).** The [launch page](../../src/pages/gameplay/campaigns/%5Bid%5D/missions/%5BmissionId%5D/launch.tsx) still looks up the other player's pick by role label, while the server sends the verified player ID. Both seats still claim the campaign's root force, so the second claim is refused as `foreign-force`. The launch page now shows the refusal and keeps launch disabled. **Decision:** per-seat force selection or GM assignment. Then fix the lookup and add a two-browser launch test. Test a host reload between the accepted request and the checkpoint in the same change, because the launch attempt is held only in memory.
2. **Hosted settlement (Phase 5).** Concession and reconnect timeout complete a hosted mission without writing a campaign outcome ([co-op preview limits](../../docs/audits/2026-12-15-phase-5-recovery.md#co-op-preview-limits)). [`add-cross-stream-effect-receipts`](../changes/add-cross-stream-effect-receipts/tasks.md) has not started. Eleven co-op day retry tests remain skipped.
3. **Live switch (Phase 5).** Nothing has been switched. The [operational boundary](#5--convert-and-switch-once) applies. By code reading, not execution, a rehearsal interrupted while writing the browser or carried backup leaves a partial file that fails every rerun into the same output directory. It fails closed. Write those files through a temporary name, as the SQLite copies do, or give the failure its own code and operator guidance.
4. **Campaign time between battles (Phase 4).** The [Solo recovery desk](../../src/lib/campaign/recovery/RULES.md) now supports optional repairs, reloads, rest, clinic care, practice and paid skill improvements. The [two-mission checks](../../docs/audits/2026-12-19-solo-two-missions.md) include narrow-screen confirmation and lost-reply recovery. General day processing and advanced medical treatment remain separate. Only reserves can take another seat. **Decision** on transferring a surviving pilot from a destroyed unit remains open. Lost owner credentials still cannot be recovered.
5. **Hidden movement (Phase 3).** The AI plans with the player's true positions while the player's board withholds AI moves until the phase closes. The board can therefore offer a destination the server refuses with a generic message. **Decision:** reveal the moves in the player's view, or filter the AI's inputs. Filtering changes AI choices and seeded histories, which is a replay STOP.
6. **Auto-resolve drift (Phase 3).** [`runToCompletion`](../../src/engine/GameEngine.ts) skips three steps that interactive play runs: the piloting roll after 20 or more physical damage, terrain heat and morale. One shared owner is a mechanical change. Enabling the steps changes seeded streams and needs attribution and a decision first.
7. **Rules sources (Phases 0–3).** Construction, BV, movement, combat and both house-rule defaults rest on the pinned MegaMek revision. No published edition or errata has been checked independently. Both construction runs still exit 1 because the gyro step and fixed-wing patchwork armor are unmeasured. Neither counts as matched.
8. **Historical continuation (Phase 3).** Producer 2 covers two incompatible hull-down calculations. All 64 sampled interactive BattleMech shots match the verified historical path. Other families and mixed or ambiguous histories are refused for continuation. Legacy production recovery applies current defaults when the recording has no choices ([historical continuation](../../docs/audits/2026-12-14-phase-3-campaign-encounters.md#historical-continuation)).
9. **Snapshot pauses (Phase 4).** One 477 ms command and one 28,067 ms command remain unexplained. In 50 fresh repeats of the slower move, no snapshot command exceeded 20 ms, and the original pause has no CPU or statement trace. Capture a trace if it recurs.
10. **Custom-unit combat.** The [Solo journey](../../docs/audits/2026-12-19-solo-two-missions.md) covers a saved custom design through two settled missions and both replays. Its seeded cases verify exact damaged redeployment, replenishment, service and training. This leaves the separate [CAMP-01H witness requirements](../changes/prove-saved-custom-unit-campaign-journey/tasks.md) open.
11. **Turn-limit timing (Phase 3).** Both short solo missions ended at turn 3 Initiative after two played turns. Interactive play checks the limit after each command. Auto-Resolve checks at the end of a turn. The [playthrough](../../docs/audits/2026-12-16-mekstation-playthrough.md#the-last-turn) records the difference and the decision needed before changing seeded outcomes.
12. **Phase 6 follow-up.** See [Phase 6](#6--simplify-the-editor-and-finish-the-app).

## 0 · Define the minimum rules and capture the current behavior

**0.1 · Rules pass complete.** Revised 98 [game specs](../specs/README.md) and checked headings, links, examples and active change targets against d5b4184e8. The [review notes](../../docs/audits/2026-12-12-mekstation-direction.md#checks-on-the-shortened-rules) distinguish rule corrections, app differences and existing terminology failures. Full rule coverage remains unproved.

**0.2 · Inventory complete.** The [campaign trace](../../docs/audits/2026-12-12-mekstation-direction.md#campaign-trace-at-d5b4184e8), [seven family checks](../../docs/audits/2026-12-12-mekstation-direction.md#seven-unit-families-at-d5b4184e8) and [storage inventory](../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover) identify conflicting admission rules and records that need reconciliation. No player data was opened.

**0.3 · Reproduced and reviewed.** At d5b4184e8 the [controlled checks](../../docs/audits/2026-12-12-mekstation-direction.md#reproductions-at-d5b4184e8) reproduced lost equipment on save, lost campaign damage at launch and duplicate pilot credit on retry. Both AI paths counted movement cost as distance. A separate player move submitted without a path omitted the cost of a final turn. The probes used synthetic inputs and temporary storage. No production paths have been retired.

**Phase 0 review.** Both independent reviews are complete. The follow-up resolved the reported rule contradictions, checked the save control and added missing stores. All 247 OpenSpec items passed. Strict terminology still reports 16 errors and one warning in seven untouched files. No gameplay fix or conversion is claimed.

## 1 · Give each unit one meaning

**1.1 · Complete.** The [identity rules](../changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md) separate design revisions, individual installations and campaign condition. Against d5b4184e8, 28 of 30 focused tests passed. The two failures show the Locust losing six slots and a new design gaining fixed system cells on its second save. Moving and removing identical equipment copies and swapping roster positions across matches passed.

**1.2 · Complete in the worktree.** The [preservation checks](../../docs/audits/2026-12-12-mekstation-direction.md#phase-1-preservation-checks) cover both original designs and seven family examples. All 144 Triple Strength Myomer designs kept their measured placements and BV on reopen. Campaign adoption, repair limits, force totals, launch and recovery use server-owned copies for bound units. The [legacy policy](../changes/preserve-design-and-campaign-unit-identity/design.md#older-campaigns-and-recordings) preserves older records without assigning them a made-up revision.

**Phase 1 review.** The [independent recheck](../../docs/audits/2026-12-12-mekstation-direction.md#phase-1-independent-review) closed the historical adoption and older draft findings. The [verification record](../../docs/audits/2026-12-12-mekstation-direction.md#phase-1-verification-and-limits) covers 204 Jest suites and six Chromium scenarios on changes based on d5b4184e8. New custom assignments no longer default to version 1. Bound units no longer use live designs as substitutes. No historical path was retired. The [Phase 2 patchwork armor check](../../docs/audits/2026-12-12-mekstation-direction.md#what-the-editor-retained) explains the Aquagladius first-load BV difference.

**Done when** each supported family preserves the design and installed equipment across the cycle, edits affect only intended facts, two instances can diverge safely and unsupported input fails before a write.

## 2 · Calculate once

**2.1 · Examples established.** The [first run](../changes/verify-shared-unit-calculations/tasks.md) of 429 cases exposed 194 failures in construction, Battle Value (BV), movement and combat. The checks use the pinned MegaMek revision. Published editions and errata still need independent verification.

**2.2 · Complete in the worktree.** The [December 14 verification](../../docs/audits/2026-12-12-mekstation-direction.md#integrated-phase-2-verification) on `8c230145b` plus local changes found matching BV and validity on all 9,815 designs. BV survived saving and reopening 9,421 editable designs. All 394 capital views refused writes. Production supplies every additive mass term. BattleMech BV still imports helpers under `scripts/validate-bv-*`. The gyro and fixed-wing support armor ceiling settings remain unmeasured.

**Phase 2 review.** The [combined checks](../../docs/audits/2026-12-12-mekstation-direction.md#final-regression-checks) covered 330,966 movement entries, 7,440 combat comparisons and historical recovery. [Independent reviews](../../docs/audits/2026-12-12-mekstation-direction.md#independent-review-and-retired-paths) checked construction, individual mounts after save, attack decisions and changes to generated games. The shared ProtoMech hit path replaces the obsolete dispatcher and its test. Historical readers remain available. Standalone logs support review and omit some private state. The [MekStation v1 defaults](CAMPAIGN-HOUSE-RULES.md#first-two-settings) are fixed. Configuration belongs to Phase 3.

**Done when** each supported family has measured coverage and all differences have a sourced explanation. Saving an unchanged design preserves its meaning and results. No tolerance hides lost equipment or an incorrect rule.

## 3 · Run a campaign encounter through one engine

**3.1 · Complete in development.** The [solo service](../../src/lib/campaign/battle/RULES.md) binds a reviewed campaign snapshot to a match. Player, AI and simulation actions use the same command validation, combat dice and ordered events. A refused action consumes no dice. A planner can submit a validated Pass after a refusal.

**3.2 · Complete in development.** [Headless play and recovery](../../docs/audits/2026-12-14-phase-3-campaign-encounters.md#play-and-recovery) reproduced a victory and a defeat with original campaign, force, unit and pilot identities. The victory ran under both storage modes. Restarts before and after damage retained the same remaining actions, rolls, events and outcome. Every event prefix reconstructed the expected state. The [Phase 4 service](../../src/lib/campaign/battle/soloSettlement.ts) applies the completed result.

**House rules.** [The solo owner](../../src/lib/campaign/authority/soloAuthority.RULES.md) can set or reset the two [MekStation v1 rules](CAMPAIGN-HOUSE-RULES.md#first-two-settings). A battle launched with the wound penalty off kept it after a campaign reset. On the same roll of 6 the resumed battle hit and the next battle missed. Phase 3 recorded both choices in development. Public writers and reader negotiation stayed at 2 until Phase 5.

**Phase 3 review.** The [December 14 audit](../../docs/audits/2026-12-14-phase-3-campaign-encounters.md) on `64b9041f7` plus working changes records 4,889 passing tests in 313 selected suites. Review found and corrected deployment, pilot identity, condition, rejection and replay gaps. All 64 historical shot comparisons matched after restoring the original interactive leg-hit behavior for verified `d5b4184e8` BattleMech sessions. A bare producer 2 cannot identify the calculation to continue (Open work 8). No production path was retired.

**Done when** equal inputs and dice give equal actions, events, state and next turn. Stop and attribute any changed historical replay, digest or committed fixture before proceeding.

## 4 · Play a full campaign battle

**4.1 · Complete in development.** The [operations page](../../src/pages/gameplay/campaigns/%5Bid%5D/operations.tsx) connects the roster, reserve assignments, offers, deployment review, battle controls and history. [One transaction](../../src/lib/campaign/battle/RULES.md) applies the saved outcome, including damage, casualties, experience, career records, eligible awards, salvage, payment and repair tickets. A retry returns the original receipt. The [between-mission follow-up](../changes/recover-between-solo-missions/design.md) adds repair execution, medical care and skill spending to this local workspace.

**4.2 · Complete in development.** The [browser journeys](../../docs/audits/2026-12-14-phase-4-solo-campaign.md#browser-coverage) covered a new journal campaign and an isolated, generated schema-1 browser save converted to a snapshot. Both reopened during play, survived an interrupted settlement and a lost reply, and reached a second settlement with the assigned designs intact. Separate restart checks in both modes covered a casualty and the redeployment of a damaged survivor. Phase 5 rehearses server-stored conversion on isolated copies. Live player saves require a separate operational switch.

**House rules.** The [local owner](CAMPAIGN-HOUSE-RULES.md#phase-4--gm-and-player-experience) can review, save, cancel, reset and reuse named presets. Changing future rules leaves the current battle and its replay unchanged. A stale deployment must be reviewed again.

**Phase 4 review.** The [December 14 audit](../../docs/audits/2026-12-14-phase-4-solo-campaign.md) on `64b9041f7` plus working changes records the independent review, corrections and [measurements](../../docs/audits/2026-12-14-phase-4-solo-campaign.md#performance-and-equivalent-results). Indexed assignment checks replace unrelated force hydration. Verified history reuse avoids repeated command replay when switching between matches. Historical readers and production launch paths remain available.

**Done when** a player can complete the whole loop in the app. Each consequence appears exactly once, the original designs remain intact, and the visible roster, records and next battle agree. Production activation follows the conversion checks below.

## 5 · Convert and switch once

**5.1 · Shared rules and conversion.** The [shared campaign source](../../src/lib/campaign/authority/sharedCampaignRules.ts) verifies the GM at commit. Members review the saved rules before launch. Solo, shared, standalone and simulated battles use the recorded opening. The [Phase 5 audit](../../docs/audits/2026-12-14-phase-5-shared-battles.md) records where designs, visibility, replay, rewind and continued play were checked. A host can retry the original request from the same page or reopen a checkpointed encounter. [Co-op preview limits](../../docs/audits/2026-12-15-phase-5-recovery.md#co-op-preview-limits) include a reload before that checkpoint, participation across browsers and delivery of hosted outcomes.

**House rules.** [Shared review and older saves](CAMPAIGN-HOUSE-RULES.md#phase-5--compatibility-and-cutover) use the authenticated campaign source. Only verified equivalence permits an automatic v1 selection. A difference or unknown prior behavior needs a GM decision. A saved choice applies to future battles.

**5.2 · Coordinated activation.** The [current readers and writers](../../src/types/gameplay/ReplayFidelityVersion.RULES.md) support producer 3. The [offline rehearsal](../../src/services/persistence/cutover/rehearsal/README.md) backs up supplied copies, restores a control, converts a separate stage and repeats the conversion. It checks identities, required links, access, delivery, outcomes and active battles. An unresolved decision can survive a clean copy and still prevent activation.

**Operational boundary.** A live switch needs a complete inventory, stopped writers, fresh verified backups, a successful rehearsal with every required store accounted for and a coordinated change of runtime paths. Retain all originals for rollback. The repository checks do not change player data.

## 6 · Simplify the editor and finish the app

**6.1 · Editor and record sheets.** The [local customizer trial](../../docs/audits/2026-12-16-phase-6-customizer.md#what-players-see) links Build Status reasons to the fields a player can change. Weight and heat breakdowns open on demand. Phones open Quick Sheet first. Paper, Print and PDF share the [diagram selection and recovery rules](../../docs/audits/2026-12-16-phase-6-customizer.md#how-the-dots-are-drawn).

**6.2 · Editing through campaign play.** [Representative checks](../../docs/audits/2026-12-16-phase-6-customizer.md#coverage-and-limits) cover vault import, phone and desktop edits, save, reload, reopen, print and a separate solo campaign loop. The [timing sample](../../docs/audits/2026-12-16-phase-6-customizer.md#feedback-time) measures visible feedback and download completion on the local machine.

**6.3 · Tabletop play.** The [battlefield change](../changes/add-playable-tabletop-battlefield/design.md) puts original miniatures, heading indicators and upright labels on a raised hex map. The same board supports campaign and skirmish orders. Players can change view, extend a move, compare targeting forecasts and review a saved battle. The [desktop review](../../docs/audits/2026-12-16-mekstation-playthrough.md) separates play observations, independent code review and remaining work.

**6.4 · Guided battle and saved designs.** [Guided Battle](../changes/add-guided-battle-demo/design.md) lets players review a scripted fight one action at a time. The [designer changes](../changes/complete-designer-journey/design.md) record the source of edited units, compare saved versions, check combat and Solo eligibility separately and read downloads back before offering them. See the [local trial and limits](../../docs/audits/2026-12-20-guided-battle-designer.md).

**Scope.** Build Status explanations and correction links cover BattleMechs, vehicles, aerospace, Battle Armor, infantry and ProtoMechs. Capital ships stay read-only. The campaign checks used isolated solo saves. Co-op remains a preview.

**Verification and follow-up**

- Six printing suites now run on [unit shard three](../../config/jest/shard-planner.js) in the four-shard layout, where CI installs the artwork. Check actual executed counts in addition to job status. The [nightly estimates](../../config/playwright/ci-durations.json) now include the offline and accessibility suites. Hosted browser checks use Chromium. Firefox and WebKit print comparisons are local evidence.
- The [rounded arm patterns](../../docs/audits/2026-12-16-phase-6-customizer.md#rounding-the-shoulder-and-wrist) keep the 29-, 34- and 61-mark examples. At 60, the five columns now carry 12 marks each. The recorded sweep covers both arms on both paper sizes.
- Run the selected suites on the proposed tree and repeat them on the merge commit. Continue work on the [ranked player issues](../../docs/audits/2026-12-16-mekstation-playthrough.md#what-i-would-change-next), especially the gap between settlement and the next deployment.

**Done when** each supported family shows the same facts and results throughout, with explicit errors for unsupported cases. Verify the campaign loop again after the UI changes.

### Configurable weapon mounts for battle miniatures

**State on 19 December 2026.** The [Miniature Workshop](../changes/add-miniature-workshop/proposal.md), [equipped previews](../changes/preview-equipped-miniatures/proposal.md), [battle miniatures](../changes/render-battle-miniatures/proposal.md) and [prepared weapon mounts](../changes/roll-out-prepared-weapon-mounts/proposal.md) go into one pull request. The gallery has 610 artist models over 173 bodies. The mount pack has 42 prepared mounts: Panther 19, Wasp 21 and Catapult 2. Mounts stay opt-in through the **Show Fitted Weapon Mounts** switch or **Use in Battle** on one design. The [19 December audit](../../docs/audits/2026-12-19-miniatures-ship.md) gives the state per body and design, and the [connection plan](miniature-weapon-mounts.md) records how mounts attach.

**Model files leave git.** Git keeps the two manifests. `npm run miniatures:fetch` downloads the model files from the `pack-1` release of a separate repository, pinned in [`config/miniature-packs.json`](../../config/miniature-packs.json). Without the files the app still runs and battles use the built-in drawn models. Downloading the files from inside an installed app is a follow-up.

**Next.** Catapult designs beyond its two pilots, the other bodies whose shared designs still show another design's weapons, the WSP-3S TAG, builder support for welded sculpts and two-part prints, browser checks of every mount in Tabletop and Orbit, and in-app download. The [rollout tasks](../changes/roll-out-prepared-weapon-mounts/tasks.md) track them.

## Shelved work

The [previous program](2026-09-12-roadmap-completion/README.md), [ledger](2026-09-12-roadmap-completion/roadmap.json), [progress](2026-09-12-roadmap-completion/PROGRESS.md), [delivery notes](2026-09-12-roadmap-completion/DELIVERY.md), [worker policy](2026-09-12-roadmap-completion/WORKERS.md), [inventory](../../docs/audits/2026-09-12-customizer-spec-reconciliation/inventory-overview.md) and [historical index](2026-09-12-roadmap-completion/evidence/2026-06-30-roadmap-index.md) remain available for evidence. Reconcile relevant unfinished checks from #3602, #3609, #3615 and the #3611 candidate before relying on them. The old queue and CI optimization work remain paused.
