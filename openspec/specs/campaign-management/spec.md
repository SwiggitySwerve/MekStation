# campaign-management Specification

## Purpose

Defines campaign-level rules: creation and defaults, campaign types and presets, campaign options, personnel, force, mission and finance collections, market options, wizard funding and roster persistence, plus the campaign store and list contracts.

## Requirements
### Requirement: Campaign Creation

The system SHALL create a campaign with a unique id, name, faction, current date = now, empty personnel/forces/missions Maps, a unique `rootForceId`, default options merged with any supplied overrides, balance = `startingFunds` (default 0), `campaignType` MERCENARY and `activePreset` CUSTOM unless specified. A preset's overrides SHALL apply on top of the campaign type's defaults.

#### Scenario: Create campaign with minimal parameters

- **THEN** "First Company" / "davion" gets the defaults above

#### Scenario: Create campaign with custom options

- **THEN** `startingFunds` 10000000 and `salaryMultiplier` 1.5 merge with defaults and the balance is 10000000

#### Scenario: Campaign has unique root force

- **THEN** `rootForceId` is a unique force id

#### Scenario: Create campaign with preset

- **THEN** CLAN with preset FULL applies FULL overrides over CLAN defaults

### Requirement: Campaign Persistence

The system SHALL persist the campaign to IndexedDB under "mekstation:campaign:{id}" and sub-stores under ":personnel", ":forces", ":missions", restoring Maps from arrays on load.

#### Scenario: Campaign persists to IndexedDB

- **THEN** saving writes "mekstation:campaign:{id}"

#### Scenario: Campaign restores from IndexedDB

- **THEN** loading restores all fields, converting arrays back to Maps

#### Scenario: Sub-stores persist independently

- **THEN** personnel, forces, and missions write to their own suffixed keys

### Requirement: Multi-Campaign List And Switcher

The campaign list surface SHALL source its entries from the multi-campaign
backend so multiple campaigns coexist and are all listed, and the campaign store
SHALL expose a switcher that loads a chosen campaign into the active campaign
slot. Creating a new campaign SHALL NOT delete or clobber any other stored
campaign.

#### Scenario: Multiple campaigns are listed

- **GIVEN** two campaigns have been created and persisted
- **WHEN** the campaign list surface renders from the multi-campaign backend
- **THEN** both campaigns SHALL appear as list entries
- **AND** neither campaign SHALL have been deleted by the creation of the other.

#### Scenario: Switching changes the active campaign without loss

- **GIVEN** two persisted campaigns and one of them loaded as the active campaign
- **WHEN** the user switches to the other campaign via the switcher action
- **THEN** the chosen campaign SHALL become the active campaign
- **AND** the previously active campaign SHALL remain stored and still listed.

#### Scenario: New Campaign does not clobber the active campaign for the list

- **GIVEN** an active campaign is loaded
- **WHEN** the user creates a new campaign
- **THEN** the existing campaign SHALL remain present in the campaign list
- **AND** the list SHALL be able to show more than one campaign.

### Requirement: Reactive Campaign Dashboard

The campaign dashboard SHALL read campaign, roster, and mission state through
reactive store subscriptions so it re-renders when the underlying stores change,
rather than reading a one-time `getState()` snapshot at render time.

#### Scenario: Dashboard re-renders on campaign store change

- **GIVEN** the campaign dashboard is rendered for the active campaign
- **WHEN** the campaign store updates the active campaign's state
- **THEN** the dashboard SHALL re-render to reflect the new state
- **AND** it SHALL NOT continue displaying a stale render-time snapshot.

#### Scenario: Reactivity preserves auto-save bridge ordering

- **GIVEN** the dashboard installs the client-ready auto-save dirty bridge after
  hydration
- **WHEN** the dashboard is converted to reactive store subscriptions
- **THEN** the auto-save dirty-bridge behavior SHALL be preserved
- **AND** day advancement and edits SHALL still re-arm the auto-save debounce.

### Requirement: Campaign Options

The system SHALL support 54 options across personnel, financial, combat, force, and general categories (14 of them financial expansion options), each with a valid default; partial overrides SHALL keep defaults for the rest.

