# campaign-management Specification

## Purpose

Defines Campaign Management requirements for Campaign Creation, Campaign Persistence, Campaign Options, and Personnel Management, preserving the source-of-truth scope introduced by archived change implement-comprehensive-campaign-system.
## Requirements
### Requirement: Campaign Creation

The system SHALL create a new campaign with default values for all required fields including personnel, forces, missions, finances, campaign type, and active preset.

#### Scenario: Create campaign with minimal parameters

- **GIVEN** a user provides campaign name "First Company" and faction ID "davion"
- **WHEN** createCampaign is called
- **THEN** a campaign is created with unique ID, name, faction, current date set to now, empty personnel Map, empty forces Map, empty missions Map, zero balance, default options, campaignType MERCENARY, and activePreset CUSTOM

#### Scenario: Create campaign with custom options

- **GIVEN** a user provides name, faction, and custom options (startingFunds: 10000000, salaryMultiplier: 1.5)
- **WHEN** createCampaign is called
- **THEN** a campaign is created with custom options merged with defaults, and starting balance set to 10000000 C-bills

#### Scenario: Campaign has unique root force

- **GIVEN** a campaign is created
- **WHEN** the campaign is inspected
- **THEN** the campaign has a rootForceId field with a unique force ID

#### Scenario: Create campaign with preset

- **GIVEN** a user provides name, faction, campaign type CLAN, and preset FULL
- **WHEN** createCampaign is called with preset application
- **THEN** the campaign options reflect the FULL preset overrides applied on top of CLAN type defaults

### Requirement: Campaign Persistence

The system SHALL persist campaign state to IndexedDB and restore it on reload.

#### Scenario: Campaign persists to IndexedDB

- **GIVEN** a campaign has been created with personnel, forces, and missions
- **WHEN** the campaign store is saved
- **THEN** the campaign data is written to IndexedDB with key "mekstation:campaign:{id}"

#### Scenario: Campaign restores from IndexedDB

- **GIVEN** a campaign exists in IndexedDB
- **WHEN** the campaign store is loaded
- **THEN** the campaign data is restored with all fields intact including Maps converted from arrays

#### Scenario: Sub-stores persist independently

- **GIVEN** a campaign with personnel, forces, and missions
- **WHEN** the campaign is saved
- **THEN** personnel persists to "mekstation:campaign:{id}:personnel", forces to "mekstation:campaign:{id}:forces", and missions to "mekstation:campaign:{id}:missions"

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

The system SHALL support 54 configurable campaign options organized by category (personnel, financial, combat, force, general), including 14 new financial expansion options.

#### Scenario: Default options are sensible

- **GIVEN** createDefaultCampaignOptions is called
- **WHEN** the options are inspected
- **THEN** healingRateMultiplier is 1.0, salaryMultiplier is 1.0, startingFunds is 0, useAutoResolve is false, maxUnitsPerLance is 4, useRoleBasedSalaries is true, useLoanSystem is true, useTaxes is false, and all 54 options have valid default values

#### Scenario: Options can be partially overridden

- **GIVEN** a user provides partial options {startingFunds: 5000000, salaryMultiplier: 2.0, useRoleBasedSalaries: false}
- **WHEN** createCampaign is called with these options
- **THEN** the campaign has startingFunds 5000000, salaryMultiplier 2.0, useRoleBasedSalaries false, with all other options set to defaults

#### Scenario: Options affect campaign behavior

- **GIVEN** a campaign with payForSalaries set to false
- **WHEN** day advancement processes daily costs
- **THEN** no salary transactions are recorded

#### Scenario: Financial options control cost processing

- **GIVEN** a campaign with useRoleBasedSalaries set to true
- **WHEN** day advancement processes monthly costs on 1st of month
- **THEN** role-based salaries are calculated and deducted, and daily cost processor is skipped for salaries

#### Scenario: Loan system options

- **GIVEN** a campaign with useLoanSystem set to true and maxLoanPercent 50
- **WHEN** maximum loan amount is calculated
- **THEN** max loan is 50% of total campaign asset value

#### Scenario: Tax options

- **GIVEN** a campaign with useTaxes set to true and taxRate 10
- **WHEN** taxes are calculated on positive profits
- **THEN** 10% of profits are deducted as taxes

#### Scenario: Price multiplier options

- **GIVEN** a campaign with clanPriceMultiplier 2.0 and usedEquipmentMultiplier 0.5
- **WHEN** equipment prices are calculated
- **THEN** Clan equipment costs 2.0× base price and used equipment costs 0.5× base price

