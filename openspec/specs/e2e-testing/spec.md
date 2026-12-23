# Capability: e2e-testing

End-to-end Playwright validation coverage for the MekStation platform — covers subsystem validation, smoke specs, regression assertions, and the test-data seeding infrastructure that supports them.

## Purpose

End-to-end Playwright validation coverage for the MekStation platform — covers subsystem validation, smoke specs, regression assertions, and the test-data seeding infrastructure that supports them. Every shipped subsystem MUST have a corresponding spec; coverage gaps fail the CI gate.
## Current customizer gate verification

These requirements describe the **desired** customizer PR gate: twelve cases in three files, `scripts/playwright/run-playwright.mjs`, `--project=chromium --retries=0 --trace=retain-on-failure`, job-local `npm run validate:assets:strict`, production build with `NEXT_PUBLIC_E2E_MODE=true` and `NEXT_PUBLIC_E2E_TEST=true`, standalone `MEKSTATION_E2E_SERVER_COMMAND='node .next/standalone/server.js'` on `HOSTNAME='127.0.0.1'`, and `lint-and-test` aggregator membership. They do not record that the gate is wired on `main`, that this candidate activated it, or that a final browser pack is in `main`.

CI modules from PR #1647 are in this candidate (`scripts/qc/openspec-ci-contracts.mjs` pins job `customizer-regressions`). Workflow job wiring and test prefixes are not merged: `.github/workflows/pr-checks.yml` has no `customizer-regressions` job, and the `lint-and-test` aggregator `needs` set omits it. This candidate's `e2e/customizer-record-sheet-rendering.spec.ts` has two cases; the six-case strengthened rendering pack is not in root or this tree.

Local twelve-case proof is retained in `.sisyphus/roadmap-completion-20260912/worktrees/browser` at commit `77d9a9480a3a47b1849f166db01278f93f3d8094` (3 catalog + 6 record-sheet + 3 edit-recovery). Publication of that commit is **blocked pending explicit user approval**. This document does not publish, move, or evolve that browser code. Dated parent `evidence/browser-local-verification.json` and `evidence/browser-commit.json` are planning inputs, not candidate closure. This spec does not claim new record-sheet assets were acquired or that remote CI passed.
## Requirements
### Requirement: Subsystem Validation Coverage

