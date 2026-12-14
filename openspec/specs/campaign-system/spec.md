# campaign-system Specification

## Purpose

Defines multi-mission campaign rules: campaign lifecycle, mission progression and branching, carried-over roster state, pilot experience and death, current system location and validated travel, plus the command-center dashboard.

## Requirements

### Requirement: Campaign Management

The system SHALL create campaigns (via the wizard, with an initial roster and the first mission available), show progress (mission tree, roster status, resources), and delete them with all mission data while leaving vault units and pilots untouched.

#### Scenario: Create campaign

- **THEN** completing the wizard creates the campaign, its roster, and an available first mission

#### Scenario: View campaign progress

- **THEN** the detail page shows completed and available missions, roster status, and resources

#### Scenario: Delete campaign

- **THEN** deletion removes the campaign and mission data; vault units and pilots remain

### Requirement: Mission Progression

The system SHALL resolve missions: victory marks complete, awards participant XP, adds salvage/rewards, and unlocks next missions; failure (retreat, destruction) marks failed, applies consequences (unit losses, morale), and may allow retry or an alternate path; a branching outcome follows its branch and locks the others.

#### Scenario: Complete mission successfully

- **THEN** victory completes the mission, awards XP and rewards, and unlocks next missions

#### Scenario: Mission failure

- **THEN** failure marks failed, applies consequences, and may offer retry or an alternate path

#### Scenario: Branching outcomes

- **THEN** an outcome such as saving the convoy takes its branch and locks the rest

### Requirement: Roster State Persistence

The system SHALL carry unit and pilot state between missions: unrepaired damage persists and shows in force selection; wounded pilots have reduced effectiveness or are unavailable when critically wounded; destroyed units stay marked destroyed until replaced by salvage or purchase.

#### Scenario: Damage carries forward

- **THEN** an unrepaired unit starts the next mission damaged, shown in force selection

#### Scenario: Pilot wounds persist

- **THEN** a wounded pilot is less effective, or unavailable if critically wounded

#### Scenario: Unit destroyed

- **THEN** a destroyed unit is marked destroyed and may be replaced via salvage or purchase

### Requirement: Pilot Experience

The system SHALL award mission XP by participation and kills, offer player-chosen skill improvements at XP thresholds, and mark dead pilots deceased (their XP and progress lost; replacements may be recruited).

#### Scenario: Gain XP

- **THEN** participants gain XP by participation and kills

#### Scenario: Skill improvement

- **THEN** at a threshold the player chooses an upgrade and stats improve

#### Scenario: Pilot death

- **THEN** a killed pilot is deceased, loses progress, and may be replaced

### Requirement: Campaign Command Center Dashboard

The system SHALL surface a single dashboard at `/gameplay/campaigns/[id]` that collates the campaign's current state — force snapshot, active contract, finances, day advance, recent activity, and quick actions — so the operator can assess the campaign and act on it without first drilling into a sub-route.

**Priority**: High

#### Scenario: Dashboard is the default landing surface

**GIVEN** a campaign in any state (just created, mid-contract, contract completed)
**WHEN** the user navigates to `/gameplay/campaigns/[id]`
**THEN** the system SHALL render `<CampaignDashboard>` with 6 cards: force snapshot, active contract, finances, day advance, activity log, and quick actions
**AND** the dashboard SHALL NOT require any sub-route navigation to display its summary
**AND** the existing 11 campaign sub-routes (`personnel`, `mech-bay`, `medical-bay`, `salvage`, `hiring`, `finances`, `contract-market`, `repair-bay`, `prestige-morale`, `missions`, `forces`) SHALL remain reachable via direct URL and via dashboard card links

#### Scenario: Force snapshot reflects current store state

**GIVEN** a campaign with 4 active mechs, 6 pilots (1 injured), 3 mechs in the repair queue
**WHEN** the dashboard renders
**THEN** the force snapshot card SHALL show "4 mechs", "6 pilots (1 injured)", "3 in repair"
**AND** clicking "4 mechs" SHALL navigate to `/gameplay/campaigns/[id]/forces`
**AND** clicking "1 injured" SHALL navigate to `/gameplay/campaigns/[id]/medical-bay`
**AND** clicking "3 in repair" SHALL navigate to `/gameplay/campaigns/[id]/repair-bay`

#### Scenario: Active contract card shows progress and deadline

**GIVEN** a campaign with an active contract "Defend Carlisle" with 2 of 3 primary objectives completed, deadline in 8 days
**WHEN** the dashboard renders
**THEN** the active contract card SHALL display the contract name, the employer, "8 days remaining", a completion bar reading "2 / 3 objectives", and the list of incomplete objectives
**AND** if no contract is active, the card SHALL show an empty state with a "Browse contracts" CTA that links to `/gameplay/campaigns/[id]/contract-market`