### Requirement: Personnel Management

The system SHALL manage campaign personnel with CRUD operations and queries by status, role, and unit assignment.

#### Scenario: Add personnel to campaign

- **GIVEN** a campaign exists
- **WHEN** a person is added to campaign.personnel Map
- **THEN** the person is retrievable by ID and appears in getTotalPersonnel count

#### Scenario: Query active personnel

- **GIVEN** a campaign with 5 ACTIVE personnel and 2 WOUNDED personnel
- **WHEN** getActivePersonnel is called
- **THEN** 5 personnel are returned with status ACTIVE

#### Scenario: Query personnel by status

- **GIVEN** a campaign with personnel in various statuses
- **WHEN** getPersonnelByStatus(campaign, PersonnelStatus.WOUNDED) is called
- **THEN** only personnel with WOUNDED status are returned

### Requirement: Force Hierarchy Management

The system SHALL manage hierarchical force organization with tree traversal and unit assignment.

#### Scenario: Add force to campaign

- **GIVEN** a campaign exists
- **WHEN** a force is added to campaign.forces Map
- **THEN** the force is retrievable by ID and appears in getTotalForces count

#### Scenario: Get root force

- **GIVEN** a campaign with rootForceId set to "force-root"
- **WHEN** getRootForce is called
- **THEN** the force with ID "force-root" is returned

#### Scenario: Get all units from campaign

- **GIVEN** a campaign with force tree containing units ["unit-1", "unit-2", "unit-3"]
- **WHEN** getAllUnits is called
- **THEN** all 3 unit IDs are returned without duplicates

### Requirement: Mission Management

The system SHALL manage campaign missions with CRUD operations and queries by status.

#### Scenario: Add mission to campaign

- **GIVEN** a campaign exists
- **WHEN** a mission is added to campaign.missions Map
- **THEN** the mission is retrievable by ID and appears in getTotalMissions count

#### Scenario: Query active missions

- **GIVEN** a campaign with 3 ACTIVE missions and 2 SUCCESS missions
- **WHEN** getActiveMissions is called
- **THEN** 3 missions are returned with status ACTIVE

#### Scenario: Query missions by status

- **GIVEN** a campaign with missions in various statuses
- **WHEN** getMissionsByStatus(campaign, MissionStatus.SUCCESS) is called
- **THEN** only missions with SUCCESS status are returned

### Requirement: Financial Tracking

The system SHALL track campaign finances with transaction history and current balance.

#### Scenario: Get campaign balance

- **GIVEN** a campaign with finances.balance set to 1000000 C-bills
- **WHEN** getBalance is called
- **THEN** a Money object with 1000000 C-bills is returned

#### Scenario: Starting funds from options

- **GIVEN** a campaign is created with startingFunds option set to 5000000
- **WHEN** the campaign is inspected
- **THEN** finances.balance equals 5000000 C-bills

#### Scenario: Transactions are recorded

- **GIVEN** a campaign with finances.transactions array
- **WHEN** transactions are added
- **THEN** the transactions array contains all transaction records with type, amount, date, and description

### Requirement: Campaign Store Composition

The system SHALL compose independent sub-stores for personnel, forces, and missions within the campaign store.

#### Scenario: Sub-stores are accessible

- **GIVEN** a campaign store is created
- **WHEN** the store is accessed
- **THEN** personnel, forces, and missions sub-stores are available with their own CRUD methods

#### Scenario: Sub-stores operate independently

- **GIVEN** a campaign store with sub-stores
- **WHEN** personnel.addPerson is called
- **THEN** the person is added to personnel sub-store without affecting forces or missions sub-stores

#### Scenario: Sub-stores share campaign ID

- **GIVEN** a campaign store is created with campaignId "campaign-001"
- **WHEN** sub-stores are inspected
- **THEN** all sub-stores use "campaign-001" as their persistence key prefix

### Requirement: Type Guards and Validation

The system SHALL provide type guards for runtime type checking of campaign entities.

#### Scenario: Validate campaign object

- **GIVEN** an object with all required campaign fields
- **WHEN** isCampaign is called
- **THEN** true is returned

#### Scenario: Reject invalid campaign object

- **GIVEN** an object missing required fields (e.g., no personnel Map)
- **WHEN** isCampaign is called
- **THEN** false is returned

#### Scenario: Validate campaign options