The system SHALL ensure that every shipped MekHQ-equivalent campaign subsystem has end-to-end test coverage validating its primary user-observable behavior — not merely that its page mounts without console errors — or an explicit, machine-visible deferral. Coverage accounting SHALL live in a checked-in subsystem coverage ledger (`docs/qc/mekstation-subsystem-coverage.json`) with one row per fine-grained subsystem across the full 19-subsystem set shipped in Wave 4 + Wave 6.1 (hiring, XP/leveling, medical, salvage, repair, refit, loans, contract market, contract negotiation, faction reputation, random events, morale, force hierarchy, turnover, aging, awards, rank+pay, unit market, maintenance). Each row SHALL declare the subsystem id, its facet tag from the closed six-tag gameplay-subsystem vocabulary, its covering spec paths, and its coverage status — `asserting` (the spec drives the primary action or seeded output and asserts observable state change), `render-only` (the spec proves the surface mounts and renders its primary output testids), or `deferred` (no spec yet, with a mandatory follow-up reference naming the deferral's provenance). A ledger validator SHALL run in the pull-request unit-test lane and SHALL fail on: a missing or unknown subsystem row against the 19-id set, an invalid facet tag or status, a covering-spec path that does not exist, a non-deferred row whose named spec lacks the row's `@subsystem:` tag, or a `deferred` row without a follow-up reference. Demoting a row's status SHALL require the change to name the regression it grandfathers.

The write-capable subsystems' assertion bar is unchanged: a validation spec for a write-capable subsystem SHALL drive the primary action via testid-targeted interaction and assert at minimum (a) the action's UI feedback, (b) the action's store-state mutation read through the development-mode exposed store surface (`window.__ZUSTAND_STORES__` via the shared `e2e/helpers/store.ts` readers), and (c) any cross-subsystem propagation (for example hiring debits the ledger). The hiring, loans, contract market, and XP/ability-purchase subsystems SHALL each have an `asserting`-status validation spec meeting this bar. A validation spec SHALL NOT use a conditional `test.skip`-on-missing-data guard in place of seeding: any spec that depends on fixture data MUST seed that data (through the shared seeding helpers or another front-door mechanism) so its assertions execute unconditionally in a clean CI database, rather than vacuously passing when the data is absent. Read-only subsystems' specs SHALL seed the relevant state and assert the surface renders the seeded values, testids, and counts. Each covered subsystem's UI surface SHALL expose `data-testid` attributes on its primary action element, primary output element, and a root element identifying the surface, following the `{subsystem-noun}-{role}` naming convention, and validation specs SHALL select against these testids rather than text content. The historical markdown audit matrix (`playtest/phase-6/SUBSYSTEM_UI_AUDIT.md`) is a dated snapshot, not the living coverage source: it SHALL carry a header note naming the ledger as canonical, and coverage claims SHALL be answered from the ledger.

**Priority**: High

#### Scenario: The ledger accounts for every shipped subsystem

- **WHEN** the subsystem coverage ledger validator runs
- **THEN** it SHALL confirm exactly one row per subsystem across the full 19-id set, each with a valid facet tag, status, and — where non-deferred — existing, tagged covering specs
- **AND** a missing row, dangling spec path, untagged covering spec, invalid status, or reference-less deferral SHALL fail the validator naming the row

#### Scenario: The ledger validator runs in the blocking PR lane

- **GIVEN** a pull request that breaks a ledger invariant
- **WHEN** the pull-request unit-test lane runs
- **THEN** the ledger validator's jest wrapper SHALL fail the lane
- **AND** coverage-accounting drift SHALL therefore be caught per-PR, not discovered stale months later

#### Scenario: Write-capable subsystems exercise the primary action

- **GIVEN** a write-capable subsystem with an `asserting`-status row (hiring, loans, contract market, XP/ability purchase)
- **WHEN** its validation spec runs
- **THEN** the spec SHALL drive the primary action via testid-targeted interaction
- **AND** assert the action's UI feedback, its store-state mutation read through the exposed store surface, and its cross-subsystem propagation (for example: a hire adds exactly one roster entry and debits the ledger by the hire cost; a loan renders its row, credits the balance by exactly the principal, and posts a loan-disbursement transaction; an ability purchase renders the owned ability and decrements the pilot's XP by exactly the ability's cost)

#### Scenario: Deferral is visible, never fictional

- **GIVEN** a shipped subsystem with no covering spec
- **WHEN** its ledger row is inspected
- **THEN** the row SHALL carry `deferred` status with a follow-up reference naming the deferral's provenance
- **AND** the ledger SHALL NOT claim a spec count or CI gate that does not exist

#### Scenario: Conditional skip-on-missing-data is forbidden in place of seeding

- **GIVEN** a validation spec whose assertions require fixture data
- **WHEN** the spec runs in a clean CI database with no pre-existing data
- **THEN** the spec SHALL seed the required fixture before navigating, so the data-dependent assertions always execute
- **AND** the spec SHALL NOT contain a `test.skip(<dataCount> === 0, ...)` guard that lets it pass without exercising the behavior it names

#### Scenario: Status demotion names what it grandfathers

- **GIVEN** a change that demotes a ledger row from `asserting` to `render-only` or `deferred`
- **WHEN** the change is reviewed
- **THEN** it SHALL name the regression or removal the demotion grandfathers
- **AND** a silent demotion SHALL be treated as a coverage regression

### Requirement: Seeded Navigation Assertion Fixtures

The e2e suite SHALL provide reusable seeding helpers that guarantee the precondition data each navigation/read-only spec depends on, so navigation assertions run unconditionally rather than being gated behind data presence.

#### Scenario: Pilot fixture seeds the Career History navigation spec

- **GIVEN** the `e2e/replay-player.spec.ts` Career History navigation spec
- **WHEN** the spec begins
- **THEN** a seeding helper in `e2e/helpers/campaignSeeders.ts` or a sibling pilot/replay seeder SHALL have created at least one pilot so the pilot list is non-empty
- **AND** the spec SHALL click the first pilot, open the Career History tab, and assert the tab and its seeded values render with no `test.skip` short-circuit
- **AND** removing the seeder SHALL cause the spec to fail rather than pass.

#### Scenario: Seeded read-only specs assert values, not mere presence

- **GIVEN** a read-only navigation spec backed by a seeding helper
- **WHEN** the spec asserts the rendered surface
- **THEN** it SHALL assert against the specific seeded values and counts, not only that an element exists
- **AND** a seeder that produces empty or placeholder data SHALL NOT satisfy the assertion.

### Requirement: Networked Multiplayer Journey Coverage Honesty

The e2e suite SHALL represent the networked-multiplayer player-journey coverage status honestly: a multi-peer journey test SHALL either assert real behavior or be marked as an explicit, enumerated deferral tied to a named follow-up, never a silent empty `test.skip` body that resembles coverage while asserting nothing.

#### Scenario: Multi-peer journey specs are wired or explicitly deferred

- **GIVEN** the multi-peer flow specs in `e2e/p2p-sync.spec.ts`
- **WHEN** the suite reports coverage for the networked-multiplayer journey
- **THEN** each multi-peer spec SHALL either drive a real two-peer connect/sync assertion through the e2e harness
- **OR** be converted to an explicit `test.fixme` annotated with the owning follow-up, so the deferral is visible and counted
- **AND** an empty `test.skip` body that performs no assertion SHALL NOT remain in the suite.

### Requirement: PR-Gated Coverage Floor

The CI configuration SHALL enforce a minimum code-coverage floor for the combat and simulation source trees on every pull request, so coverage can rise but cannot silently erode.

#### Scenario: Coverage below the pinned floor fails a PR

- **GIVEN** a pull request that lowers measured coverage of `src/utils/gameplay/**` or `src/simulation/**` below the pinned floor
- **WHEN** the PR CI checks run
- **THEN** a blocking coverage job SHALL fail the PR
- **AND** the floor SHALL be initialized at or below the coverage measured at change time so it does not red-gate on merge, and SHALL be raisable over time but not silently lowerable.

#### Scenario: Coverage gate runs in the blocking PR lane

- **GIVEN** the coverage gate
- **WHEN** the `lint-and-test` aggregator evaluates its dependencies
- **THEN** the coverage job SHALL be a member of the aggregator's required `needs` set
- **AND** a coverage regression SHALL therefore fail the branch-protection required check, not only a non-gating nightly run.

### Requirement: Journey-Level Automated QC
The E2E testing system SHALL include journey-level automated QC commands for character build, Mek build, 1v1 combat, 4v4 combat, contract campaign scenario, short campaign, and long campaign validation. These commands MUST complement existing page and subsystem tests.

#### Scenario: All journeys can run from one command
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=all --tier=standard`
- **THEN** the test system executes the standard-tier journey set and writes a result for each required journey

### Requirement: Headless, Browser, and Hybrid Modes
The E2E testing system SHALL support headless, browser, and hybrid journey execution modes. Browser and hybrid modes MUST capture page errors, critical console errors, screenshots or traces when configured, and visible completion evidence for UI-driven steps.

#### Scenario: Browser mode captures page errors
- **WHEN** a browser-mode journey encounters an uncaught page error
- **THEN** the journey result records the error and produces a bug candidate linked to the browser artifact

### Requirement: Journey Repeatability Controls
Journey-level tests SHALL expose repeatability controls for seed, run count, generated input preservation, and output directory. The test system MUST record these controls in the run plan and result.

#### Scenario: Run count executes repeated validation
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=combat-1v1 --runs=3 --seed=42`
- **THEN** the result contains three combat journey attempts tied to the same resolved configuration

### Requirement: Standard and Extended Validation Tiers
The E2E testing system SHALL distinguish standard validation from extended validation. Standard-tier journeys MUST be suitable for routine local validation, while extended-tier journeys MAY run longer campaign lengths or broader generated input matrices.

#### Scenario: Long campaign can run extended contracts
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=campaign-long --tier=extended --contracts=10`
- **THEN** the test system executes a long campaign plan with ten generated contracts or records an explicit gap for any unsupported step

### Requirement: Journey Evidence Gate
Journey-level tests SHALL fail when required evidence is missing, when a terminal state is absent, when generated steps are not executed, or when bug severity exceeds the configured gate.

#### Scenario: Missing terminal state fails journey
- **WHEN** a combat journey produces generated inputs but no combat terminal state
- **THEN** the journey result is failed and the bug extractor records a missing-terminal-state bug candidate

### Requirement: UI and Domain Agreement Checks
Journey-level tests SHALL verify agreement between UI-visible state and domain results when a journey uses browser or hybrid mode. Combat journeys MUST compare preview or runner output with the resolved engine outcome when both surfaces are available.

#### Scenario: Hybrid combat result agrees with engine
- **WHEN** a hybrid combat journey previews and resolves an attack
- **THEN** the test records whether the previewed legality, range, targetability, and terminal resolution agree with the engine output

### Requirement: Two-Browser Co-op Campaign Continuity Journey

The system SHALL provide a Playwright end-to-end spec that proves live co-op campaign play across **two real browser contexts** (a host context and a guest context), modeled on the existing two-context pattern in `e2e/multiplayer-live-vault-auth.spec.ts`. The spec SHALL be runnable via a dedicated `verify:qc:coop-campaign-journey` npm script, SHALL run green locally against the `server.js` WebSocket transport booted by the Playwright `webServer` config, and SHALL cover the co-op campaign flow from host creation through post-battle propagation and reload. Any step that remains blocked by a transport limitation the wave could not close SHALL be asserted at the maximum honestly provable point and its residual filed as an explicit follow-up, never faked by reaching into both pages' JS heaps to bridge them.

#### Scenario: Host creates and guest joins a co-op campaign by room code

- **GIVEN** a host browser context and a guest browser context with distinct vault identities
- **WHEN** the host creates a co-op campaign from the UI and the guest joins with the host's room code
- **THEN** the host SHALL land on the campaign dashboard with the `Co-op session: Host` badge
- **AND** the guest SHALL land on the campaign dashboard with the `Co-op session: Guest` badge
- **AND** the guest dashboard SHALL display the host's campaign state (funds and roster) rather than an empty campaign

#### Scenario: Both sides converge on shared campaign state

- **GIVEN** a host and a guest joined to the same co-op campaign
- **WHEN** the host commits a campaign mutation that the flow exercises
- **THEN** the guest mirror SHALL reflect the mutation over the transport
- **AND** the guest's displayed state SHALL match the host's for the mutated value

#### Scenario: Mission launch, participation, and outcome propagate to both sides

- **GIVEN** a co-op campaign with a launchable mission
- **WHEN** the host selects or creates the encounter, both players choose participation, and the encounter resolves
- **THEN** the launch gate SHALL enable only after both participation choices converge
- **AND** the resolved outcome SHALL reconcile into the host's campaign
- **AND** the reconciled post-battle campaign events SHALL propagate to the guest mirror

#### Scenario: Reload preserves the public/private authority split

- **GIVEN** a guest with synced co-op campaign state
- **WHEN** the guest reloads
- **THEN** the guest SHALL re-hydrate its mirror from the host over the transport
- **AND** GM-private host controls and data SHALL remain hidden from the guest after reload
- **AND** the guest's public campaign state SHALL remain consistent with the host's

### Requirement: Co-op Campaign Journey UI Audit Coverage

The system SHALL run a UI audit pass over the exact co-op campaign flow set exercised by the two-browser journey, following the repo's existing UX-audit / command-evidence harness pattern (`qc:ux-audit`, `qc:command-evidence`). The audit SHALL capture per-flow evidence and assert, for each audited co-op surface: screen fit (no overflow/clipping at the target viewport), clickability (interactive controls are reachable and enabled when their action is available), private/public visibility (guest surfaces omit GM-private controls and data), and action completion (each primary co-op action reaches a resolved terminal state, not a silent no-op).

#### Scenario: Co-op flow set produces an evidence bundle

- **WHEN** the co-op campaign UI audit runs
- **THEN** it SHALL produce a per-run evidence bundle for the audited co-op surfaces (create, join, dashboard host, dashboard guest, mission launch)
- **AND** the audit SHALL fail if any audited surface has a screen-fit, clickability, visibility, or action-completion violation

#### Scenario: Guest surfaces pass the private/public visibility check

- **WHEN** the audit inspects the guest-mode co-op surfaces
- **THEN** GM-private controls and data SHALL be absent from the captured guest evidence
- **AND** the guest public campaign projection SHALL be present

### Requirement: Deep-Play Harness Rate-Limit Isolation

The API rate limiter SHALL be bypassed when — and only when — the process is running under the Playwright e2e harness, identified by the environment pair `NEXT_PUBLIC_E2E_MODE === 'true'` AND a set `PLAYWRIGHT_E2E_RUN_ID` (the pair the Playwright `webServer` config sets and nothing else sets). This isolation SHALL apply uniformly to every rate-limited route (token mint, match create, vault unlock) so back-to-back deep-play runs sharing one dev-server process and one client IP do not flap on HTTP 429. The bypass SHALL NOT engage in production, in a manually-started dev server, or in jest unit suites that assert real 429 behavior; if the jest environment can set the harness env pair, the bypass predicate SHALL additionally require the absence of a jest worker so those suites still exercise the limiter.

#### Scenario: Back-to-back harness runs do not flap on 429

- **GIVEN** the Playwright webServer running with `NEXT_PUBLIC_E2E_MODE='true'` and `PLAYWRIGHT_E2E_RUN_ID` set
- **WHEN** the deep-play journeys mint auth tokens, create matches, and unlock the vault more times than the standing 5-per-60s cap within one window across two consecutive runs
- **THEN** the rate limiter SHALL not reject any of those requests with HTTP 429
- **AND** the `"Lobby token mint failed with HTTP 429"` journey error SHALL NOT occur

#### Scenario: Production and manual dev servers keep the limiter

- **GIVEN** a process without both harness environment variables set (production, or a manually-started dev server)
- **WHEN** a rate-limited route receives more requests than the configured cap within the window
- **THEN** the limiter SHALL reject the excess with HTTP 429 and a `Retry-After` header exactly as before

#### Scenario: 429-asserting jest suites still exercise the limiter

- **GIVEN** a jest suite that asserts the limiter returns HTTP 429 when the cap is exceeded
- **WHEN** the suite runs
- **THEN** the bypass SHALL NOT disable the limiter for that suite
- **AND** the 429 assertions SHALL execute against the real limiter rather than passing vacuously

### Requirement: Deep-Play Playwright Project Scoping

The UX deep-play and UX-walkthrough audit specs SHALL be scheduled under exactly one desktop project (chromium) regardless of how Playwright is invoked, so a bare `npx playwright test` does not fan them out across additional projects and force multiple copies to contend for the single shared webServer, the single durable SQLite pair, and the single IP-keyed rate bucket. Under the tag-then-scope project topology this SHALL hold by construction: no viewport-duplicate project exists to re-schedule them, the tag-scoped mobile-touch project's selection SHALL NOT match them (they SHALL NOT carry the mobile-touch tag), and any future project addition SHALL preserve their single-desktop-project scheduling. In-spec browser-name skips SHALL NOT be the scoping mechanism, because every configured project uses the same Chrome engine and cannot be distinguished by browser name.

#### Scenario: Deep-play spec runs only under the desktop project

- **WHEN** an operator runs `npx playwright test --list e2e/ux-deep-play-audit.spec.ts`
- **THEN** the listed tests SHALL be scheduled only under the chromium project
- **AND** no other registered project SHALL schedule the deep-play or UX-walkthrough specs

#### Scenario: Scripted entry points are unaffected

- **GIVEN** the scripted runners and CI already pass `--project=chromium`
- **WHEN** the walkthrough runner or a `verify:`/`qc:` script executes the deep-play or walkthrough specs
- **THEN** those runs SHALL continue to execute under chromium exactly as before, with no change to their scheduled test set

### Requirement: Shared Layout Assertion Helpers

The e2e suite SHALL provide a shared layout assertion module at `e2e/helpers/layout.ts` as the single source for structural layout checks: a horizontal-overflow assertion (document scroll width within one pixel of the window inner width, with offending elements named in the failure), a clickability assertion (visible, enabled, in viewport, bounding box at least 32×32 pixels), a non-blank-render assertion that accepts the target locator as an argument and asserts pixel-level color and contrast diversity on that locator's screenshot, and an element-overlap assertion that asserts pairwise axis-aligned bounding-box disjointness among a declared set of sibling check targets — excluding ancestor-descendant pairs structurally, applying a small pixel tolerance, and honoring an explicit, reviewable allowlist for overlap-by-design pairs; an overlap failure SHALL name both elements and their boxes. A declared check target that resolves to no visible element SHALL fail the overlap and clickability assertions naming the missing target — the helpers SHALL NOT silently filter invisible targets, and excluding a target at a given viewport SHALL be expressed as the consuming inventory's viewport-applicability data, never as a helper-side visibility filter. The module SHALL also export the canonical sweep viewport list, whose tablet, laptop, and desktop widths are imported from the canonical breakpoint constants in `src/constants/layout.ts` (never copied as literals) and whose 375-pixel mobile width is a documented device-width literal that intentionally has no breakpoint counterpart. Specs SHALL NOT define local copies of these assertions: existing spec-local implementations SHALL be replaced by imports from the shared module. Helper correctness SHALL be proven by a self-test spec exercising synthetic DOM fixtures for true positives, containment, tolerance-adjacent, and allowlisted cases — the overlap assertion's false-positive discipline is part of the contract, and widening a tolerance or allowlist inside the helper to quiet a failure SHALL NOT occur; overlap-by-design exemptions live in the consuming inventory's allowlist data where review can see them.

#### Scenario: One definition per assertion

- **WHEN** the repository is searched for the layout assertion implementations
- **THEN** each assertion SHALL be defined exactly once, in the shared layout module
- **AND** the specs that previously carried local copies SHALL import the shared implementations and keep passing with unchanged assertion behavior

#### Scenario: The non-blank-render assertion targets a caller-supplied locator

- **WHEN** a spec asserts non-blank rendering of a canvas-bearing surface
- **THEN** it SHALL pass the target locator to the shared assertion
- **AND** the assertion SHALL NOT hardcode any screen-specific test id

#### Scenario: Overlap true positives are caught and named

- **GIVEN** the helper self-test's synthetic fixture with two overlapping positioned siblings
- **WHEN** the overlap assertion runs against them
- **THEN** it SHALL fail naming both elements and their bounding boxes

#### Scenario: Containment and allowlisted pairs are not overlap

- **GIVEN** an ancestor-descendant pair, a pair abutting within the pixel tolerance, or a pair present in the declared allowlist
- **WHEN** the overlap assertion runs
- **THEN** none of them SHALL be reported as a violation

#### Scenario: A declared target that resolves to nothing fails loud

- **GIVEN** a check target passed to the overlap or clickability assertion that resolves to no visible element
- **WHEN** the assertion runs
- **THEN** it SHALL fail naming the missing target
- **AND** it SHALL NOT silently drop the target from the checked set

#### Scenario: Sweep viewport widths bind to the canonical breakpoints

- **WHEN** the sweep viewport list is inspected
- **THEN** its tablet, laptop, and desktop widths SHALL be imported from the canonical breakpoint constants
- **AND** the mobile width SHALL be the documented 375-pixel device literal, matching the established flow-audit viewport-preset precedent

### Requirement: Viewport Layout Sweep

The e2e suite SHALL include a viewport layout sweep — a single spec scheduled under the desktop chromium project — that asserts the shared layout invariants (no horizontal overflow; the viewport-applicable declared check targets non-overlapping; a viewport-applicable primary affordance clickable; non-blank render where a canvas surface is declared) for every swept screen at each of the four canonical sweep viewports, by navigating to the screen and looping the viewport size within the test. Check targets SHALL carry per-viewport applicability: the inventory MAY declare distinct targets per sweep viewport or restrict a target to a subset of the sweep viewports, every swept screen SHALL declare at least one applicable primary affordance for each of the four sweep viewports (the elements MAY differ across viewports — a mobile navigation trigger MAY stand in below the breakpoint where the desktop navigation is hidden by design), and at each viewport the sweep SHALL assert exactly the targets applicable there: an applicable target that resolves to no visible element SHALL fail the screen's test naming the target and the viewport, and the sweep SHALL NOT filter targets by runtime visibility. Responsive collapse the application performs by design SHALL be expressed as inventory applicability data, never as a quarantine entry — quarantine SHALL be reserved for violations. State-conditional affordance alternatives (an empty state versus populated content) SHALL NOT be default check targets: the default check-target set is the route's unconditional affordance set, and a state-conditional target SHALL be declared explicitly naming the state the swept screen is deterministically in. Sweep coverage SHALL be driven by a checked-in screen inventory derived from the app-shell route manifest — never a forked route list — that classifies every manifest route as swept-standalone, swept-static-catalog, pack-seeded, or excluded-with-documented-reason; a guard check SHALL fail when any manifest route lacks a classification, any exclusion lacks a reason, or any swept screen lacks an applicable primary affordance at any sweep viewport, so the inventory cannot silently omit routes or coverage as the app grows. Pack-seeded screens SHALL obtain their state exclusively through the scenario-pack front-door loaders once those exist, and SHALL NOT be swept before then: the sweep SHALL NOT contain a runtime skip-on-missing-dependency guard (per this capability's conditional-skip prohibition) — an un-landed dependency keeps those entries visibly classified as pack-seeded and un-swept in the inventory instead. The dynamic route segments a pack-seeded navigation needs SHALL be sourced from front-door observables only — the loader's post-navigation URL or in-page navigation from an already-mounted pack-seeded screen — never from pack payload internals or uncontracted loader-implementation surfaces; a route whose required state or identifiers no pack contract promises SHALL be classified excluded-with-documented-reason rather than reached through a substitute mechanism. A screen whose route mount requires state SHALL NOT be reached by store injection or hand-seeded rows. Pre-existing violations discovered when sweep coverage is first authored MAY be quarantined per screen, viewport, and check, each with a documented reason and follow-up reference; a quarantine entry without both SHALL fail the guard check, and quarantining a newly-introduced regression after the sweep is landed SHALL require naming the regression it grandfathers. The sweep SHALL assert DOM-geometry invariants only: screenshot or pixel-diff comparison per screen-and-width SHALL NOT be used. The sweep SHALL be runnable locally through a dedicated verify script at a single worker under the chromium project, and SHALL NOT be wired into pull-request gating; promoting it into a PR gate SHALL require a delta to this requirement.

#### Scenario: Every route is classified or the guard fails

- **GIVEN** a route present in the app-shell route manifest but absent from the screen inventory's classifications
- **WHEN** the inventory guard check runs
- **THEN** it SHALL fail naming the unclassified route

#### Scenario: A layout regression fails the sweep naming its coordinates

- **GIVEN** a swept screen that horizontally overflows at the 375-pixel viewport
- **WHEN** the sweep runs
- **THEN** the screen's test SHALL fail identifying the screen, the viewport, and the offending elements

#### Scenario: Responsive collapse is applicability data, not quarantine

- **GIVEN** a screen whose desktop navigation is hidden by design below a breakpoint, with a mobile menu trigger standing in
- **WHEN** the sweep asserts clickability at the mobile viewport
- **THEN** it SHALL assert the mobile-applicable affordance declared in the inventory
- **AND** the hidden desktop affordance SHALL be declared inapplicable at that viewport in the inventory, with no quarantine entry recorded for the by-design collapse

#### Scenario: An applicable target hidden at its viewport fails the sweep

- **GIVEN** a check target declared applicable at a sweep viewport
- **WHEN** the sweep runs and the target resolves to no visible element at that viewport
- **THEN** the screen's test SHALL fail naming the target and the viewport
- **AND** the sweep SHALL NOT silently skip the target

#### Scenario: Dynamic segments come from front-door observables

- **GIVEN** a pack-seeded route pattern requiring an identifier in its path
- **WHEN** the sweep navigates to it
- **THEN** the identifier SHALL come from the loader's post-navigation URL or from clicking an affordance on an already-mounted pack-seeded screen
- **AND** identifiers SHALL NOT be constructed from pack payload contents or loader implementation internals

#### Scenario: The sweep is scheduled under chromium only

- **WHEN** an operator lists the scheduled tests for the sweep spec
- **THEN** its tests SHALL be scheduled only under the desktop chromium project
- **AND** the sweep SHALL NOT carry any project-selecting tag

#### Scenario: Pack-gated screens wait for the front-door loaders

- **GIVEN** the scenario-pack loaders or pilot packs are absent from the tree
- **WHEN** the sweep spec's coverage is inspected
- **THEN** the pack-seeded screens SHALL NOT be swept and SHALL NOT be reached through store injection, hand-seeded rows, or a substitute loader
- **AND** their inventory entries SHALL remain visibly classified as pack-seeded rather than silently skipped at runtime

#### Scenario: Quarantine is documented or rejected

- **GIVEN** a quarantine entry lacking a reason or a follow-up reference
- **WHEN** the inventory guard check runs
- **THEN** it SHALL fail naming the incomplete entry

#### Scenario: No pixel-diff transport

- **WHEN** the sweep's assertions are reviewed
- **THEN** no assertion SHALL compare screenshots or pixel baselines per screen and width
- **AND** the non-blank-render check SHALL remain a color/contrast-diversity invariant on a declared canvas locator, not an image comparison

### Requirement: Playwright Project Topology — Tag-Then-Scope

The Playwright configuration SHALL NOT schedule the same spec set across multiple viewport-cloned projects. The default project set SHALL consist of the desktop chromium project, a thin tag-scoped mobile-touch project, and the environment-gated flow-audit project; viewport coverage SHALL be expressed as a parameter dimension inside specs (viewport-loop fixtures, per-describe context overrides, per-context options), never by re-running the suite under additional viewport projects. The mobile-touch project SHALL select exclusively by an explicit title tag (`@mobile-touch`) and SHALL provide touch emulation defaults (375×667 viewport, touch enabled, mobile mode) for specs that opt in; specs that self-configure touch or viewport through their own context overrides remain valid without the tag. Specs bound to chromium-only scheduling contracts — the seam trust anchor journeys, the deep-play and UX-walkthrough audit specs, the viewport layout sweep, and scenario-pack specs — SHALL NOT carry the mobile-touch tag or any other project-selecting tag. Any change to the project topology SHALL prove, before merge: that the effective test selection of every CI workflow and scripted runner is unchanged — every project reference in workflows, package scripts, and QC runners resolves to a registered project whose scheduled set for that invocation is unchanged — and SHALL record before-and-after scheduled-test counts for the default run and each registered project. Removing the viewport-duplicate projects SHALL NOT remove tag vocabulary: title tags (such as `@smoke`) remain valid grep targets for scoped invocations under the chromium project.

#### Scenario: A bare run schedules each spec at most once outside explicit opt-ins

- **WHEN** an operator runs the suite with no project filter
- **THEN** every scheduled test SHALL belong to the chromium project, the mobile-touch tag opt-in set, or the environment-gated flow-audit project when its gate variable is set
- **AND** no project SHALL re-run the full suite at an alternate viewport

#### Scenario: Topology changes carry selection-unchanged proofs

- **WHEN** a change edits the Playwright project set
- **THEN** it SHALL record before-and-after scheduled-count listings for the default run and each project
- **AND** it SHALL record a consumer audit proving every project reference in CI workflows, package scripts, and QC runner scripts still resolves with an unchanged effective selection

#### Scenario: Touch coverage is opt-in, not suite-wide

- **GIVEN** a spec block that requires project-level touch emulation
- **WHEN** it opts in via the mobile-touch tag
- **THEN** the mobile-touch project SHALL schedule exactly the tagged tests and nothing else
- **AND** chromium-contract specs SHALL NOT carry the tag

#### Scenario: Smoke selection survives the smoke project's removal

- **WHEN** an operator needs the smoke subset
- **THEN** invoking the chromium project with a smoke-tag grep SHALL reproduce the selection
- **AND** no CI workflow or script SHALL be broken by the smoke project's absence, since none referenced it by name

### Requirement: Subsystem Tag Taxonomy

E2E specs that exercise a gameplay subsystem SHALL be selectable by subsystem through Playwright's native tag mechanism: `test.describe(title, { tag: [...] })` with namespaced tag literals of the form `@subsystem:<tag>`, where `<tag>` is drawn from the closed six-tag gameplay-subsystem vocabulary shared with the flow-audit registry (`navigation`, `combat`, `economy`, `maintenance`, `personnel`, `experience`). The namespace prefix is mandatory so subsystem selection never collides with the legacy categorization title tags (`@smoke`, `@campaign`, `@combat`, …) documented in the Playwright configuration. Documentation-comment "tags" — tag-like strings appearing only in a spec's JSDoc or comments — are not a selection mechanism (Playwright's grep matches titles and native tags only) and SHALL NOT be introduced as one: a spec claiming a subsystem SHALL carry the native tag. Subsystem tags are invocation-scoped selection only: no Playwright project SHALL select by a `@subsystem:` tag, so carrying one never changes a spec's project scheduling. The seam trust anchor journeys SHALL NOT carry subsystem tags (they have their own pull-request gate and a chromium-only scheduling contract that bans double-scheduling tags). Scenario-pack parity specs, once the pack registry exists, SHALL carry exactly the subsystem tags their manifest entry declares, with a guard test asserting the equality.

#### Scenario: A subsystem slice is selectable by grep

- **WHEN** an operator runs `npx playwright test --grep "@subsystem:economy" --project=chromium`
- **THEN** exactly the specs whose native tags include `@subsystem:economy` SHALL be scheduled
- **AND** legacy title tags such as `@combat` SHALL NOT match a `@subsystem:` selection

#### Scenario: A docblock tag is not coverage

- **GIVEN** a spec whose JSDoc comment claims a tag that appears in no test title and no native tag option
- **WHEN** the suite is filtered by that tag
- **THEN** the spec SHALL NOT be selected
- **AND** the subsystem coverage ledger SHALL NOT count that spec as tagged for lane purposes

#### Scenario: No project selects by subsystem tag

- **WHEN** the Playwright project configuration is inspected
- **THEN** no project's grep SHALL match any `@subsystem:` literal
- **AND** a tagged spec's scheduled project set SHALL be identical to the same spec untagged

#### Scenario: Pack parity spec tags mirror the manifest

- **GIVEN** the scenario-pack registry exists with parity specs
- **WHEN** the tag guard runs
- **THEN** each parity spec's `@subsystem:` tags SHALL equal its manifest entry's declared subsystems
- **AND** a mismatch SHALL fail the guard naming the pack

### Requirement: Nightly Subsystem Audit Lanes

The nightly validation workflow SHALL include per-subsystem sliced audit lanes: a matrixed job producing one named check run per tenant subsystem tag, each leg executing the tagged slice via a subsystem-tag grep under the desktop chromium project, with fail-fast disabled so one red lane never cancels the others. The lane list SHALL equal exactly the set of subsystem tags that have at least one tagged covering spec (an empty grep is a hard Playwright error, so a lane for an untenanted tag is forbidden until a tenant exists), and a validator running in the pull-request unit lane SHALL cross-check the workflow's lane list against the subsystem coverage ledger's tag tenancy in both directions. Lane failures SHALL surface through the nightly workflow's existing failure-notification job. Lanes are triage granularity, never gates: no lane SHALL be wired into pull-request checks, the full chromium suite remains the nightly run's authoritative sweep, and the lanes' duplicate execution of tagged specs already covered by the full sweep is an accepted, bounded cost of per-subsystem signal.

#### Scenario: A red lane localizes a subsystem regression

- **GIVEN** a nightly run where an economy-tagged spec fails
- **WHEN** the lanes complete
- **THEN** the economy lane's check run SHALL be red while unaffected lanes report green
- **AND** the existing failure-notification job SHALL fire for the run

#### Scenario: Lane list and ledger tenancy stay locked

- **GIVEN** a subsystem tag gaining its first tagged covering spec, or a lane whose tag no longer has any tagged spec
- **WHEN** the lane-tenancy validator runs in the pull-request unit lane
- **THEN** it SHALL fail naming the tag whose lane is missing or orphaned

#### Scenario: Lanes never gate pull requests

- **WHEN** pull-request CI configuration is reviewed
- **THEN** no subsystem lane SHALL appear in any pull-request workflow or required aggregator's `needs` set
- **AND** promoting a lane into pull-request gating SHALL require a delta to this requirement

### Requirement: PR-Gated Customizer Browser Regressions

The pull-request workflow SHALL run the target customizer browser files — `e2e/customizer-equipment-catalog.spec.ts` (3 cases), `e2e/customizer-record-sheet-rendering.spec.ts` (6 cases), and `e2e/customizer-edit-recovery.spec.ts` (3 cases), twelve cases total — together with the three seam trust anchor specs, on the `chromium` project, invoked through `scripts/playwright/run-playwright.mjs`, in the bounded `e2e` job. That job is a fixed two-shard matrix (`shard: [1, 2]`) whose gate step runs each shard's slice with `--shard=${{ matrix.shard }}/2` on one worker, so the two shards together run every gate case exactly once. Those files are the desired gate pack, not a claim that they are remotely activated or landed as the final browser pack on `main`. Each shard SHALL obtain the mm-data record-sheet assets in its own checkout and SHALL prove them with the strict asset validator before it builds, because assets fetched by another job are absent from its checkout and the renderer would otherwise fall back to remote asset sources. Each shard SHALL then build the production app with `NEXT_PUBLIC_E2E_MODE=true` and `NEXT_PUBLIC_E2E_TEST=true`; the build copies the validated assets into the standalone server's public directory. The browser runner SHALL start `MEKSTATION_E2E_SERVER_COMMAND='node .next/standalone/server.js'` with `HOSTNAME='127.0.0.1'`. The gate run field SHALL be exactly `node scripts/playwright/run-playwright.mjs test e2e/active-session-recovery.spec.ts e2e/seam-roster-materialization-handoff.spec.ts e2e/seam-fresh-construction-no-instant-defeat.spec.ts e2e/customizer-equipment-catalog.spec.ts e2e/customizer-record-sheet-rendering.spec.ts e2e/customizer-edit-recovery.spec.ts --project=chromium --retries=0 --trace=retain-on-failure --workers=1 --shard=${{ matrix.shard }}/2 --output=test-results/gates`. The `e2e` job SHALL be bounded by a literal `timeout-minutes` equal to the validated `timeouts.e2e.minutes` in `config/ci/budgets.json`, derived from twice the recorded median with the owning budget validator, SHALL carry exactly the job-level condition `needs.detect-changes.outputs.ready == 'true'` and no other, and SHALL leave `continue-on-error` absent or literal `false`. `detect-changes` reports `ready` as `'false'` only on a run for a draft pull request and as `'true'` on every other run, including pushes to `main`, the schedule and manual runs, so a draft's run skips every shard and fails the aggregator, and marking the pull request ready for review, which triggers PR Checks, runs them on the same head; its working steps SHALL use the exact `detect-changes` code/e2e conditions and its skip and upload conditions. It SHALL be a member of the `lint-and-test` aggregator's required `needs` set, so documentation-only pull requests no-op without breaking the aggregator's needs chain. The only required branch-protection context SHALL remain `Lint and Test`. The nightly full-suite Playwright lane, which runs the same specs, SHALL carry the same strict asset prerequisite and production build with the E2E environment, retaining its `timeout-minutes: 180` bound.

#### Scenario: A customizer regression fails the required check

- **GIVEN** a pull request that changes code or e2e files and breaks a customizer catalog or record-sheet assertion
- **WHEN** the pull-request checks run
- **THEN** the `e2e` shard that runs the broken case SHALL fail
- **AND** the `lint-and-test` aggregator SHALL fail because that job is in its required `needs` set
- **AND** the failure SHALL upload the Playwright report and `test-results` artifacts, including downloads written through `testInfo.outputPath`

#### Scenario: Missing record-sheet assets fail the lane instead of degrading to a remote source

- **GIVEN** an `e2e` shard whose checkout is missing a configured record-sheet template or pip file
- **WHEN** the job runs its asset prerequisite
- **THEN** the strict asset validator SHALL fail the shard before the build, so it starts no browser
- **AND** the record-sheet specs SHALL NOT render through the CDN or GitHub raw fallback chain in this lane

#### Scenario: The gate never retries a flaky regression to green

- **GIVEN** the shared Playwright configuration's CI defaults of two retries and retry-only tracing
- **WHEN** the `e2e` job invokes Playwright for the gate specs
- **THEN** the invocation SHALL pass `--retries=0`
- **AND** the invocation SHALL select a trace mode that records without a retry, so a zero-retry failure still ships a trace

#### Scenario: Documentation-only pull requests no-op the lane

- **GIVEN** a pull request touching neither code nor e2e paths
- **WHEN** the `e2e` job runs
- **THEN** every working step SHALL be skipped by the `detect-changes` filters
- **AND** the job SHALL still report success so the aggregator's needs chain stays green

### Requirement: Job-Scoped Pull-Request Gate Contracts

The OpenSpec CI quality validator SHALL parse the workflow YAML and verify gate-defining executable fields against the single workflow job that owns them, not against the workflow file as a whole, so that a matching command, flag, environment, prerequisite, or comment present elsewhere does not satisfy the contract. For the customizer browser gate the validator SHALL pin, inside the owning `e2e` job, the job name and required `needs`, the exact measured timeout from the canonical validated CI budget, a job-level `if` of exactly `needs.detect-changes.outputs.ready == 'true'`, absent-or-literal-false `continue-on-error`, the exact skip, working-step, browser-cache, smoke-suite, and upload conditions, the failure upload's report and `test-results` paths, the exact step order, setup `with.fetch-assets: 'true'`, the production-build and standalone-server `env` maps, the exact `run` fields including all six gate spec paths, the project, zero-retry flag, trace mode, and shard selector, the `[1, 2]` shard matrix with no include or exclude, and membership in the aggregator's `needs` set. Executable tests SHALL mutate each of those properties individually and SHALL prove the validator fails.

#### Scenario: A relocated gate command does not satisfy the contract

- **GIVEN** a workflow where the gate command is removed from the `e2e` job but still appears elsewhere in the file
- **WHEN** the CI quality validator runs
- **THEN** it SHALL fail naming the contract and the owning job
- **AND** the reported missing token SHALL be the gate command

#### Scenario: Weakening a gate property fails the validator

- **GIVEN** a workflow whose gate jobs drop the zero-retry flag, restore the retry-only trace mode, drop one of the six gate spec files, pin the shard selector, drop a shard from the matrix, change a required environment, remove the shard's job-local asset fetch, or replace its strict asset validation step
- **WHEN** the CI quality validator runs
- **THEN** it SHALL fail for each mutation, naming the owning job and the missing token or invalid field
- **AND** the presence of the same token in another job SHALL NOT suppress the failure

#### Scenario: Unwiring the gate from the required aggregator fails the validator

- **GIVEN** a workflow that defines the `e2e` job but removes it from the `lint-and-test` aggregator's `needs` set
- **WHEN** the CI quality validator runs
- **THEN** it SHALL report the missing aggregator dependency naming the job

#### Scenario: A non-executing or unbounded gate fails the validator

- **GIVEN** a workflow whose `e2e` job drops, widens or changes its job-level `ready` condition, sets a non-false `continue-on-error`, changes its timeout, or changes a required step condition or order
- **WHEN** the CI quality validator runs
- **THEN** it SHALL report the owning job's invalid executable field
- **AND** a matching command elsewhere in the workflow SHALL NOT suppress the failure

#### Scenario: A draft pull request holds the browser gate until it is ready

- **GIVEN** a PR Checks run for a draft pull request
- **WHEN** `detect-changes` reports `ready` as `'false'`
- **THEN** every `e2e` shard SHALL conclude skipped and the `lint-and-test` aggregator SHALL conclude failure, naming the draft when nothing else failed
- **AND** marking the pull request ready for review SHALL run the full set on the same head, whose aggregator result replaces the draft's
- **AND** on a run for a pull request that is ready for review, a push to `main`, the schedule or a manual run, `ready` SHALL be `'true'` and a skipped `e2e` job SHALL fail the aggregator

#### Scenario: The measured budget is the only timeout authority

- **GIVEN** the canonical CI budget contains measured E2E samples and its validated static timeout
- **WHEN** the workflow uses that exact literal timeout
- **THEN** the job-scoped validator SHALL accept the timeout
- **AND** both a shorter and a longer workflow override SHALL fail without changing any browser pack or shard

### Requirement: Customizer Print and Export Failure-Recovery Coverage

The customizer record-sheet browser pack SHALL cover the user-visible Print and PDF export surfaces beyond geometry and byte presence, while preserving its existing zoom, paper-geometry, currentness, and download coverage. It SHALL drive the product's real Print control and assert the contents of the reserved print document. It SHALL provoke failures at public browser boundaries — a blocked popup and a failed canvas export — and SHALL assert recovery through the toolbar's own Retry controls. It SHALL verify a produced PDF is a single page at the selected paper size using format-aware inspection of the produced file rather than an added PDF dependency. The pack SHALL NOT import product modules, SHALL NOT interact with an operating-system print dialog, and SHALL NOT wait on fixed sleeps.

#### Scenario: Print writes the current sheet into the reserved window

- **GIVEN** a canonical unit loaded in the customizer preview at a selected paper size
- **WHEN** the user activates Print
- **THEN** the reserved print document SHALL contain exactly one record-sheet SVG for that unit
- **AND** the document's page rule and root SVG dimensions SHALL match the selected paper
- **AND** the print window SHALL close after the print lifecycle completes
- **AND** the active preview selection SHALL be unchanged

#### Scenario: A blocked print popup is recoverable

- **GIVEN** the browser refuses the print window for one activation
- **WHEN** the user activates Print
- **THEN** the toolbar SHALL expose an alert naming the popup failure and a Retry control for the print action
- **AND** activating Retry once the browser permits the window SHALL produce the print document and clear the alert

#### Scenario: A failed canvas export is recoverable

- **GIVEN** the browser's canvas export API fails once
- **WHEN** the user activates Download PDF
- **THEN** the toolbar SHALL expose an alert carrying the failure and a Retry control for the export action
- **AND** activating Retry SHALL complete a download

#### Scenario: A downloaded record sheet is one page at the selected paper

- **GIVEN** a completed record-sheet PDF download for Letter and for A4
- **WHEN** the saved file is inspected
- **THEN** it SHALL begin with the PDF header
- **AND** it SHALL declare exactly one page
- **AND** its page box SHALL match the selected paper size

#### Scenario: Infantry preview uses the shared viewer controls

- **GIVEN** a newly created Infantry unit in Preview
- **WHEN** the user changes zoom, switches Letter to A4, selects Fit Width and Fit Page, and resizes the viewport
- **THEN** manual zoom SHALL remain selected across resize and paper changes
- **AND** fit modes SHALL respond to their container dimensions
- **AND** the preview raster and downloaded single-page PDF SHALL match the selected paper
- **AND** the mobile document SHALL remain within the viewport width

#### Scenario: Explicit Structure wins over a remembered Preview tab

- **GIVEN** a persisted customizer unit whose last selected tab is Preview
- **WHEN** its explicit Structure URL is opened and refreshed
- **THEN** Structure SHALL remain selected with the same unit identity and saved edits
- **AND** a later visit with the tab segment omitted SHALL restore the valid remembered tab

### Requirement: Current successful GM correction preview
The GM correction producer SHALL authorize approval only after a successful preview of the exact correction request in the current match, credential, and mirror context. Approval SHALL submit that pinned request without rebuilding it and SHALL consume authorization before dispatch.

#### Scenario: Successful preview
- **WHEN** the current correction preview succeeds
- **THEN** Approve is enabled and submits exactly that request with the optional private reason

#### Scenario: Preview fails or is still pending
- **WHEN** preview has not succeeded, is pending, is refused, is unavailable, or throws
- **THEN** Approve is disabled and direct approval commits nothing

#### Scenario: Earlier preview becomes stale
- **WHEN** another preview starts or match, credential, or mirror context changes
- **THEN** previous authorization is invalid and a late completion cannot restore it

#### Scenario: Approval consumes preview
- **WHEN** approval dispatches, including a commit that later fails
- **THEN** another approval requires a new successful preview

### Requirement: Development startup preserves existing port owners

Development startup and production-evidence startup SHALL default to port 3600,
honor a valid PORT override, and refuse an occupied selected port without
terminating its holder. Both development modes SHALL share this boundary.

#### Scenario: Another process holds the selected port

- **GIVEN** a process is listening on the selected port
- **WHEN** development or production-evidence startup runs
- **THEN** startup SHALL fail before synchronization, build, or server launch
- **AND** the error SHALL name the port and listener PID and suggest PORT
- **AND** the original listener SHALL remain running

#### Scenario: PID enumeration is unavailable

- **GIVEN** the selected port is occupied and OS PID enumeration fails
- **WHEN** startup checks the port
- **THEN** startup SHALL refuse the port and explain the PID lookup failure
- **AND** SHALL NOT terminate any process

#### Scenario: A caller selects a free alternate port

- **GIVEN** PORT names a free TCP port in the range 1 through 65535
- **WHEN** either development mode starts
- **THEN** the guard and server SHALL use that port
- **AND** configuration synchronization SHALL finish successfully before server launch
- **AND** Next E2E mode SHALL retain webpack and receive an explicit port

#### Scenario: PORT is malformed

- **WHEN** PORT is empty, nonnumeric, fractional, or outside the TCP port range
- **THEN** startup SHALL fail clearly before synchronization or server launch

#### Scenario: Existing E2E callers retain their contracts

- **WHEN** Playwright or a hosted CI E2E job starts its server
- **THEN** explicit server-command overrides and readiness-token matching SHALL remain unchanged
- **AND** production-evidence commands SHALL use the shared guard before building

#### Scenario: Startup or shutdown fails

- **WHEN** configuration synchronization fails
- **THEN** startup SHALL preserve its exit status and SHALL NOT launch a server
- **WHEN** the server exits or startup receives a termination signal
- **THEN** the launcher SHALL preserve the exit outcome and forward signals only to its own child

### Requirement: Pinned OpenSpec validation entrypoint

The repository SHALL provide `openspec:validate` using
`npx --yes @fission-ai/openspec@1.5.0 validate --all --strict`. The rules gate,
roadmap main proof, and executable QC catalogs SHALL invoke this script without
adding a dependency or changing the lockfile.

#### Scenario: Strict validation uses the approved scoped CLI

- **WHEN** the rules gate, roadmap main proof, or a QC catalog validates all
  OpenSpec items
- **THEN** it SHALL invoke `openspec:validate`
- **AND** the script SHALL resolve the scoped CLI at version 1.5.0

### Requirement: Unique active delta operation headers

The OpenSpec CI quality validator SHALL reject any active change delta at
`openspec/changes/*/specs/**/spec.md` that contains more than one heading for the
same ADDED, MODIFIED, REMOVED, or RENAMED operation. It SHALL report the file,
operation, and line numbers. PR static checks SHALL run this validator and its
Node regression tests for code, docs-only, and OpenSpec-only pull requests.

#### Scenario: An active delta repeats an operation

- **GIVEN** an active delta with two `## ADDED Requirements` headings
- **WHEN** the CI quality validator runs
- **THEN** it SHALL fail and identify both heading lines in that file

#### Scenario: Clean active deltas and historical archives

- **GIVEN** at most one heading per operation in each active delta
- **AND** duplicate headings exist only in an archive or non-delta file
- **WHEN** the duplicate-header check runs
- **THEN** it SHALL pass
- **AND** headings in separate files SHALL be counted independently

#### Scenario: A pull request changes only documentation or OpenSpec

- **WHEN** Detect Changes classifies the pull request without code changes
- **THEN** PR static checks SHALL still run the validator and its Node tests

### Requirement: Advisory resource observations and behavioral backpressure

Performance evidence SHALL retain measured byte maxima, heap readings and RSS
growth. Their magnitude SHALL NOT change an acceptance verdict. This supersedes
the byte and memory acceptance ceilings in the active controlled-loopback
performance requirements; existing latency and event/envelope count gates remain.
The product's own backpressure thresholds SHALL remain unchanged.

#### Scenario: Former resource breach remains visible

- **WHEN** a healthy controlled run exceeds a former chunk-byte, queue-byte,
  server RSS or browser heap ceiling
- **THEN** the exact observations remain in its archived evidence
- **AND** those observations do not fail its verdict

#### Scenario: A slow viewer cannot cause unbounded live issuance

- **WHEN** one viewer withholds delivery acknowledgements
- **THEN** production admission stops that viewer at its configured high-water mark
- **AND** further authority events do not grow that viewer's issued window
- **AND** healthy viewers continue receiving and acknowledging their frames

#### Scenario: The slow viewer recovers its missed tail

- **WHEN** consumption resumes through acknowledgement and the supported rejoin path
- **THEN** delivery resumes from the first missed authority event
- **AND** the viewer converges with the healthy viewers

#### Scenario: Cascade history is structurally flat

- **WHEN** repeated time cascades are stored
- **THEN** each stored after-campaign projection omits prior cascade history
- **AND** a recursive-nesting defect fails the structural regression regardless of byte size

### Requirement: Container health is independent of heap magnitude

The health endpoint SHALL report heap and RSS telemetry. Heap magnitude alone
SHALL NOT make the endpoint unhealthy or return HTTP 503. A real exception while
performing the health probe SHALL still return an unhealthy HTTP 503 response.

#### Scenario: High heap is advisory

- **WHEN** a GET health probe reports heap above the former 900-MiB threshold
- **THEN** the response is HTTP 200 and healthy
- **AND** measured heap and RSS numbers remain present

#### Scenario: The health probe fails

- **WHEN** gathering health telemetry throws an exception
- **THEN** the response is HTTP 503 and unhealthy
- **AND** the container HTTP healthcheck continues to reject that response