#### Scenario: Default options are sensible

- **THEN** defaults include `healingRateMultiplier` 1.0, `salaryMultiplier` 1.0, `startingFunds` 0, `useAutoResolve` false, `maxUnitsPerLance` 4, `useRoleBasedSalaries` true, `useLoanSystem` true, `useTaxes` false

#### Scenario: Options can be partially overridden

- **THEN** overriding `startingFunds` 5000000, `salaryMultiplier` 2.0, `useRoleBasedSalaries` false keeps every other default

#### Scenario: Options affect campaign behavior

- **THEN** `payForSalaries` false records no salary transactions

#### Scenario: Financial options control cost processing

- **THEN** `useRoleBasedSalaries` true pays salaries monthly on the 1st and skips daily salary costs

#### Scenario: Loan system options

- **THEN** `useLoanSystem` with `maxLoanPercent` 50 caps loans at 50% of total campaign asset value

#### Scenario: Tax options

- **THEN** `useTaxes` with `taxRate` 10 deducts 10% of positive profits

#### Scenario: Price multiplier options

- **THEN** `clanPriceMultiplier` 2.0 and `usedEquipmentMultiplier` 0.5 price Clan gear at 2× and used gear at 0.5× base

### Requirement: Personnel Management

The system SHALL manage campaign personnel by id with `getTotalPersonnel`, `getActivePersonnel`, and `getPersonnelByStatus`.

#### Scenario: Add personnel to campaign

- **THEN** an added person is retrievable and counted

#### Scenario: Query active personnel

- **THEN** 5 ACTIVE + 2 WOUNDED returns the 5 ACTIVE

#### Scenario: Query personnel by status

- **THEN** `getPersonnelByStatus(campaign, PersonnelStatus.WOUNDED)` returns only WOUNDED

### Requirement: Force Hierarchy Management

The system SHALL manage the force tree with `getTotalForces`, `getRootForce` (by `rootForceId`), and `getAllUnits` (all unit ids in the tree, deduplicated).

#### Scenario: Add force to campaign

- **THEN** an added force is retrievable and counted

#### Scenario: Get root force

- **THEN** `getRootForce` returns the `rootForceId` force

#### Scenario: Get all units from campaign

- **THEN** a tree with 3 units returns those 3 ids without duplicates

### Requirement: Mission Management

The system SHALL manage campaign missions with `getTotalMissions`, `getActiveMissions`, and `getMissionsByStatus`.

#### Scenario: Add mission to campaign

- **THEN** an added mission is retrievable and counted

#### Scenario: Query active missions

- **THEN** 3 ACTIVE + 2 SUCCESS returns the 3 ACTIVE

#### Scenario: Query missions by status

- **THEN** `getMissionsByStatus(campaign, MissionStatus.SUCCESS)` returns only SUCCESS

### Requirement: Financial Tracking

The system SHALL track balance (Money, initialised from `startingFunds`) and a transaction history of type, amount, date, and description.

#### Scenario: Get campaign balance

- **THEN** `getBalance` returns the balance as Money

#### Scenario: Starting funds from options

- **THEN** `startingFunds` 5000000 gives balance 5000000

#### Scenario: Transactions are recorded

- **THEN** every added transaction is kept with its fields

### Requirement: Campaign Store Composition

The system SHALL compose independent personnel, forces, and missions sub-stores, each with its own CRUD and sharing the campaign id as persistence key prefix.

#### Scenario: Sub-stores are accessible

- **THEN** all three sub-stores expose CRUD

#### Scenario: Sub-stores operate independently

- **THEN** `personnel.addPerson` does not touch forces or missions

#### Scenario: Sub-stores share campaign ID

- **THEN** all sub-stores prefix keys with "campaign-001"

### Requirement: Type Guards and Validation

The system SHALL provide `isCampaign` and `isCampaignOptions` runtime guards.

#### Scenario: Validate campaign object

- **THEN** a complete campaign passes `isCampaign`

#### Scenario: Reject invalid campaign object