- **GIVEN** an object with all required option fields
- **WHEN** isCampaignOptions is called
- **THEN** true is returned

### Requirement: Helper Functions

The system SHALL provide helper functions for common campaign queries and operations.

#### Scenario: Get person by ID

- **GIVEN** a campaign with person ID "person-001" in personnel Map
- **WHEN** getPersonById(campaign, "person-001") is called
- **THEN** the person object is returned

#### Scenario: Get force by ID

- **GIVEN** a campaign with force ID "force-001" in forces Map
- **WHEN** getForceById(campaign, "force-001") is called
- **THEN** the force object is returned

#### Scenario: Get mission by ID

- **GIVEN** a campaign with mission ID "mission-001" in missions Map
- **WHEN** getMissionById(campaign, "mission-001") is called
- **THEN** the mission object is returned

#### Scenario: Return undefined for missing entity

- **GIVEN** a campaign without person ID "person-999"
- **WHEN** getPersonById(campaign, "person-999") is called
- **THEN** undefined is returned

### Requirement: Immutable Entity Pattern

The system SHALL use readonly fields on all campaign entity interfaces to prevent accidental mutations.

#### Scenario: Campaign fields are readonly

- **GIVEN** an ICampaign interface
- **WHEN** the interface is inspected
- **THEN** all fields (id, name, currentDate, personnel, forces, missions, finances, options) are marked readonly

#### Scenario: Nested objects are readonly

- **GIVEN** an ICampaignOptions interface
- **WHEN** the interface is inspected
- **THEN** all option fields are marked readonly

#### Scenario: Updates require new objects

- **GIVEN** a campaign object
- **WHEN** a field needs to be updated
- **THEN** a new campaign object must be created with the updated field (TypeScript prevents direct mutation)

### Requirement: Map-Based Storage

The system SHALL use Map<string, T> for all entity collections to enable O(1) lookups.

#### Scenario: Personnel stored in Map

- **GIVEN** a campaign is created
- **WHEN** the campaign.personnel field is inspected
- **THEN** it is a Map<string, IPerson> instance

#### Scenario: Forces stored in Map

- **GIVEN** a campaign is created
- **WHEN** the campaign.forces field is inspected
- **THEN** it is a Map<string, IForce> instance

#### Scenario: Missions stored in Map

- **GIVEN** a campaign is created
- **WHEN** the campaign.missions field is inspected
- **THEN** it is a Map<string, IMission> instance

#### Scenario: O(1) lookup performance

- **GIVEN** a campaign with 100 personnel
- **WHEN** getPersonById is called
- **THEN** the person is retrieved in constant time O(1) regardless of Map size

### Requirement: Timestamp Tracking

The system SHALL track creation and update timestamps for campaigns in ISO 8601 format.

#### Scenario: Campaign has creation timestamp

- **GIVEN** a campaign is created
- **WHEN** the campaign is inspected
- **THEN** createdAt field contains an ISO 8601 timestamp string

#### Scenario: Campaign has update timestamp

- **GIVEN** a campaign is created
- **WHEN** the campaign is inspected
- **THEN** updatedAt field contains an ISO 8601 timestamp string

#### Scenario: Timestamps are ISO 8601 format

- **GIVEN** a campaign with timestamps
- **WHEN** the timestamps are parsed
- **THEN** they are valid ISO 8601 strings (e.g., "2026-01-26T10:00:00.000Z")

### Requirement: Market Configuration Options

The system SHALL provide 3 campaign options for market configuration.

#### Scenario: Unit market method option

- **GIVEN** a campaign with unitMarketMethod='atb_monthly'
- **WHEN** the unit market processor runs
- **THEN** unit offers are generated monthly

#### Scenario: Personnel market style option

- **GIVEN** a campaign with personnelMarketStyle='mekhq'
- **WHEN** the personnel market processor runs
- **THEN** personnel offers are generated daily

#### Scenario: Contract market method option

- **GIVEN** a campaign with contractMarketMethod='atb_monthly'
- **WHEN** the contract market processor runs
- **THEN** contract offers are generated monthly

### Requirement: Market Offer Storage

The system SHALL store market offers on the campaign state.

#### Scenario: Unit market offers stored

- **GIVEN** a campaign with unit market enabled
- **WHEN** unit offers are generated
- **THEN** campaign.unitMarketOffers contains the generated offers

#### Scenario: Personnel market offers stored