#### Scenario: Finances card surfaces balance, burn, and runway

**GIVEN** a campaign with balance 850,000 C-bills, daily salaries 12,000, daily maintenance 8,500, daily loan repayment 5,000
**WHEN** the dashboard renders
**THEN** the finances card SHALL show "850,000 C-bills" balance, the 3-line daily-cost breakdown summing to 25,500/day, and a runway of "33 days" (`floor(850000 / 25500)`)
**AND** the card SHALL show the last 5 ledger entries (most recent first)
**AND** the card SHALL link to `/gameplay/campaigns/[id]/finances` for the full ledger

#### Scenario: Day-advance from dashboard

**GIVEN** any campaign state
**WHEN** the user clicks "Advance one day" on the day-advance card
**THEN** the system SHALL invoke the existing `runDayAdvancement` pipeline once
**AND** any events the pipeline emits (cost deductions, healing, expired contracts, turnover) SHALL be appended to the campaign activity log
**AND** the resulting `DayReport` SHALL be displayed via `<DayReportPanel>` modal
**AND** dismissing the modal SHALL return the user to the updated dashboard reflecting the advanced state

#### Scenario: Activity log card retains last 200 entries categorized into 6 buckets

**GIVEN** a campaign with 250 historical day-advance events
**WHEN** the dashboard renders
**THEN** the activity log card SHALL show the last 10 entries per category across 6 categories: `battle`, `personnel`, `medical`, `finances`, `acquisitions`, `technical`
**AND** the underlying activity log slice SHALL retain at most 200 total entries (FIFO drop-oldest on overflow)
**AND** the activity log SHALL persist across page reloads via the existing zustand-persist boundary
**AND** clicking "View full log" SHALL navigate to `/gameplay/campaigns/[id]/log`

#### Scenario: Quick actions deep-link to primary sub-route action

**GIVEN** the dashboard is mounted
**WHEN** the user clicks "Hire a pilot"
**THEN** the system SHALL navigate to `/gameplay/campaigns/[id]/hiring` with the hire-flow primary CTA in focus
**AND** the same pattern SHALL apply to "Browse contracts" → `contract-market`, "Refit a mech" → `mech-bay?tab=refit`, "Open salvage" → `salvage`

#### Scenario: Operator can opt back to the tile-grid index

**GIVEN** a user who prefers the original tile-grid index over the dashboard
**WHEN** they set `preferences.campaignLandingSurface = 'overview'` in settings
**THEN** `/gameplay/campaigns/[id]` SHALL render the moved tile-grid (now at `/overview.tsx`) instead of the dashboard
**AND** the default value SHALL be `'dashboard'`
**AND** changing the preference SHALL not require a page reload to take effect

#### Scenario: Back-to-dashboard link is present on every sub-route

**GIVEN** the user is on any of the 11 campaign sub-routes
**WHEN** the page renders
**THEN** `<CampaignNavigation>` SHALL include a "Back to dashboard" link routing to `/gameplay/campaigns/[id]`
**AND** the link SHALL be present on `personnel`, `mech-bay`, `medical-bay`, `salvage`, `hiring`, `finances`, `contract-market`, `repair-bay`, `prestige-morale`, `missions`, `forces`, and the new `log` and `overview` routes

### Requirement: Current System Location

The campaign SHALL carry optional `currentSystemId` (the starmap "you are here" pin), changed only by `useCampaignStore.travelToSystem` so activity logging and validation always apply together. A missing value SHALL be treated as `'terra'` everywhere.

#### Scenario: A new campaign defaults to Terra

- **THEN** a new campaign MAY have no `currentSystemId`, and the starmap selects Terra

#### Scenario: A legacy persisted campaign without currentSystemId works unchanged

- **THEN** an old campaign opens at Terra, and after travel `currentSystemId` is saved

#### Scenario: currentSystemId persists through zustand serialization

- **THEN** after travelling to 'luthien' and reloading, `currentSystemId` is 'luthien' and the starmap selects Luthien

### Requirement: Validated campaign travel action

Campaign travel SHALL commit through one validated action that applies location, time passage, activity, finances, and downstream processor consequences together.

#### Scenario: Travel commit applies location and time

- **THEN** an approved legal preview updates `currentSystemId`, date, travel log, and day-by-day consequences in one commit

#### Scenario: Travel result persists after reload

- **THEN** after reload the destination, date, activity, and downstream changes from the preview remain