- **THEN** a campaign missing required fields (e.g. no personnel Map) fails

#### Scenario: Validate campaign options

- **THEN** complete options pass `isCampaignOptions`

### Requirement: Helper Functions

The system SHALL provide `getPersonById`, `getForceById`, and `getMissionById`, returning `undefined` for unknown ids.

#### Scenario: Get person by ID

- **THEN** "person-001" is returned

#### Scenario: Get force by ID

- **THEN** "force-001" is returned

#### Scenario: Get mission by ID

- **THEN** "mission-001" is returned

#### Scenario: Return undefined for missing entity

- **THEN** "person-999" returns `undefined`

### Requirement: Immutable Entity Pattern

The system SHALL make all `ICampaign` and `ICampaignOptions` fields readonly; updates create new objects.

#### Scenario: Campaign fields are readonly

- **THEN** id, name, currentDate, personnel, forces, missions, finances, options are readonly

#### Scenario: Nested objects are readonly

- **THEN** every option field is readonly

#### Scenario: Updates require new objects

- **THEN** an update produces a new campaign object

### Requirement: Map-Based Storage

The system SHALL store personnel, forces, and missions as `Map<string, T>` for O(1) lookup.

#### Scenario: Personnel stored in Map

- **THEN** `personnel` is a Map

#### Scenario: Forces stored in Map

- **THEN** `forces` is a Map

#### Scenario: Missions stored in Map

- **THEN** `missions` is a Map

#### Scenario: O(1) lookup performance

- **THEN** lookup time is constant regardless of size

### Requirement: Timestamp Tracking

The system SHALL keep campaign `createdAt` and `updatedAt` as ISO 8601 strings.

#### Scenario: Campaign has creation timestamp

- **THEN** `createdAt` is ISO 8601

#### Scenario: Campaign has update timestamp

- **THEN** `updatedAt` is ISO 8601

#### Scenario: Timestamps are ISO 8601 format

- **THEN** both parse as ISO 8601 (e.g. "2026-01-26T10:00:00.000Z")

### Requirement: Market Configuration Options

The system SHALL provide `unitMarketMethod`, `personnelMarketStyle`, and `contractMarketMethod`.

#### Scenario: Unit market method option

- **THEN** 'atb_monthly' generates unit offers monthly

#### Scenario: Personnel market style option

- **THEN** 'mekhq' generates personnel offers daily

#### Scenario: Contract market method option

- **THEN** 'atb_monthly' generates contract offers monthly

### Requirement: Market Offer Storage

The system SHALL store `unitMarketOffers` and `personnelMarketOffers` on the campaign and persist them.

#### Scenario: Unit market offers stored

- **THEN** generated unit offers are on `unitMarketOffers`

#### Scenario: Personnel market offers stored

- **THEN** generated personnel offers are on `personnelMarketOffers`

#### Scenario: Market offers persist across days

- **THEN** offers survive save and load

### Requirement: Campaign Type Classification

The system SHALL define `CampaignType` with exactly mercenary, house_command, clan, pirate, comstar, each with display name and description in `CAMPAIGN_TYPE_DISPLAY`.

#### Scenario: All campaign types defined

- **THEN** exactly those 5 values exist

#### Scenario: Campaign type display metadata

- **THEN** MERCENARY displays "Mercenary Company" with a description

### Requirement: Campaign Type and Preset on Campaign Entity

The system SHALL add required `campaignType` and optional `activePreset` to `ICampaign`; campaigns without them default to MERCENARY and CUSTOM.

#### Scenario: New campaign has campaign type

- **THEN** a CLAN campaign has `campaignType` CLAN

#### Scenario: Existing campaigns default to MERCENARY

- **THEN** a campaign without `campaignType` is MERCENARY

### Requirement: Creation Wizard Preset Funding

The creation wizard SHALL pass the selected preset's `applyPreset` options (including `startingFunds`) to `createCampaign`, so the starting balance equals the preset's `startingFunds`.

#### Scenario: Wizard passes preset options into creation

- **THEN** with STANDARD selected the balance equals STANDARD's `startingFunds`