- **GIVEN** a campaign with personnel market enabled
- **WHEN** personnel offers are generated
- **THEN** campaign.personnelMarketOffers contains the generated offers

#### Scenario: Market offers persist across days

- **GIVEN** a campaign with market offers
- **WHEN** the campaign is saved and loaded
- **THEN** market offers are restored

### Requirement: Campaign Type Classification

The system SHALL define a CampaignType enum with values MERCENARY, HOUSE_COMMAND, CLAN, PIRATE, and COMSTAR, each with display name and description metadata.

#### Scenario: All campaign types defined

- **GIVEN** the CampaignType enum is imported
- **WHEN** all values are enumerated
- **THEN** exactly 5 types exist: mercenary, house_command, clan, pirate, comstar

#### Scenario: Campaign type display metadata

- **GIVEN** CampaignType.MERCENARY
- **WHEN** CAMPAIGN_TYPE_DISPLAY is queried
- **THEN** the display name is "Mercenary Company" and a description string is available

### Requirement: Campaign Type and Preset on Campaign Entity

The system SHALL add `campaignType` (required CampaignType) and `activePreset` (optional CampaignPreset) fields to ICampaign. Existing campaigns default campaignType to MERCENARY and activePreset to CUSTOM.

#### Scenario: New campaign has campaign type

- **GIVEN** a campaign is created with campaignType CLAN
- **WHEN** the campaign is inspected
- **THEN** campaignType is CampaignType.CLAN

#### Scenario: Existing campaigns default to MERCENARY

- **GIVEN** a campaign created before this feature exists
- **WHEN** campaignType is not set
- **THEN** it defaults to CampaignType.MERCENARY

### Requirement: Creation Wizard Preset Funding

The campaign creation wizard SHALL apply the selected preset's option overrides (via applyPreset, including startingFunds) when creating the campaign, so the created campaign's starting balance reflects the chosen preset rather than defaulting to zero.

#### Scenario: Wizard passes preset options into creation

- **GIVEN** a user completes the creation wizard with the STANDARD preset selected
- **WHEN** the campaign is created
- **THEN** createCampaign SHALL receive the applied preset options including startingFunds
- **AND** the campaign's starting balance SHALL equal the preset's startingFunds

### Requirement: Creation Wizard Roster Persistence

Units and pilots added on the wizard's Roster step SHALL persist into the created campaign: the campaign dashboard Force Snapshot SHALL count them, and mission launch readiness SHALL see them. When the wizard roster contains exactly one unit and exactly one pilot, the pilot SHALL be auto-assigned to the unit. A unit missing its required pilot SHALL be blocked from launch, following [MekHQ `Unit.checkDeployment()` at pinned e7adc2c](https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/campaign/unit/Unit.java#L1660-L1691).

#### Scenario: Wizard pilot appears in the created campaign

- **GIVEN** a user adds one unit and one pilot ("MechWarrior 1") on the wizard Roster step
- **WHEN** the campaign is created and the dashboard renders
- **THEN** the Force Snapshot SHALL report 1 mech and 1 pilot

#### Scenario: Lone pilot auto-assigns to lone unit

- **GIVEN** a wizard roster with exactly one unit and exactly one pilot
- **WHEN** the campaign is created
- **THEN** the pilot SHALL be assigned to the unit
- **AND** mission launch readiness for that unit SHALL NOT report a missing pilot

#### Scenario: Multi-unit roster leaves assignment explicit

- **GIVEN** a wizard roster with two units and one pilot with no assignment chosen
- **WHEN** the campaign is created
- **THEN** the pilot SHALL persist unassigned
- **AND** readiness SHALL surface `pilot_unassigned` exactly once per affected unit as a blocker, never as a warning
- **AND** the reason SHALL retain "No pilot assigned. Assign one before launch." and an "Assign pilot" action linking to `/gameplay/campaigns/<campaignId>/personnel?intent=assign-pilot&unit=<unitId>`
- **AND** the dashboard, Mech Bay and mission launch page SHALL show the reason and assignment action

#### Scenario: Fresh assigned roster is ready after facts load

- **GIVEN** a fresh wizard roster with distinct unit instances, assigned active pilots, Ready construction condition and no deployment combat states
- **WHEN** snapshot authority and the canonical catalog have loaded
- **THEN** each unit SHALL be eligible and selected by default, whether construction maxima are present or absent
- **AND** missing combat states SHALL NOT imply destruction
- **AND** pending authority or catalog reads SHALL show a loading state before presenting the readiness selection panel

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