### Requirement: Creation Wizard Roster Persistence

Units and pilots added on the wizard Roster step SHALL persist into the campaign and be counted by the dashboard Force Snapshot and seen by launch readiness. With exactly one unit and one pilot, the pilot SHALL be auto-assigned. A unit without its required pilot SHALL be blocked from launch, per [MekHQ `Unit.checkDeployment()` at e7adc2c](https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/campaign/unit/Unit.java#L1660-L1691).

#### Scenario: Wizard pilot appears in the created campaign

- **THEN** one unit and pilot "MechWarrior 1" show as 1 mech and 1 pilot

#### Scenario: Lone pilot auto-assigns to lone unit

- **THEN** the pilot is assigned and readiness reports no missing pilot

#### Scenario: Multi-unit roster leaves assignment explicit

- **GIVEN** two units, one pilot, no assignment chosen
- **THEN** the pilot stays unassigned and readiness reports `pilot_unassigned` once per affected unit as a blocker, never a warning
- **AND** the reason reads "No pilot assigned. Assign one before launch." with an "Assign pilot" action to `/gameplay/campaigns/<campaignId>/personnel?intent=assign-pilot&unit=<unitId>`, shown on the dashboard, Mech Bay, and mission launch page

#### Scenario: Fresh assigned roster is ready after facts load

- **GIVEN** distinct unit instances, assigned active pilots, Ready construction, no deployment combat states
- **THEN** once snapshot authority and the canonical catalog load, each unit is eligible and selected by default, with or without construction maxima
- **AND** missing combat states do not imply destruction, and pending reads show a loading state before the readiness panel

### Requirement: Campaign List Merges Server And Local Sources

The campaigns list surface SHALL render the union of the server-persisted
campaign summaries (from `GET /api/campaigns`) and the active in-store campaign,
deduplicated by campaign id. The in-store campaign SHALL be included whenever its
id is absent from the server summaries, so that a newly created, not-yet-persisted
campaign is visible even when the server database already contains other
campaigns. When a campaign id appears in both sources, the server summary SHALL be
the rendered entry for that id. When the server database is empty, the in-store
campaign SHALL still be listed if one is present.

**Rationale**: The prior rule rendered server summaries **exclusively-or** the
in-store campaign (`summaries.length > 0 ? summaries : campaign ? [campaign] : []`),
so any store-created campaign became invisible the moment the server database held
at least one other campaign. A real user who has saved campaigns and then creates a
new unsaved one never saw it appear in the list. Merging by id makes the list the
true union of what is persisted and what is live in the store.

**Priority**: High

#### Scenario: Non-empty server database plus an unsaved local campaign lists both

- **GIVEN** the server database returns one or more campaign summaries from `GET /api/campaigns`
- **AND** the campaign store holds an active campaign whose id is NOT among those summaries
- **WHEN** the campaigns list page renders
- **THEN** a campaign card SHALL appear for each server summary
- **AND** a campaign card SHALL also appear for the in-store campaign
- **AND** the in-store campaign SHALL NOT be hidden by the presence of the server summaries

#### Scenario: Duplicate id resolves to the server summary

- **GIVEN** the server summaries include a campaign with id `campaign-x`
- **AND** the campaign store's active campaign also has id `campaign-x`
- **WHEN** the campaigns list page renders
- **THEN** exactly one card SHALL be rendered for `campaign-x`
- **AND** that card SHALL be sourced from the server summary, not the in-store campaign

#### Scenario: Empty server database still lists the local campaign

- **GIVEN** the server database returns no campaign summaries
- **AND** the campaign store holds an active campaign
- **WHEN** the campaigns list page renders
- **THEN** a campaign card SHALL appear for the in-store campaign

#### Scenario: Empty store with server summaries lists only the server campaigns

- **GIVEN** the server database returns one or more campaign summaries
- **AND** the campaign store holds no active campaign
- **WHEN** the campaigns list page renders
- **THEN** a campaign card SHALL appear for each server summary
- **AND** no additional local-only card SHALL be rendered
